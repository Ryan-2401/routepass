// 나라별 현지어·현지 포털 정보 (AI 없이 표로 정함)
// 러시아·벨라루스는 Yandex가 주 포털, 나머지 유럽은 Google이 주 포털이라 현지어 + 그 나라 결과 우선으로 검색
export interface LocalInfo {
  lang: string; // ISO 639-1
  langKo: string;
  countryEn: string; // Tavily country 이름 (영어 전체 이름)
  portal: "yandex" | "web";
  yandexDomain?: string;
  script?: "cyrillic" | "greek"; // 검색어가 이 문자로 쓰였는지 코드로 확인
}

const L = (lang: string, langKo: string, countryEn: string, extra: Partial<LocalInfo> = {}): LocalInfo => ({ lang, langKo, countryEn, portal: "web", ...extra });

export const LOCAL: Record<string, LocalInfo> = {
  RU: L("ru", "러시아어", "russia", { portal: "yandex", yandexDomain: "yandex.ru", script: "cyrillic" }),
  BY: L("ru", "러시아어", "belarus", { portal: "yandex", yandexDomain: "yandex.by", script: "cyrillic" }),
  UA: L("uk", "우크라이나어", "ukraine", { script: "cyrillic" }),
  BG: L("bg", "불가리아어", "bulgaria", { script: "cyrillic" }),
  RS: L("sr", "세르비아어", "serbia"),
  MK: L("mk", "마케도니아어", "north macedonia", { script: "cyrillic" }),
  GR: L("el", "그리스어", "greece", { script: "greek" }),
  CY: L("el", "그리스어", "cyprus", { script: "greek" }),
  FR: L("fr", "프랑스어", "france"),
  MC: L("fr", "프랑스어", "monaco"),
  BE: L("fr", "프랑스어", "belgium"),
  LU: L("fr", "프랑스어", "luxembourg"),
  DE: L("de", "독일어", "germany"),
  AT: L("de", "독일어", "austria"),
  CH: L("de", "독일어", "switzerland"),
  LI: L("de", "독일어", "liechtenstein"),
  IT: L("it", "이탈리아어", "italy"),
  SM: L("it", "이탈리아어", "san marino"),
  VA: L("it", "이탈리아어", "italy"),
  MT: L("en", "영어", "malta"),
  ES: L("es", "스페인어", "spain"),
  AD: L("ca", "카탈루냐어", "andorra"),
  PT: L("pt", "포르투갈어", "portugal"),
  NL: L("nl", "네덜란드어", "netherlands"),
  GB: L("en", "영어", "united kingdom"),
  IE: L("en", "영어", "ireland"),
  PL: L("pl", "폴란드어", "poland"),
  CZ: L("cs", "체코어", "czech republic"),
  SK: L("sk", "슬로바키아어", "slovakia"),
  HU: L("hu", "헝가리어", "hungary"),
  RO: L("ro", "루마니아어", "romania"),
  MD: L("ro", "루마니아어", "moldova"),
  HR: L("hr", "크로아티아어", "croatia"),
  SI: L("sl", "슬로베니아어", "slovenia"),
  BA: L("bs", "보스니아어", "bosnia and herzegovina"),
  ME: L("sr", "몬테네그로어", "montenegro"),
  AL: L("sq", "알바니아어", "albania"),
  XK: L("sq", "알바니아어", "kosovo"),
  DK: L("da", "덴마크어", "denmark"),
  SE: L("sv", "스웨덴어", "sweden"),
  NO: L("no", "노르웨이어", "norway"),
  FI: L("fi", "핀란드어", "finland"),
  IS: L("is", "아이슬란드어", "iceland"),
  EE: L("et", "에스토니아어", "estonia"),
  LV: L("lv", "라트비아어", "latvia"),
  LT: L("lt", "리투아니아어", "lithuania"),
  TR: L("tr", "튀르키예어", "turkey"),
};

export function localInfo(country: string): LocalInfo | undefined {
  return LOCAL[country];
}

/** 화면에 보일 검색 방법 설명 */
export function portalLabel(country: string, yandexAvailable: boolean): string {
  const l = LOCAL[country];
  if (!l) return "웹 검색";
  if (l.portal === "yandex" && yandexAvailable) return `Yandex · ${l.langKo}`;
  return `${l.langKo} 검색 · 현지 결과 우선`;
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
