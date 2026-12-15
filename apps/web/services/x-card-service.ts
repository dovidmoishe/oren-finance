import type { CreateInterestsCardRequest, CreateXCardRequest, CreateXCardResponse, XCard, XCardAction, XCardOptOutRequest, XCardWallResponse } from "@/types/x-card";
import { cardImagePath, cardVideoPath, parseCreateXCardResponse, parseOptOutResponse, parseXCardWall } from "@/lib/x-card";
import { apiRequest } from "./api-client";

type TokenGetter = () => Promise<string | null>;

/**
 * Making a card is public. A signed-in visitor still sends their token, so the card records
 * who made it; a missing token just means the request goes without one.
 */
async function optionalAuthorization(getAccessToken: TokenGetter | undefined): Promise<Record<string, string>> {
  const token = getAccessToken ? await getAccessToken() : null;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** The card of an X account. A fresh card comes back at once; otherwise its recent posts are read, which takes a little while. */
export async function createXCard(request: CreateXCardRequest, getAccessToken?: TokenGetter): Promise<CreateXCardResponse> {
  return parseCreateXCardResponse(
    await apiRequest<unknown>("x-card", {
      method: "POST",
      cache: "no-store",
      body: request,
      headers: await optionalAuthorization(getAccessToken),
    }),
  );
}

/** The free card from three interests, shown under the typed handle: no X read, so it's quick. */
export async function createInterestsCard(request: CreateInterestsCardRequest, getAccessToken?: TokenGetter): Promise<CreateXCardResponse> {
  return parseCreateXCardResponse(
    await apiRequest<unknown>("x-card/interests", {
      method: "POST",
      cache: "no-store",
      body: request,
      headers: await optionalAuthorization(getAccessToken),
    }),
  );
}

/** One page of the public wall: posts cards, newest first. `before` is the last page's `next`. */
export async function getXCardWall(before: string | undefined, signal?: AbortSignal): Promise<XCardWallResponse> {
  return parseXCardWall(await apiRequest<unknown>("x-card/wall", { query: { before }, signal }));
}

/** Opts a handle out of cards: its cards are deleted, it leaves the wall and it is never read again. */
export async function optOutXCard(request: XCardOptOutRequest): Promise<{ ok: true }> {
  return parseOptOutResponse(await apiRequest<unknown>("x-card/opt-out", { method: "POST", cache: "no-store", body: request }));
}

/** Counts a share-button click. Fire and forget: `keepalive` lets it survive the page opening X. */
export function recordCardAction(id: string, action: XCardAction) {
  apiRequest<{ ok: true }>(`x-card/${encodeURIComponent(id)}/action`, {
    method: "POST",
    keepalive: true,
    body: { action },
  }).catch(() => {
    // Counting is best effort; a lost click never blocks sharing.
  });
}

/**
 * The render server was busy (503) or this visitor started too many fresh videos (429):
 * try again after `retryAfterMs`. A busy wait is capped at 30 s; a limit's wait is kept
 * as sent, so the caller can tell it is too long to wait out.
 */
export class CardRenderBusyError extends Error {
  constructor(
    readonly retryAfterMs: number,
    readonly limited = false,
  ) {
    super(limited ? "Card render limit reached" : "Card render busy");
  }
}

function busyOrFailed(response: Response, what: string) {
  if (response.status === 503 || response.status === 429) {
    const limited = response.status === 429;
    const seconds = Number(response.headers.get("retry-after"));
    const asked = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 5000;
    return new CardRenderBusyError(limited ? asked : Math.min(asked, 30_000), limited);
  }
  return new Error(`${what} unavailable`);
}

/** The card's download image from the web app's own image route, as a file to share. */
export async function loadCardImage(card: Pick<XCard, "id" | "username">, signal?: AbortSignal): Promise<File> {
  const response = await fetch(cardImagePath(card.id, true), { signal });
  if (!response.ok) throw busyOrFailed(response, "Card image");
  return new File([await response.blob()], `oren-card-${card.username}.png`, { type: "image/png" });
}

/** The personalized reveal video from the web app's video route. Encoding takes a few seconds. */
export async function loadCardVideo(card: Pick<XCard, "id" | "username">, signal?: AbortSignal): Promise<File> {
  const response = await fetch(cardVideoPath(card.id), { signal });
  if (!response.ok || response.headers.get("content-type") !== "video/mp4") throw busyOrFailed(response, "Video");
  return new File([await response.blob()], `oren-card-${card.username}.mp4`, { type: "video/mp4" });
}
