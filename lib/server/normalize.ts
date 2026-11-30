// AI 출력의 정해진 값(종류·시간대·이동수단 등)을 코드가 정리
import "server-only";

/**
 * AI가 정해진 값 대신 비슷한 말을 쓰는 경우(예: kind에 "experience", slot에 "morning")를 코드가 정해진 값으로 바꿈.
 * 이런 사소한 형식 차이 때문에 도시 일정 전체가 실패하던 문제를 막음 (2026-11-30 실험·테스트에서 실패 원인 1위)
 */
export function normalizeChoice<T extends string>(allowed: readonly T[], words: Partial<Record<T, string[]>>, fallback?: T) {
  return (v: unknown): unknown => {
    const s = String(v ?? "").trim().toLowerCase();
    if ((allowed as readonly string[]).includes(s)) return s as T;
    for (const t of allowed) if (words[t]?.some((w) => s.includes(w))) return t;
    return fallback ?? v; // 기본값이 없으면 그대로 두어 스키마 검사에서 걸리게 함
  };
}
