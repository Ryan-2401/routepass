// 현지어·현지 포털 검색 — 러시아·벨라루스는 Yandex(SerpApi), 나머지는 Tavily에 언어·나라 지정
import "server-only";
import { cached, DAY } from "@/lib/cache";
import { env } from "@/lib/env";
import { type LocalInfo, localInfo, portalLabel } from "@/lib/local-search";
import type { SearchHit } from "@/lib/server/verify";

export interface LocalSearchResult {
  hits: SearchHit[];
  read?: number; // 본문까지 읽은 페이지 수
  label: string; // 예: "Yandex · 러시아어"
  query: string;
}

type SerpOrganic = { title?: string; link?: string; snippet?: string; date?: string };
const toHits = (rows: SerpOrganic[] = []): SearchHit[] =>
  rows
    .filter((r) => r.link && r.title)
    .slice(0, 8)
    .map((r) => ({ title: r.title!, url: r.link!, content: r.snippet ?? "", published_date: r.date }));

/** 그 나라 1위 검색엔진을 SerpApi로 검색 (러시아=Yandex, 그 외=그 나라 Google) */
async function topEngine(query: string, l: LocalInfo, country: string): Promise<SearchHit[]> {
  return cached(`serp:${l.domain}:${l.lang}:${query}`, DAY / 2, async () => {
    const params: Record<string, string> =
      l.engine === "yandex"
        ? { engine: "yandex", text: query.slice(0, 380), yandex_domain: l.domain, lang: l.lang }
        : { engine: "google", q: query, google_domain: l.domain, gl: country.toLowerCase(), hl: l.lang, num: "10" };
    const res = await fetch("https://serpapi.com/search.json?" + new URLSearchParams({ ...params, api_key: env.serpApiKey }), { signal: AbortSignal.timeout(25000) });
    if (!res.ok) throw new Error(`${l.engine} 검색 오류 ${res.status}`);
    return toHits(((await res.json()) as { organic_results?: SerpOrganic[] }).organic_results);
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

/**
 * 검색엔진 요약문(특히 Yandex)은 짧아서 식당 이름이 빠지는 경우가 많음 →
 * 상위 몇 페이지는 본문을 읽어(Tavily Extract) 요약문 대신 사용
 */
export async function readTopPages(hits: SearchHit[], n = 3): Promise<{ hits: SearchHit[]; read: number }> {
  if (!env.tavilyKey || !hits.length) return { hits, read: 0 };
  const urls = hits.slice(0, n).map((h) => h.url);
  try {
    const pages = await cached(`extract:${urls.join("|")}`, DAY, async () => {
      const res = await fetch("https://api.tavily.com/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.tavilyKey}` },
        body: JSON.stringify({ urls, extract_depth: "basic" }),
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) throw new Error(`Tavily extract 오류 ${res.status}`);
      return ((await res.json()) as { results?: { url: string; raw_content?: string }[] }).results ?? [];
    });
    let read = 0;
    const out = hits.map((h) => {
      const page = pages.find((p) => p.url === h.url);
      if (!page?.raw_content) return h;
      read++;
      return { ...h, content: `${h.content}\n${page.raw_content.replace(/\s+/g, " ").slice(0, 3500)}` };
    });
    return { hits: out, read };
  } catch {
    return { hits, read: 0 };
  }
}

/** 현지어 검색어를 그 나라 사람들이 가장 많이 쓰는 검색엔진으로 검색 (SerpApi가 안 되면 Tavily 현지어 검색으로 대신) */
export async function localSearch(query: string, country: string): Promise<LocalSearchResult> {
  const l = localInfo(country);
  if (!l) return { hits: [], label: "웹 검색", query };
  if (env.serpApiKey) {
    try {
      return { hits: await topEngine(query, l, country), label: portalLabel(country, true), query };
    } catch {
      // 한도 초과 등 → 아래 대체 검색
    }
  }
  return { hits: await tavilyLocal(query, l.lang, l.countryEn), label: portalLabel(country, false), query };
}
