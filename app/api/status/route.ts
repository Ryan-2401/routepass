import { env, keyStatus } from "@/lib/env";

/** ?check=groq 이면 Groq 키가 실제로 유효한지 모델 목록 조회로 확인 (사용량을 쓰지 않음) */
export async function GET(req: Request) {
  const base = { ...keyStatus(), version: (process.env.VERCEL_GIT_COMMIT_SHA || "local").slice(0, 7) };
  if (new URL(req.url).searchParams.get("check") !== "groq" || !env.groqKey) return Response.json(base);
  try {
    const res = await fetch("https://api.groq.com/openai/v1/models", { headers: { Authorization: `Bearer ${env.groqKey}` }, signal: AbortSignal.timeout(10000) });
    const ids = res.ok ? ((await res.json()) as { data?: { id: string }[] }).data?.map((m) => m.id) ?? [] : [];
    return Response.json({ ...base, groqCheck: { status: res.status, gptOss120b: ids.includes("openai/gpt-oss-120b"), gptOss20b: ids.includes("openai/gpt-oss-20b") } });
  } catch (e) {
    return Response.json({ ...base, groqCheck: { error: (e as Error).message } });
  }
}
