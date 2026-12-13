import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { loadAppEnv } from '../src/config/env.schema';
import {
  CoinGeckoClient,
  sessionCloses,
  COINGECKO_ETF_COINS,
} from '../src/coingecko/coingecko.client';
const coins = {
  QQQ: COINGECKO_ETF_COINS.QQQ,
  SPY: COINGECKO_ETF_COINS.SPY,
  GLD: COINGECKO_ETF_COINS.GLD,
  NVDA: 'nvidia-xstock',
  AAPL: 'apple-xstock',
  TSLA: 'tesla-xstock',
  AMZN: 'amazon-xstock',
  MSFT: 'microsoft-xstock',
};
async function main() {
  mkdirSync('.cache/bench/year', { recursive: true });
  const cg = new CoinGeckoClient(loadAppEnv());
  for (const [ticker, id] of Object.entries(coins)) {
    const file = '.cache/bench/year/' + ticker + '.json';
    if (existsSync(file)) continue;
    try {
      const bars = sessionCloses(
        await cg.priceRange(id, new Date('2025-07-01'), new Date('2026-12-12')),
      );
      process.stdout.write(
        [
          ticker,
          bars.length,
          ...[bars.at(0), bars.at(-1)].map(
            (b) => b && new Date(b.session).toISOString().slice(0, 10),
          ),
        ].join(' ') + '\n',
      );
      if (bars.length)
        writeFileSync(file, JSON.stringify({ id, bars }), { flag: 'wx' });
    } catch (e) {
      process.stderr.write(
        ticker + ' ' + (e instanceof Error ? e.name : 'failed') + '\n',
      );
    }
  }
}
void main();
