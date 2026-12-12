import { HoldersController } from './holders.controller';
import { Module } from '@nestjs/common';
import { CoinGeckoModule } from '../coingecko/coingecko.module';
import { TokensModule } from '../tokens/tokens.module';
import { HoldersRepository } from './holders.repository';
import { HoldersService } from './holders.service';
import { HoldersWorker } from './holders.worker';

/** Holder counts for stock tokens on Solana (CoinGecko onchain data, beta). */
@Module({
  imports: [CoinGeckoModule, TokensModule],
  controllers: [HoldersController],
  providers: [HoldersRepository, HoldersService, HoldersWorker],
  exports: [HoldersService],
})
export class HoldersModule {}
