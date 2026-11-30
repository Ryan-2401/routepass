// 나라별 현지어·현지 포털 정보 (AI 없이 표로 정함)
// 러시아·벨라루스는 Yandex가 주 포털, 나머지 유럽은 Google이 주 포털이라 현지어 + 그 나라 결과 우선으로 검색
// "현지 포털" = 그 나라 사람들이 가장 많이 쓰는 검색엔진 (StatCounter 2026 점유율 기준)
// 러시아만 Yandex가 1위, 벨라루스·체코를 포함한 나머지 유럽은 Google이 1위 → 그 나라 Google 도메인에 현지어로 검색
export interface LocalInfo {
  lang: string; // ISO 639-1 (검색 언어)
  langKo: string;
  countryKo: string;
  countryEn: string; // Tavily 대체 검색용 나라 이름
  engine: "yandex" | "google";
  domain: string; // yandex.ru 또는 google.fr 등
  share?: string; // 1위 검색엔진 점유율 (확인한 나라만)
  script?: "cyrillic" | "greek"; // 검색어가 이 문자로 쓰였는지 코드로 확인
}

const G = (lang: string, langKo: string, countryKo: string, countryEn: string, domain: string, extra: Partial<LocalInfo> = {}): LocalInfo => ({
  lang,
  langKo,
  countryKo,
  countryEn,
  engine: "google",
  domain,
  ...extra,
});

export const LOCAL: Record<string, LocalInfo> = {
  RU: { lang: "ru", langKo: "러시아어", countryKo: "러시아", countryEn: "russia", engine: "yandex", domain: "yandex.ru", share: "Yandex 약 70% (2026-10)", script: "cyrillic" },
  BY: G("ru", "러시아어", "벨라루스", "belarus", "google.by", { share: "Google 약 63%, Yandex 약 35% (2026-06)", script: "cyrillic" }),
  CZ: G("cs", "체코어", "체코", "czech republic", "google.cz", { share: "Google 약 80%, Seznam 약 13% (2026-10)" }),
  UA: G("uk", "우크라이나어", "우크라이나", "ukraine", "google.com.ua", { script: "cyrillic" }),
  BG: G("bg", "불가리아어", "불가리아", "bulgaria", "google.bg", { script: "cyrillic" }),
  RS: G("sr", "세르비아어", "세르비아", "serbia", "google.rs"),
  MK: G("mk", "마케도니아어", "북마케도니아", "north macedonia", "google.mk", { script: "cyrillic" }),
  GR: G("el", "그리스어", "그리스", "greece", "google.gr", { script: "greek" }),
  CY: G("el", "그리스어", "키프로스", "cyprus", "google.com.cy", { script: "greek" }),
  FR: G("fr", "프랑스어", "프랑스", "france", "google.fr"),
  MC: G("fr", "프랑스어", "모나코", "monaco", "google.fr"),
  BE: G("fr", "프랑스어", "벨기에", "belgium", "google.be"),
  LU: G("fr", "프랑스어", "룩셈부르크", "luxembourg", "google.lu"),
  DE: G("de", "독일어", "독일", "germany", "google.de"),
  AT: G("de", "독일어", "오스트리아", "austria", "google.at"),
  CH: G("de", "독일어", "스위스", "switzerland", "google.ch"),
  LI: G("de", "독일어", "리히텐슈타인", "liechtenstein", "google.li"),
  IT: G("it", "이탈리아어", "이탈리아", "italy", "google.it"),
  SM: G("it", "이탈리아어", "산마리노", "san marino", "google.sm"),
  VA: G("it", "이탈리아어", "바티칸", "italy", "google.it"),
  MT: G("en", "영어", "몰타", "malta", "google.com.mt"),
  ES: G("es", "스페인어", "스페인", "spain", "google.es"),
  AD: G("ca", "카탈루냐어", "안도라", "andorra", "google.ad"),
  PT: G("pt", "포르투갈어", "포르투갈", "portugal", "google.pt"),
  NL: G("nl", "네덜란드어", "네덜란드", "netherlands", "google.nl"),
  GB: G("en", "영어", "영국", "united kingdom", "google.co.uk"),
  IE: G("en", "영어", "아일랜드", "ireland", "google.ie"),
  PL: G("pl", "폴란드어", "폴란드", "poland", "google.pl"),
  SK: G("sk", "슬로바키아어", "슬로바키아", "slovakia", "google.sk"),
  HU: G("hu", "헝가리어", "헝가리", "hungary", "google.hu"),
  RO: G("ro", "루마니아어", "루마니아", "romania", "google.ro"),
  MD: G("ro", "루마니아어", "몰도바", "moldova", "google.md"),
  HR: G("hr", "크로아티아어", "크로아티아", "croatia", "google.hr"),
  SI: G("sl", "슬로베니아어", "슬로베니아", "slovenia", "google.si"),
  BA: G("bs", "보스니아어", "보스니아", "bosnia and herzegovina", "google.ba"),
  ME: G("sr", "몬테네그로어", "몬테네그로", "montenegro", "google.me"),
  AL: G("sq", "알바니아어", "알바니아", "albania", "google.al"),
  XK: G("sq", "알바니아어", "코소보", "kosovo", "google.com"),
  DK: G("da", "덴마크어", "덴마크", "denmark", "google.dk"),
  SE: G("sv", "스웨덴어", "스웨덴", "sweden", "google.se"),
  NO: G("no", "노르웨이어", "노르웨이", "norway", "google.no"),
  FI: G("fi", "핀란드어", "핀란드", "finland", "google.fi"),
  IS: G("is", "아이슬란드어", "아이슬란드", "iceland", "google.is"),
  EE: G("et", "에스토니아어", "에스토니아", "estonia", "google.ee"),
  LV: G("lv", "라트비아어", "라트비아", "latvia", "google.lv"),
  LT: G("lt", "리투아니아어", "리투아니아", "lithuania", "google.lt"),
  TR: G("tr", "튀르키예어", "튀르키예", "turkey", "google.com.tr"),
};

export function localInfo(country: string): LocalInfo | undefined {
  return LOCAL[country];
}

/** 화면에 보일 검색 방법 설명 (예: "Yandex(yandex.ru) · 러시아어", "Google 프랑스(google.fr) · 프랑스어") */
export function portalLabel(country: string, viaSerpApi: boolean): string {
  const l = LOCAL[country];
  if (!l) return "웹 검색";
  if (!viaSerpApi) return `${l.langKo} 웹 검색 (${l.engine === "yandex" ? "Yandex" : "Google"} 대신)`;
  return l.engine === "yandex" ? `Yandex(${l.domain}) · ${l.langKo}` : `Google ${l.countryKo}(${l.domain}) · ${l.langKo}`;
}

/** 코드 검사: 현지어 검색어가 그 언어의 문자로 쓰였는지 (키릴·그리스 문자 언어만) */
export function looksLocal(query: string, country: string): boolean {
  const l = LOCAL[country];
  if (!query.trim()) return false;
  if (/[가-힣]/.test(query)) return false; // 한국어가 섞이면 현지어 검색어가 아님
  if (l?.script === "cyrillic") return /[А-Яа-яЁёІіЇїЄєЎў]/.test(query);
  if (l?.script === "greek") return /[Α-Ωα-ω]/.test(query);
  return true;
}

/** "맛집", "명소"에 해당하는 현지어 단어 — 검색어는 "도시 이름 + 이 단어"처럼 짧고 단순하게 */
const WORDS: Record<string, [food: string, sight: string]> = {
  ru: ["рестораны", "достопримечательности"],
  uk: ["ресторани", "пам'ятки"],
  bg: ["ресторанти", "забележителности"],
  mk: ["ресторани", "знаменитости"],
  sr: ["restorani", "znamenitosti"],
  bs: ["restorani", "znamenitosti"],
  hr: ["restorani", "znamenitosti"],
  sl: ["restavracije", "znamenitosti"],
  el: ["εστιατόρια", "αξιοθέατα"],
  fr: ["restaurants", "à voir"],
  de: ["Restaurants", "Sehenswürdigkeiten"],
  it: ["ristoranti", "cosa vedere"],
  es: ["restaurantes", "qué ver"],
  ca: ["restaurants", "què veure"],
  pt: ["restaurantes", "o que visitar"],
  nl: ["restaurants", "bezienswaardigheden"],
  en: ["restaurants", "things to do"],
  pl: ["restauracje", "atrakcje"],
  cs: ["restaurace", "památky"],
  sk: ["reštaurácie", "pamiatky"],
  hu: ["éttermek", "látnivalók"],
  ro: ["restaurante", "obiective turistice"],
  sq: ["restorante", "vende turistike"],
  da: ["restauranter", "seværdigheder"],
  sv: ["restauranger", "sevärdheter"],
  no: ["restauranter", "severdigheter"],
  fi: ["ravintolat", "nähtävyydet"],
  is: ["veitingastaðir", "áhugaverðir staðir"],
  et: ["restoranid", "vaatamisväärsused"],
  lv: ["restorāni", "apskates objekti"],
  lt: ["restoranai", "lankytinos vietos"],
  tr: ["restoranlar", "gezilecek yerler"],
};

/** 현지 검색어 만들기 (AI 없이): 예) "Москва рестораны", "Paris restaurants" */
export function localQueries(country: string, localName: string): { foodQuery?: string; sightQuery?: string } {
  const l = LOCAL[country];
  const w = l && WORDS[l.lang];
  if (!w || !localName.trim()) return {};
  return { foodQuery: `${localName} ${w[0]}`, sightQuery: `${localName} ${w[1]}` };
}
