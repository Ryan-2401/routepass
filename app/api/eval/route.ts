// 보고서용 비교 실험 엔드포인트 (토큰이 맞을 때만 동작, 실험 후 삭제 예정)
import { createHash } from "node:crypto";
import { evalCity, evalTransport } from "@/lib/server/eval";

export const maxDuration = 300;
const TOKEN_SHA256 = "dc59c3e208806d4e8ac7890b133b2948f4adf820f0659ab7d1c43fc72d199f22";

export async function POST(req: Request) {
  const token = req.headers.get("x-eval-token") ?? "";
  if (createHash("sha256").update(token).digest("hex") !== TOKEN_SHA256) return Response.json({ error: "forbidden" }, { status: 403 });
  const body = (await req.json()) as { action: string; [k: string]: unknown };
  if (body.action === "city") return Response.json(await evalCity(body as unknown as Parameters<typeof evalCity>[0]));
  if (body.action === "transport") return Response.json(await evalTransport(body as unknown as Parameters<typeof evalTransport>[0]));
  return Response.json({ error: "unknown action" }, { status: 400 });
}
