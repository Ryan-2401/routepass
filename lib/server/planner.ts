// 여행 계획 생성: 코드가 날짜·관문·금지지역을 정하고, AI는 그 틀 안에서 일정과 이동수단 후보를 채웁니다.
import { localInfo, localQueries, looksLocal } from "@/lib/local-search";
import "server-only";
import { z } from "zod";
import demoPlan from "@/data/demo/plan.json";
import cityMenu from "@/data/city-menu.json";
import bans from "@/data/travel-bans.json";
import { countryName } from "@/lib/countries";
import { addDays } from "@/lib/dates";
import { env } from "@/lib/env";
import { haversineKm } from "@/lib/geo";
import { gatewayInfo, hubCandidates, pickHubs } from "@/lib/incheon";
import { generateJson } from "@/lib/server/gemini";
import { normalizeChoice } from "@/lib/server/normalize";
import { resolveCity, SEOUL } from "@/lib/server/resolve";
import type { CityStay, DayItem, DayPlan, Leg, Place, Plan, TransportCandidate, TripRequest } from "@/lib/types";

export class PlanError extends Error {
  constructor(message: string, public kind: "input" | "blocked" | "demo-only" | "ai") {
    super(message);
  }
}

/* ---------- 1. 여행금지 차단 (AI 호출 전에 코드가 먼저 막음) ---------- */
export function banBlock(p: Place): string | null {
  if (bans.bannedCountries.includes(p.country)) {
    return `${countryName(p.country)}는 외교부 여행금지 국가입니다. 허가 없이 방문하면 여권법 위반이 될 수 있어 일정을 만들지 않습니다.`;
  }
  for (const r of bans.bannedRegions) {
    if (r.scope === "whole" && r.country === p.country && p.region && r.regions.includes(p.region)) {
      return `${p.name}은(는) 외교부 여행금지 지역(${r.text})에 속합니다. 일정을 만들지 않습니다.`;
    }
  }
  return null;
}

/* ---------- 2. 체류일 배분 (코드가 결정) ---------- */
export function allocateNights(req: TripRequest): number[] {
  const given = req.cities.map((c) => (c.days && c.days > 0 ? Math.round(c.days) : 0));
  const missing = given.filter((d) => d === 0).length;
  if (!missing) return given;
  const used = given.reduce((a, b) => a + b, 0);
  const total = req.totalDays ?? used + missing * 3;
  const remain = Math.max(missing, total - used);
  const base = Math.floor(remain / missing);
  let extra = remain - base * missing;
  return given.map((d) => {
    if (d) return d;
    const v = base + (extra > 0 ? 1 : 0);
    extra--;
    return Math.max(1, v);
  });
}

/* ---------- 3. AI 출력 스키마 ---------- */
const cut = (n: number) => z.string().transform((s) => (s.length > n ? s.slice(0, n - 1) + "…" : s));
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
export const normalizeKind = normalizeChoice(["sight", "food", "move", "rest"] as const, {
  food: ["food", "meal", "restaurant", "cafe", "café", "coffee", "lunch", "dinner", "breakfast", "brunch", "eat", "dining", "bar", "식사", "맛집", "카페", "음식", "식당"],
  move: ["move", "transfer", "transport", "travel", "train", "bus", "flight", "ferry", "metro", "이동", "교통"],
  rest: ["rest", "free", "break", "hotel", "check", "sleep", "휴식", "자유", "숙소", "체크"],
  sight: [],
}, "sight");
export const normalizeSlot = normalizeChoice(["오전", "점심", "오후", "저녁", "밤"] as const, {
  오전: ["morning", "아침", "새벽"],
  점심: ["noon", "lunch", "점심", "midday"],
  오후: ["afternoon", "오후"],
  저녁: ["evening", "dinner", "저녁", "sunset"],
  밤: ["night", "밤", "야간", "late"],
}, "오후");
const normalizeMode = normalizeChoice(["flight", "train", "bus", "ferry", "car", "walk"] as const, {
  flight: ["air", "plane", "flight", "fly", "항공", "비행"],
  train: ["rail", "train", "열차", "기차", "철도"],
  bus: ["bus", "coach", "버스"],
  ferry: ["ferry", "boat", "ship", "cruise", "페리", "배편"],
  car: ["car", "drive", "taxi", "rental", "자동차", "렌터카", "택시"],
  walk: ["walk", "foot", "도보"],
});
const DayItemSchema = z.object({
  slot: z.preprocess(normalizeSlot, z.enum(["오전", "점심", "오후", "저녁", "밤"])),
  title: z.string().min(1),
  kind: z.preprocess(normalizeKind, z.enum(["sight", "food", "move", "rest"])),
  note: z.string().optional(),
  placeEn: cut(120).optional(),
  time: z.string().regex(/^\d{1,2}:\d{2}$/).optional().catch(undefined),
  durationMin: z.number().int().min(10).max(600).optional().catch(undefined),
  desc: cut(260).optional(),
  tips: z.array(cut(110)).optional().transform((t) => t?.slice(0, 3)),
  costKRW: z.number().min(0).max(1000000).optional().catch(undefined),
  menu: z.array(cut(40)).optional().transform((t) => t?.slice(0, 4)),
  closedDays: z.array(z.string()).optional().transform((d) => d?.map((x) => x.trim().slice(0, 1)).filter((x) => WEEKDAYS.includes(x))),
  moveNext: cut(60).optional(),
});
const AiPlanSchema = z.object({
  cities: z.array(
    z.object({
      name: z.string(),
      summary: z.string(),
      days: z.array(z.object({ date: z.string(), theme: z.string(), items: z.array(DayItemSchema).min(1) })),
    }),
  ),
  legs: z.array(
    z.object({
      index: z.number().int(),
      candidates: z
        .array(
          z.object({
            mode: z.preprocess(normalizeMode, z.enum(["flight", "train", "bus", "ferry", "car", "walk"])),
            description: z.string(),
            operatorHint: z.string().optional(),
            estDurationMin: z.number().optional(),
            estPriceKRW: z.number().optional(),
            borderCrossing: z.boolean().optional(),
            notes: z.string().optional(),
            localQuery: z.string().max(200).optional().catch(undefined),
          }),
        )
        .min(1),
      hubSuggestions: z.array(z.string()).optional(),
    }),
  ),
  tips: z.array(z.string()).default([]),
});
type AiPlan = z.infer<typeof AiPlanSchema>;


/** 항목 하나가 형식을 어기면 그 항목만 버리고, 하루에 남는 항목이 있으면 그대로 받음 */
const ItemsSchema = z
  .array(z.unknown())
  .transform((arr) => arr.flatMap((x) => {
    const r = DayItemSchema.safeParse(x);
    return r.success ? [r.data] : [];
  }))
  .refine((a) => a.length > 0, "items에 형식에 맞는 항목이 하나도 없습니다");

export const CitySchema = z.object({
  summary: z.string().catch(""),
  estLodgingPerNightKRW: z.number().min(0).optional().catch(undefined),
  estOtherPerDayKRW: z.number().min(0).optional().catch(undefined),
  localName: z.string().max(80).optional().catch(undefined),
  days: z.preprocess(
    (v) => (Array.isArray(v) ? v : firstArray(v as Record<string, unknown>, ["itinerary", "schedule", "plan"])) ?? v,
    z.array(
      z.preprocess(
        // AI가 items 대신 activities·schedule 같은 다른 이름을 쓰면 그 배열을 items로 봄
        (d) => (d && typeof d === "object" && !Array.isArray((d as Record<string, unknown>).items) ? { ...d, items: firstArray(d as Record<string, unknown>) } : d),
        z.object({ date: z.string().catch(""), theme: z.string().catch(""), intro: cut(300).optional().catch(undefined), area: cut(60).optional().catch(undefined), items: ItemsSchema }),
      ),
    ),
  ),
});

/** 객체에서 배열인 값을 찾음 (이름을 주면 그 이름 먼저) */
function firstArray(o: Record<string, unknown> | null | undefined, prefer: string[] = ["activities", "schedule", "plan", "places", "events", "spots"]): unknown[] | undefined {
  if (!o || typeof o !== "object") return undefined;
  for (const k of prefer) if (Array.isArray(o[k])) return o[k] as unknown[];
  return Object.values(o).find((x): x is unknown[] => Array.isArray(x) && x.some((y) => y && typeof y === "object"));
}

/** 코드 검사: 시간순 정렬, 휴무 요일과 실제 날짜 비교 */
const weekdayOf = (date: string) => WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];

/**
 * 코드 수정: 명소가 휴무 요일에 들어가 있으면, 다른 날의 명소와 자리를 바꿈 (AI에게 다시 묻지 않아 빠르고 확실)
 * 바꿀 수 있는 짝이 없으면 그대로 두고 경고로 표시
 */
export function swapClosedDays(days: DayPlan[]): DayPlan[] {
  const out = days.map((d) => ({ ...d, items: d.items.map((it) => ({ ...it })) }));
  const closedOn = (it: DayItem, date: string) => !!it.closedDays?.includes(weekdayOf(date));
  for (let di = 0; di < out.length; di++) {
    for (let ii = 0; ii < out[di].items.length; ii++) {
      const it = out[di].items[ii];
      if (it.kind !== "sight" || !closedOn(it, out[di].date)) continue;
      search: for (let dj = 0; dj < out.length; dj++) {
        if (dj === di) continue;
        for (let ij = 0; ij < out[dj].items.length; ij++) {
          const other = out[dj].items[ij];
          if (other.kind !== "sight" || closedOn(it, out[dj].date) || closedOn(other, out[di].date)) continue;
          // 시간·슬롯은 그 날 자리에 맞게 두고 내용만 맞바꿈. 다음 장소 이동 안내는 맞지 않게 되므로 지움
          const keep = (x: DayItem) => ({ slot: x.slot, time: x.time, durationMin: x.durationMin });
          const a = { ...other, ...keep(it), moveNext: undefined, tips: [`${weekdayOf(out[di].date)}요일 휴무인 "${it.title}"과 날짜를 바꿨어요.`, ...(other.tips ?? [])].slice(0, 3) };
          const b = { ...it, ...keep(other), moveNext: undefined, tips: [`${weekdayOf(out[di].date)}요일 휴무라 ${out[dj].date}로 옮겼어요.`, ...(it.tips ?? [])].slice(0, 3) };
          out[di].items[ii] = a;
          out[dj].items[ij] = b;
          if (ii > 0) out[di].items[ii - 1] = { ...out[di].items[ii - 1], moveNext: undefined };
          if (ij > 0) out[dj].items[ij - 1] = { ...out[dj].items[ij - 1], moveNext: undefined };
          break search;
        }
      }
    }
  }
  return out;
}

export function polishDays(days: DayPlan[], mealBudgetKRW?: number): DayPlan[] {
  const mins = (t?: string) => (t ? Number(t.split(":")[0]) * 60 + Number(t.split(":")[1]) : NaN);
  return swapClosedDays(days).map((d) => {
    const wd = WEEKDAYS[new Date(`${d.date}T12:00:00Z`).getUTCDay()];
    const items = d.items.every((i) => i.time) ? [...d.items].sort((a, b) => mins(a.time) - mins(b.time)) : d.items;
    return {
      ...d,
      items: items.map((it) => {
        // 식사 메뉴를 note에 적은 경우 메뉴로 옮김 (숫자 없는 쉼표 목록)
        const menu = it.menu?.length ? it.menu : it.kind === "food" && it.note && it.note.includes(",") && !/\d/.test(it.note) ? it.note.split(",").map((x) => x.trim()).filter(Boolean) : it.menu;
        const note = menu !== it.menu ? undefined : it.note;
        const closed = it.closedDays?.includes(wd) ? `이 날은 ${wd}요일이에요. ${it.closedDays.join("·")}요일은 정기 휴무일 수 있으니 다른 날로 옮기거나 미리 확인하세요.` : undefined;
        const pricey = it.kind === "food" && mealBudgetKRW && it.costKRW && it.costKRW > mealBudgetKRW * 1.2 ? `예상 식비(${it.costKRW.toLocaleString("ko-KR")}원)가 1끼 상한보다 높아요.` : undefined;
        return { ...it, menu, note, time: it.time ? it.time.padStart(5, "0") : undefined, warning: [closed, pricey].filter(Boolean).join(" ") || undefined };
      }),
    };
  });
}
const LegsSchema = AiPlanSchema.pick({ legs: true, tips: true });

const LODGING_KO: Record<string, string> = { any: "상관없음", hostel: "호스텔·게스트하우스", "3": "3성급", "4": "4성급", "5": "5성급" };

function travelerLine(req: TripRequest) {
  const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
  return `[여행자] ${req.travelers}명, 1인 총예산(항공·교통·숙박·식비 포함): ${won(req.budgetKRW)} (± ${won(req.budgetToleranceKRW)}), 숙소 등급: ${
    LODGING_KO[req.lodgingClass] ?? "상관없음"
  }, 1인 1끼 식비 상한: ${won(req.mealBudgetKRW)}${req.mealBudgetKRW >= 150000 ? " (미슐랭·파인다이닝 희망)" : ""}, 관심사: ${req.interests.join(", ") || "특별히 없음"}`;
}

/** 도시 하나의 일정만 만드는 짧은 프롬프트 (여러 도시를 동시에 요청해 빠르게) */
export function cityPrompt(req: TripRequest, s: CityStay, i: number, total: number): string {
  return `당신은 한국인의 유럽 여행 일정 설계자입니다. 전체 ${total}개 도시 중 ${i + 1}번째 도시의 일정만 만드세요.
${travelerLine(req)}
[도시] ${s.place.name} (${s.place.nameEn}, ${countryName(s.place.country)}) — ${s.arrive} 도착, ${s.depart} 출발, ${s.nights}박
[일정 날짜 (이 날짜 그대로, 하나씩)] ${s.days.map((d) => d.date).join(", ")}

규칙:
- 하루 items는 오전/점심/오후/저녁 중심으로 4~6개(식사 포함). 첫날은 도착일이라 오후부터 시작하세요.
- 각 날짜: theme(짧은 제목), area(주로 다니는 동네), intro(왜 이 순서로 도는지, 오늘의 흐름을 2문장).
- 각 항목: time(시작 "HH:MM"), durationMin(머무는 분), desc(무엇을 보고 하는지, 왜 가볼 만한지 2~3문장, 구체적으로), moveNext(다음 항목까지 가는 방법과 대략 시간, 예: "도보 12분", "메트로 1호선 15분". 마지막 항목은 숙소까지).
- tips: 확실한 실용 팁만 0~2개 (사전 예약 필요, 줄이 짧은 시간대, 무료 입장일, 복장 규정 등). 모르면 비우세요.
- 명소: costKRW에 1인 성인 입장료(원, 무료면 0, 모르면 생략), closedDays에 정기 휴무 요일("월"~"일", 확실할 때만). 휴무 요일에는 그 명소를 넣지 마세요(각 날짜의 요일: ${s.days.map((d) => `${d.date}=${"일월화수목금토"[new Date(`${d.date}T12:00:00Z`).getUTCDay()]}`).join(", ")}).
- 식사: desc에 그 음식이 어떤 음식인지, menu에 먹어볼 대표 메뉴 2~3개, costKRW에 1인 예상 식사비(원).
- 실제로 존재하는 유명 명소만 쓰고, 확실하지 않으면 지역 이름(예: "구시가지 산책")으로 쓰세요.
- 식사(kind "food")에는 식당 이름을 절대 쓰지 말고 음식 종류만 쓰세요.
- 명소(kind "sight")는 한 항목에 한 곳만 쓰고, placeEn에 지도에서 찾을 수 있는 현지어 또는 영어 공식 이름을 적으세요(예: "Musée du Louvre").
- 예산에 맞는 숙소·식사 수준을 고르세요.
- summary는 이 도시 일정의 흐름을 한국어 1~2문장으로.
- estLodgingPerNightKRW: 이 도시에서 위 숙소 등급으로 1박 숙소비(1인 기준, 원) 추정.
- estOtherPerDayKRW: 하루 입장료·시내교통 합계(1인, 원) 추정. 식비와 숙소비, 도시 간 이동비는 빼세요.
- localName: ${localLang(s.place.country)}로 쓴 도시 이름(현지 표기 그대로, 예: Москва, München).
- 식사는 1끼 식비 상한에 맞는 수준으로 고르세요.
JSON: {"summary":"","estLodgingPerNightKRW":0,"estOtherPerDayKRW":0,"localName":"","days":[{"date":"YYYY-MM-DD","theme":"","area":"","intro":"","items":[{"slot":"오전","time":"09:30","durationMin":120,"title":"","kind":"sight","placeEn":"","desc":"","tips":[""],"costKRW":0,"closedDays":[],"moveNext":"","note":""}]}]}`;
}

/** 구간별 이동수단 후보와 팁만 만드는 프롬프트 */
/** 프롬프트용: 나라의 현지 언어 이름 */
function localLang(country: string): string {
  return localInfo(country)?.langKo ?? "그 나라 언어";
}

function legsPrompt(req: TripRequest, legs: Leg[], hubs: string[]): string {
  const legLines = legs
    .map((l) => `leg ${l.index}: ${l.from.name}(${l.from.nameEn}) → ${l.to.name}(${l.to.nameEn}), ${l.date}, 직선거리 ${l.distanceKm}km`)
    .join("\n");
  return `당신은 한국인 여행자를 위한 교통 전문가입니다. 아래 이동 구간마다 현실적인 이동수단 후보를 제안하세요.
${travelerLine(req)}
[이동 구간 (순서 고정)]
${legLines}

규칙:
- legs 배열은 위 구간마다 하나씩, index를 그대로. 각 구간에 후보 1~3개.
- 서울(인천)이 포함된 구간에는 반드시 mode "flight" 후보를 넣으세요. (환승지는 앱이 거리로 따로 계산하므로 hubSuggestions는 비워 두세요.)
- 국경을 넘으면 borderCrossing: true. 운행 여부가 불확실하면 notes에 "운행 여부 확인 필요".
- estDurationMin(분), estPriceKRW(1인 원화)는 대략적인 추정치.
- localQuery: 서울 구간이 아니면, 출발 나라 말로 쓴 짧은 검색어 3~4단어 "출발도시 도착도시 수단" (예: "поезд Москва Санкт-Петербург"). 서울 구간은 비우세요.
- tips: 이 여정 전체에 필요한 실용 팁 3~5개(결제수단, 통신, 치안 등).
JSON: {"legs":[{"index":0,"candidates":[{"mode":"flight","description":"","operatorHint":"","estDurationMin":0,"estPriceKRW":0,"borderCrossing":true,"notes":"","localQuery":""}]}],"tips":[""]}`;
}

function checkAiPlan(ai: AiPlan, stays: CityStay[], legs: Leg[], hubs: string[]): string[] {
  const problems: string[] = [];
  if (ai.cities.length !== stays.length) problems.push(`cities는 ${stays.length}개여야 합니다 (받은 개수 ${ai.cities.length}).`);
  if (ai.legs.length !== legs.length) problems.push(`legs는 ${legs.length}개여야 합니다.`);
  for (const l of legs) {
    const a = ai.legs.find((x) => x.index === l.index);
    if (!a) {
      problems.push(`leg ${l.index}가 없습니다.`);
      continue;
    }
    const touchesSeoul = l.from.country === "KR" || l.to.country === "KR";
    if (touchesSeoul && !a.candidates.some((c) => c.mode === "flight")) problems.push(`leg ${l.index}에는 flight 후보가 필요합니다.`);
  }
  return problems;
}

/** 날짜는 코드가 알고 있으므로, 날 수만 모자라지 않으면 받고 날짜는 코드가 순서대로 다시 적음 (fixCityDates) */
export function checkCity(v: z.infer<typeof CitySchema>, s: CityStay): string[] {
  const want = s.days.map((d) => d.date);
  return v.days.length >= want.length ? [] : [`days는 [${want.join(",")}] ${want.length}일 모두 있어야 합니다.`];
}
export function fixCityDates<D extends { date: string }>(days: D[], s: CityStay): D[] {
  return s.days.map((d, k) => ({ ...days[k], date: d.date }));
}

function checkLegs(v: z.infer<typeof LegsSchema>, legs: Leg[], hubs: string[]): string[] {
  return checkAiPlan({ cities: [], legs: v.legs, tips: v.tips }, [], legs, hubs);
}

/* ---------- 4. 틀 만들기 ---------- */
export function skeleton(req: TripRequest, places: Place[]) {
  const nights = allocateNights(req);
  const stays: CityStay[] = [];
  let cursor = req.startDate;
  places.forEach((p, i) => {
    const arrive = cursor;
    const depart = addDays(arrive, nights[i]);
    const days: DayPlan[] = Array.from({ length: nights[i] }, (_, k) => ({ date: addDays(arrive, k), theme: "", items: [] }));
    stays.push({ place: p, arrive, depart, nights: nights[i], summary: "", days });
    cursor = depart;
  });
  const chain = [SEOUL, ...places, SEOUL];
  const legs: Leg[] = chain.slice(0, -1).map((from, i) => ({
    index: i,
    from,
    to: chain[i + 1],
    date: i === 0 ? req.startDate : stays[i - 1].depart,
    distanceKm: haversineKm(from, chain[i + 1]),
    candidates: [],
  }));
  return { stays, legs };
}

/** AI 없이 만드는 기본 이동 후보 (거리·국가 규칙) */
export function ruleCandidates(l: Leg): Omit<TransportCandidate, "id">[] {
  const note = "AI가 붐벼 거리 기준으로 넣은 기본 후보예요. 운행 여부는 아래 확인 결과를 보세요.";
  if (l.from.country === "KR" || l.to.country === "KR") return [{ mode: "flight", description: `${l.from.name} → ${l.to.name} 항공 (직항 또는 경유)`, notes: note }];
  const ruBy = (c: string) => c === "RU" || c === "BY";
  if (ruBy(l.from.country) !== ruBy(l.to.country))
    return [{ mode: "bus", description: `${l.from.name} → ${l.to.name} 국경 버스 (EU–러시아·벨라루스 사이 직항 항공은 없음)`, borderCrossing: true, notes: note }];
  const out: Omit<TransportCandidate, "id">[] = [];
  if (l.distanceKm >= 500) out.push({ mode: "flight", description: `${l.from.name} → ${l.to.name} 항공`, notes: note });
  if (l.distanceKm <= 1500) out.push({ mode: "train", description: `${l.from.name} → ${l.to.name} 기차`, borderCrossing: l.from.country !== l.to.country, notes: note });
  if (l.distanceKm <= 900) out.push({ mode: "bus", description: `${l.from.name} → ${l.to.name} 장거리 버스`, borderCrossing: l.from.country !== l.to.country, notes: note });
  return out;
}

function withIds(legIndex: number, cands: Omit<TransportCandidate, "id">[]): TransportCandidate[] {
  return cands.map((c, k) => ({ ...c, id: `L${legIndex}-${k}` }));
}

/* ---------- 5. 데모 데이터 ---------- */
const DEMO_CITIES = demoPlan.cities.map((c) => c.name);
function isDemoRoute(places: Place[]) {
  return places.length === DEMO_CITIES.length && places.every((p, i) => p.name === DEMO_CITIES[i]);
}

function applyDemo(stays: CityStay[], legs: Leg[]) {
  stays.forEach((s, i) => {
    const src = demoPlan.cities[i];
    s.summary = src.summary;
    s.days = s.days.map((d, k) => {
      const t = src.days[k];
      return t
        ? { date: d.date, theme: t.theme, items: t.items as DayPlan["items"] }
        : { date: d.date, theme: "자유 일정", items: [{ slot: "오전", title: "자유 일정", kind: "rest" }] };
    });
  });
  const hubSuggestions: Record<number, string[]> = {};
  legs.forEach((l) => {
    const src = demoPlan.legs.find((x) => x.index === l.index);
    l.candidates = withIds(l.index, (src?.candidates ?? []) as Omit<TransportCandidate, "id">[]);
    hubSuggestions[l.index] = pickHubs(l);
  });
  return { tips: demoPlan.tips, hubSuggestions };
}

/* ---------- 6. 진입점 ---------- */
/**
 * 도시 하나의 일정을 AI로 채움 (stay를 직접 바꿈). 반환값은 검증 기록.
 * 실패하면 stay.failed = true 로 두고 자리표시 일정을 넣음 → 화면에서 이 도시만 다시 만들 수 있음
 */
export async function fillCity(req: TripRequest, s: CityStay, i: number, total: number): Promise<string[]> {
  try {
    const r = await generateJson(cityPrompt(req, s, i, total), CitySchema, { extraCheck: (v) => checkCity(v, s), retries: 1 });
    s.summary = r.value.summary;
    s.days = polishDays(fixCityDates(r.value.days, s) as DayPlan[], req.mealBudgetKRW);
    s.estLodgingPerNightKRW = r.value.estLodgingPerNightKRW;
    s.estOtherPerDayKRW = r.value.estOtherPerDayKRW;
    // 현지 검색어는 코드가 "현지어 도시 이름 + 맛집/명소 단어"로 짧게 만듦. 도시 이름이 그 나라 문자가 아니면 영어 이름 사용
    const c = s.place.country;
    const localName = r.value.localName && looksLocal(r.value.localName, c) ? r.value.localName : s.place.nameEn;
    s.local = { name: localName, ...localQueries(c, localName) };
    s.failed = undefined;
    return r.fixes.length ? [`${s.place.name}: ${r.fixes.join(" / ")}`] : [];
  } catch (e) {
    // 도시 하나가 실패해도 나머지 결과는 보여줌 (이동·출입국·항공은 그대로 계산)
    s.failed = true;
    s.summary = "AI 서버가 붐벼서 이 도시의 하루 일정을 만들지 못했습니다. 아래 버튼으로 이 도시만 다시 만들 수 있어요.";
    s.days = s.days.map((d) => ({ date: d.date, theme: "일정 생성 실패", items: [{ slot: "오전", title: "잠시 뒤 다시 시도하세요", kind: "rest" }] }));
    return [`${s.place.name}: AI 일정 생성 실패 — ${(e as Error).message}`];
  }
}

export async function buildPlan(req: TripRequest): Promise<Plan & { hubSuggestions: Record<number, string[]> }> {
  if (!req.cities.length) throw new PlanError("도시를 하나 이상 입력하세요.", "input");
  if (req.cities.length > 8) throw new PlanError("도시는 8개까지 넣을 수 있습니다.", "input");
  // 이 앱은 유럽 전용: 화면의 나라 목록에 있는 나라만 받음
  const europe = Object.keys(cityMenu.menu);
  const outside = req.cities.filter((c) => !c.country || !europe.includes(c.country));
  if (outside.length) throw new PlanError("이 앱은 유럽 여행 전용입니다. 나라 목록에서 유럽 나라를 골라 주세요.", "input");

  const places = await Promise.all(req.cities.map((c) => resolveCity(c.name, c.country, c.geo)));
  const missing = req.cities.filter((_, i) => !places[i]).map((c) => (c.country ? `${c.name}(${countryName(c.country)})` : c.name));
  if (missing.length)
    throw new PlanError(`도시를 찾지 못했습니다: ${missing.join(", ")}. 고른 나라에 있는 도시인지 확인하고, 직접 입력했다면 영어 이름으로 다시 넣어 보세요.`, "input");
  const resolved = places as Place[];

  const blocked = [...new Set(resolved.map(banBlock).filter((x): x is string => !!x))];
  if (blocked.length) throw new PlanError(blocked.join(" "), "blocked");

  const { stays, legs } = skeleton(req, resolved);
  const gateways = [resolved[0], resolved[resolved.length - 1]]
    .filter((p, i, arr) => arr.findIndex((q) => q.name === p.name) === i)
    .map((p) => gatewayInfo(p));
  const hubs = hubCandidates().map((h) => h.iata);
  const validation: string[] = [];

  if (!env.geminiKey) {
    if (!isDemoRoute(resolved)) {
      throw new PlanError(
        `AI 키가 없는 데모 모드에서는 예시 여정(${DEMO_CITIES.join(" → ")})만 만들 수 있습니다. 다른 여정은 GEMINI_API_KEY를 넣어 주세요.`,
        "demo-only",
      );
    }
    const { tips, hubSuggestions } = applyDemo(stays, legs);
    return { mode: "demo", request: req, origin: SEOUL, stays, legs, gateways, tips, generatedBy: "demo-sample", validation, hubSuggestions };
  }

  // 도시별 일정과 이동수단을 따로 요청해 동시에 실행 (한 번에 다 만들면 느려서 시간 초과가 남)
  const jobs: (() => Promise<void>)[] = []; // 이동 구간(필수)을 먼저, 도시 일정을 그다음에
  const hubSuggestions: Record<number, string[]> = {};
  let tips: string[] = [];
  stays.forEach((s, i) => jobs.push(async () => void validation.push(...(await fillCity(req, s, i, stays.length)))));
  jobs.unshift(async () => {
    let r;
    try {
      r = await generateJson(legsPrompt(req, legs, hubs), LegsSchema, { extraCheck: (v) => checkLegs(v, legs, hubs), retries: 1 });
    } catch (e) {
      // AI가 붐벼도 일정은 보여주기: 거리 기준 기본 후보로 대신하고, 운행 여부는 다음 단계(검색)에서 확인
      validation.push(`이동 구간: AI 응답 실패로 거리 기준 기본 후보를 썼습니다 — ${(e as Error).message}`);
      legs.forEach((l) => {
        l.candidates = withIds(l.index, ruleCandidates(l));
        hubSuggestions[l.index] = pickHubs(l);
      });
      return;
    }
    if (r.fixes.length) validation.push(`이동 구간: ${r.fixes.join(" / ")}`);
    legs.forEach((l) => {
      const a = r.value.legs.find((x) => x.index === l.index)!;
      // 현지어 검색어는 그 구간 나라의 문자로 쓰였을 때만 남김 (인천 구간은 항공권 검색으로 확인하므로 제외)
      const lc = l.from.country === "KR" ? null : l.from.country;
      l.candidates = withIds(
        l.index,
        a.candidates.map((c) => ({ ...c, localQuery: lc && c.localQuery && looksLocal(c.localQuery, lc) ? c.localQuery : undefined })),
      );
      hubSuggestions[l.index] = pickHubs(l); // 환승지는 AI가 아니라 우회 거리로 코드가 고름
    });
    tips = r.value.tips;
  });
  try {
    const queue = [...jobs];
    // 무료 등급 분당 요청 한도를 고려해 동시에 2개까지
    // Gemini·Groq 한도가 따로라 동시에 3개까지
    await Promise.all(Array.from({ length: 3 }, async () => {
      while (queue.length) await queue.shift()!();
    }));
  } catch (e) {
    throw new PlanError((e as Error).message, "ai");
  }
  return {
    mode: "live",
    request: req,
    origin: SEOUL,
    stays,
    legs,
    gateways,
    tips,
    generatedBy: "Gemini Flash-Lite (예비: Groq GPT-OSS·Gemini Flash·Gemma)",
    validation,
    hubSuggestions,
  };
}
