/**
 * Linking a Telegram chat to an Oren account. From the linked chat the user
 * lists their agents and pauses or resumes them.
 */

/** `GET /telegram/link`. */
export interface TelegramLinkStatus {
  /** Telegram is configured on this server. When false, Settings hides the row. */
  enabled: boolean;
  linked: boolean;
  /** The linked Telegram username, without the @, when it has one. */
  username?: string;
}

/** `POST /telegram/link-code`: a single-use link that expires. */
export interface TelegramLinkCode {
  /** `https://t.me/<bot>?start=<code>`. Opening it and pressing Start links the chat. */
  url: string;
  /** ISO instant the code stops working. */
  expiresAt: string;
}

/** `DELETE /telegram/link`. */
export interface TelegramUnlinkResponse {
  linked: false;
}
