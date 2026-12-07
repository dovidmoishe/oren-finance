import { apiRequest } from "./api-client";

export type WaitlistSource = "hero" | "how-it-works" | "autonomous-page" | "footer";

/** Joins the autonomous trading waitlist. The API answers the same whether or not the email was already on it. */
export function joinWaitlist(input: { email: string; consent: boolean; source: WaitlistSource; website: string }) {
  return apiRequest<{ ok: true }>("/waitlist", { method: "POST", body: input });
}

/** Confirms a sign-up with the token from the confirmation email. */
export function confirmWaitlist(token: string) {
  return apiRequest<{ ok: true }>("/waitlist/confirm", { method: "POST", body: { token } });
}
