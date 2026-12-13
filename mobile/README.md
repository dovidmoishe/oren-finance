# Oren mobile

The Oren Android app for Solana Seeker. You can browse tokenized stocks, see each stock's token priced on CoinGecko next to the stock, ask Oren, set email price alerts and trade from a mobile or embedded wallet. Tap a stock in the home screen widget to open its chart, then share the day’s move as a card.

It runs on the live Oren API (`EXPO_PUBLIC_OREN_API_URL`). Live builds use Solana mainnet. Demo builds (`EXPO_PUBLIC_OREN_DEMO=1`) use fixtures and devnet.

## Stack

- [Expo](https://expo.dev) development client and Expo Router
- [TanStack Query](https://tanstack.com/query) for server state, zustand for UI state
- [@solana/kit](https://www.solanakit.com/), [Mobile Wallet Adapter](https://wallet-ui.dev/) and Privy embedded wallets
- [HeroUI Native](https://heroui.com/docs/native) and [Uniwind](https://uniwind.dev/)

## Run it

```bash
npm install
cp .env.example .env.local   # set the API URL and Privy ids
npm run android              # build and install the dev client
npm run dev                  # start Metro
```

It needs native modules, so use the development build, not Expo Go.

## Checks

```bash
npx tsc --noEmit && npm run lint:check && npm run format:check && npm test
```

## Layout

| Path             | What lives there                  |
| ---------------- | --------------------------------- |
| `src/app`        | Routes (screens)                  |
| `src/store`      | Query hooks and zustand stores    |
| `src/services`   | API client and Solana signing     |
| `src/components` | UI                                |
| `src/widget`     | Android home screen widget        |
| `assets/images`  | App icon, Oren mark and paintings |

Money moves follow propose → prepare → sign → broadcast. The API prepares every transaction, and the app only signs what the API prepared for the signed-in wallet.
