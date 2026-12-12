import { loadAppEnv } from '../src/config/env.schema';
import { DatabaseService } from '../src/database/database.provider';
import { HoldersRepository } from '../src/holders/holders.repository';
import { holderStudy } from '../src/strategies/holder-study';
import { loadAsset, MEASURED_ROUND_TRIP_BPS } from './strategy-data';

async function main() {
  const [assetId, ticker] = process.argv.slice(2);
  if (!assetId || !ticker || !/^[A-Z0-9.-]+$/.test(ticker))
    throw new Error('Pass a catalog asset id and its cached ticker');
  const database = new DatabaseService(loadAppEnv());
  try {
    const repo = new HoldersRepository(database.db);
    const coin = await repo.known(assetId);
    if (!coin || coin.symbol !== ticker + 'x')
      throw new Error('No matching verified xStock mapping');
    const history = await repo.observations(coin.mint);
    const asset = loadAsset(ticker, MEASURED_ROUND_TRIP_BPS);
    console.log(JSON.stringify(holderStudy(asset, history), null, 2));
  } finally {
    await database.onModuleDestroy();
  }
}
void main();
