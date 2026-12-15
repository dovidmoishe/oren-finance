import { Module } from '@nestjs/common';
import { AlchemyClient } from './alchemy.client';
import { AlchemyService } from './alchemy.service';
import {
  solanaConnectionProvider,
  SOLANA_CONNECTION,
} from './solana-connection';

@Module({
  providers: [AlchemyClient, AlchemyService, solanaConnectionProvider],
  exports: [AlchemyService, AlchemyClient, SOLANA_CONNECTION],
})
export class AlchemyModule {}
