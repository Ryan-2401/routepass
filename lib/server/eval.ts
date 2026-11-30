// 보고서용 비교 실험 (같은 입력을 여러 모델·방식으로 돌려 결과를 숫자로 비교)
import "server-only";
import { looksLocal } from "@/lib/local-search";
import { haversineKm } from "@/lib/geo";
import { forceModel, generateJson, type Step } from "@/lib/server/gemini";
import { checkCity, CitySchema, cityPrompt, polishDays, skeleton } from "@/lib/server/planner";
import { findLocalCity, resolveCity } from "@/lib/server/resolve";
import { judgeWithoutSearch, judgeWithSearch } from "@/lib/server/verify";
import type { DayPlan, TransportCandidate, TripRequest } from "@/lib/types";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const wd = (d: string) => WEEKDAYS[new Date(`${d}T12:00:00Z`).getUTCDay()];

/** 실험 1: 같은 도시 일정을 모델 하나로만 만들어 품질 지표 측정 */
export async function evalCity(p: { step: Step; city: string; country: string; nights: number; start: string }) {
  const req = {
    cities: [{ name: p.city, country: p.country, days: p.nights }],
    startDate: p.start,
    budgetKRW: 3000000,
    budgetToleranceKRW: 300000,
    lodgingClass: "3",
    mealBudgetKRW: 40000,
    interests: ["미술관", "역사", "현지 음식"],
    travelers: 1,
  } as TripRequest;
  const place = await resolveCity(p.city, p.country);
  if (!place) throw new Error("도시 없음");
  const { stays } = skeleton(req, [place]);
  const stay = stays[0];
  const t0 = Date.now();
  try {
    const r = await forceModel.run(p.step, () => generateJson(cityPrompt(req, stay, 0, 1), CitySchema, { extraCheck: (v) => checkCity(v, stay), retries: 1 }));
    const ms = Date.now() - t0;
    const days = r.value.days as DayPlan[];
    const items = days.flatMap((d) => d.items.map((it) => ({ ...it, date: d.date })));
    const sights = items.filter((it) => it.kind === "sight");
    const clashRaw = items.filter((it) => it.closedDays?.includes(wd(it.date))).length;
    const polished = polishDays(days, req.mealBudgetKRW);
    const clashAfter = polished.flatMap((d) => d.items).filter((it) => it.warning?.includes("휴무")).length;
    return {
      ok: true,
      ms,
      attempts: r.attempts,
      fixes: r.fixes.length,
      items: items.length,
      sights: sights.length,
      withTime: items.filter((it) => it.time).length,
      withDesc: items.filter((it) => (it.desc ?? "").length >= 40).length,
      avgDescLen: Math.round(items.reduce((s, it) => s + (it.desc ?? "").length, 0) / Math.max(1, items.length)),
      sightsWithPlaceEn: sights.filter((it) => it.placeEn).length,
      closedDaysGiven: sights.filter((it) => it.closedDays?.length).length,
      clashRaw,
      clashAfter,
      localNameOk: !!r.value.localName && looksLocal(r.value.localName, p.country),
      localName: r.value.localName,
    };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, error: (e as Error).message.slice(0, 300) };
  }
}

/** 실험 2: 운행 판정 — A) AI 단독, B) 영어 웹 검색 + AI, C) 영어 검색 + 그 나라 1위 검색엔진(현지어) + AI */
export async function evalTransport(c: { from: string; to: string; mode: string; description: string; operatorHint?: string; localQuery?: string }) {
  const from = findLocalCity(c.from);
  const to = findLocalCity(c.to);
  if (!from || !to) throw new Error(`도시 없음: ${c.from}/${c.to}`);
  const base = { id: "x", mode: c.mode as TransportCandidate["mode"], description: c.description, operatorHint: c.operatorHint };
  const leg = { index: 0, from, to, date: new Date().toISOString().slice(0, 10), distanceKm: haversineKm(from, to), candidates: [base] };
  const run = async (f: () => Promise<{ status: string; sources?: unknown[]; summary: string }>) => {
    const t0 = Date.now();
    try {
      const r = await f();
      return { status: r.status, sources: r.sources?.length ?? 0, ms: Date.now() - t0, summary: r.summary.slice(0, 160) };
    } catch (e) {
      return { status: "error", sources: 0, ms: Date.now() - t0, summary: (e as Error).message.slice(0, 160) };
    }
  };
  const A = await run(() => judgeWithoutSearch(leg, base));
  const B = await run(() => judgeWithSearch(leg, base));
  const C = c.localQuery ? await run(() => judgeWithSearch(leg, { ...base, localQuery: c.localQuery })) : null;
  return { A, B, C };
}
