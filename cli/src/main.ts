#!/usr/bin/env node
import { runApp } from 'tui';
import { createOrenApp } from './app.ts';
import { login, loginFromShell, signedIn } from './auth.ts';
import { createOren } from './oren.ts';
import { openUrl } from './open-url.ts';
import { resolve } from 'node:path';
import { copyImage, postUrl, saveCard } from './stack/card.ts';
import { readStack } from './stack/stack.ts';
import { clearCredentials } from './store.ts';
import { printable } from './format.ts';
import { VERSION } from './version.ts';

const HELP = `oren — your stocks in the terminal

  oren            your portfolio
  oren ask        talk to Oren's agent: ask, research, get a quote
  oren ask "…"    ask straight away
  oren stack      the public companies your codebase runs on
  oren NVDA       a stock's chart and signals
  oren login      connect your Oren account
  oren logout     forget this terminal's sign-in
  oren --version, -v  print the package version

Trades open a review you sign in your own Oren wallet.`;

async function main(argv: string[]): Promise<number> {
  const [command] = argv;
  const separator = argv.indexOf('--');
  const beforeSeparator = separator === -1 ? argv : argv.slice(0, separator);
  const firstOperand = beforeSeparator.findIndex((arg) => !arg.startsWith('-'));
  const subcommands = ['ask', 'chat', 'login', 'logout', 'stack', 'help'];
  const flagArgs = subcommands.includes(beforeSeparator[firstOperand])
    ? beforeSeparator.slice(0, firstOperand)
    : beforeSeparator;
  if (flagArgs.includes('--version') || flagArgs.includes('-v')) {
    console.log(VERSION);
    return 0;
  }
  if (flagArgs.includes('--help') || flagArgs.includes('-h') || command === 'help') {
    console.log(HELP);
    return 0;
  }
  if (command === 'login') {
    await loginFromShell();
    console.log('Connected. Run oren to see your stocks.');
    return 0;
  }
  if (command === 'logout') {
    clearCredentials();
    console.log('Signed out. Revoke the connection in Oren settings to end it everywhere.');
    return 0;
  }

  const oren = createOren();
  let assetId: string | undefined;
  const stackRoot = command === 'stack' ? resolve(argv[1] ?? '.') : undefined;
  const asking = command === 'ask' || command === 'chat';
  const question = asking ? argv.slice(1).join(' ').trim() : '';
  if (command && !stackRoot && !asking) {
    const [hit] = await oren.search(command);
    if (!hit) {
      console.error(`No stock matches “${printable(command)}”.`);
      return 1;
    }
    assetId = hit.id;
  }

  let redraw = () => {};
  let quit = () => {};
  const connected = signedIn();
  const app = createOrenApp(
    {
      oren,
      signedIn: connected,
      login,
      openUrl,
      stack: { read: (root) => readStack(root, oren), save: (stack) => saveCard(stack), copyImage, postUrl },
      redraw: () => redraw(),
      quit: () => quit(),
    },
    asking
      ? connected
        ? { kind: 'chat' }
        : { kind: 'welcome', then: { kind: 'chat' } }
      : stackRoot
      ? { kind: 'stack', root: stackRoot }
      : assetId
        ? { kind: 'stock', assetId }
        : connected
          ? { kind: 'home' }
          : { kind: 'welcome', then: { kind: 'home' } },
  );
  const running = runApp({ view: app.view, keys: app.keys });
  redraw = running.redraw;
  quit = running.stop;
  if (question) app.ask(question);
  const code = await running.done();
  app.stop();
  return code;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(printable(error instanceof Error ? error.message : String(error)));
    process.exit(1);
  },
);
