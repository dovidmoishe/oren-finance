/** Replies shared by several commands. Plain text: no parse_mode. */
export const COPY = {
  linkFirst:
    'This chat isn’t linked to Oren yet. Open Oren, go to Settings → Preferences → Telegram and press Connect Telegram.',
  codeRefused: 'That link has expired. Make a new one in Oren settings.',
  agentsOff: 'Agents aren’t available on your Oren account yet.',
  unknown: 'I don’t know that one. Send /help to see what I can do.',
} as const;

/** Replies to a plain message, which goes to the Oren agent. */
export const CHAT_COPY = {
  tooLong: 'That message is too long for me. Try something shorter.',
  noWallet:
    'I can’t find the Oren wallet on your account. Open Oren once to finish setting it up, then write again.',
  dailyLimit:
    'You’ve reached today’s message limit with Oren. Try again later.',
  failed: 'I couldn’t answer that just now. Try again in a minute.',
  empty: 'I don’t have an answer for that one.',
} as const;
