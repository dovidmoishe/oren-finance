import { renderCardImage } from "@/lib/x-card-art";
import { fetchCard } from "@/lib/x-card-server";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const card = await fetchCard(id);
  if (card === null) return new Response("Card not found", { status: 404 });
  if (!card) return new Response("Card unavailable", { status: 503, headers: { "Retry-After": "30" } });

  return renderCardImage(card, new URL(request.url).searchParams.get("download") === "1" ? "portrait" : "landscape");
}
