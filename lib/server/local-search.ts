// 현지어·현지 포털 검색 — 러시아·벨라루스는 Yandex(SerpApi), 나머지는 Tavily에 언어·나라 지정
import "server-only";
import { cached, DAY } from "@/lib/cache";
import { env } from "@/lib/env";
import { localInfo, portalLabel } from "@/lib/local-search";
import type { SearchHit } from "@/lib/server/verify";

export interface LocalSearchResult {
  hits: SearchHit[];
  label: string; // 예: "Yandex · 러시아어"
  query: string;
}

async function yandex(query: string, domain: string): Promise<SearchHit[]> {
  return cached(`yandex:${domain}:${query}`, DAY / 2, async () => {
    const url = "https://serpapi.com/search.json?" + new URLSearchParams({ engine: "yandex", text: query.slice(0, 380), yandex_domain: domain, lang: "ru", api_key: env.serpApiKey });
    const res = await fetch(url, { signal: AbortSignal.timeout(25000) });
    if (!res.ok) throw new Error(`Yandex 검색 오류 ${res.status}`);
    const data = (await res.json()) as { organic_results?: { title?: string; link?: string; snippet?: string; date?: string }[] };
    return (data.organic_results ?? [])
      .filter((r) => r.link && r.title)
      .slice(0, 8)
      .map((r) => ({ title: r.title!, url: r.link!, content: r.snippet ?? "", published_date: r.date }));
  });
}

async function tavilyLocal(query: string, lang: string, countryEn: string): Promise<SearchHit[]> {
  return cached(`tavily-local:${lang}:${countryEn}:${query}`, DAY, async () => {
    const send = (withCountry: boolean) =>
      fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.tavilyKey}` },
        body: JSON.stringify({ query, search_depth: "basic", max_results: 6, include_answer: false, topic: "general", language: lang, ...(withCountry ? { country: countryEn } : {}) }),
        signal: AbortSignal.timeout(20000),
      });
    let res = await send(true);
    if (res.status === 400) res = await send(false); // 나라 이름을 받지 않는 경우 언어만으로 다시
    if (!res.ok) throw new Error(`Tavily 오류 ${res.status}`);
    return ((await res.json()) as { results?: SearchHit[] }).results ?? [];
  });
}

/** 현지어 검색어를 그 나라 포털 방식으로 검색 */
export async function localSearch(query: string, country: string): Promise<LocalSearchResult> {
  const l = localInfo(country);
  const canYandex = !!env.serpApiKey;
  if (l?.portal === "yandex" && canYandex) {
    try {
      return { hits: await yandex(query, l.yandexDomain ?? "yandex.ru"), label: portalLabel(country, true), query };
    } catch {
      // Yandex가 안 되면 아래 Tavily(러시아어)로 대신
    }
  }
  if (!l) return { hits: [], label: "웹 검색", query };
  return { hits: await tavilyLocal(query, l.lang, l.countryEn), label: portalLabel(country, false), query };
}
