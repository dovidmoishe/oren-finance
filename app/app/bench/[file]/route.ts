import { benchPublished } from "@/services/bench-publication";
import { evidence } from "../evidence";

const downloads = new Map(Object.entries(evidence).map(([key, value]) => [`${key}.json`, value]));
const headers = { "Cache-Control": "private, no-store" };

export async function GET(_request: Request, context: { params: Promise<{ file: string }> }) {
  const { file } = await context.params;
  const data = downloads.get(file);
  if (!data || !(await benchPublished())) return new Response(null, { status: 404, headers });
  return Response.json(data, { headers });
}
