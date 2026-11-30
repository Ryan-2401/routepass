// 도시 하나만 다시 만들기 (실패한 도시 재시도용)
import { z } from "zod";
import { json, readBody } from "@/lib/server/http";
import { fillCity } from "@/lib/server/planner";
import { TripRequestSchema } from "@/lib/schemas";
import type { CityStay } from "@/lib/types";

export const maxDuration = 180;

const Body = z.object({
  request: TripRequestSchema,
  index: z.number().int().min(0).max(20),
  total: z.number().int().min(1).max(20),
  stay: z.object({
    place: z.object({ name: z.string(), nameEn: z.string(), country: z.string().length(2), lat: z.number(), lng: z.number() }).passthrough(),
    arrive: z.string(),
    depart: z.string(),
    nights: z.number().int().min(0).max(60),
    days: z.array(z.object({ date: z.string() }).passthrough()).max(60),
  }).passthrough(),
});

export async function POST(req: Request) {
  const body = await readBody(req, Body);
  if (body instanceof Response) return body;
  const stay = { ...body.stay, days: body.stay.days.map((d) => ({ date: d.date, theme: "", items: [] })) } as unknown as CityStay;
  const notes = await fillCity(body.request, stay, body.index, body.total);
  return json({ stay, notes });
}
