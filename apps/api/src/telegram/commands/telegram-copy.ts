/** Replies shared by several commands. Plain text: no parse_mode. */
export const COPY = {
  linkFirst:
    'This chat isn’t linked to Oren yet. Open Oren, go to Settings → Preferences → Telegram and press Connect Telegram.',
  codeRefused: 'That link has expired. Make a new one in Oren settings.',
  agentsOff: 'Agents aren’t available on your Oren account yet.',
  unknown: 'I don’t know that one. Send /help to see what I can do.',
} as const;
