/**
 * Linking a Telegram chat to an Oren account. From the linked chat the user
 * chats with Oren, trades, and lists, pauses or resumes their agents.
 */

/** `GET /telegram/link`. */
export interface TelegramLinkStatus {
  /** Telegram is configured on this server. When false, Settings hides the row. */
  enabled: boolean;
  linked: boolean;
  /** The linked Telegram username, without the @, when it has one. */
  username?: string;
  /**
   * Present when linked and this server can sign trades in chat. Without it,
   * or while off, each trade from Telegram is approved in Oren.
   */
  trading?: TelegramTradingStatus;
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

/** Whether Oren signs trades in the linked chat under the user's signing grant. */
export interface TelegramTradingStatus {
  enabled: boolean;
  /** ISO instant the chat's permission to sign ends; turn it on again after. */
  until?: string;
}
