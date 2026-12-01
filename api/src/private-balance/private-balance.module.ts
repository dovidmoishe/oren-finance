import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ExecutionModule } from '../execution/execution.module';
import { PrivateAccountRepository } from './private-account.repository';
import { PrivateAddService } from './private-add.service';
import { PrivateBalanceController } from './private-balance.controller';
import { PrivateBalanceService } from './private-balance.service';
import { RingsDepositBuilder } from './rings-deposit.builder';
import { SolanaForwardController } from './solana-forward.controller';

@Module({
  imports: [AuthModule, ExecutionModule],
  controllers: [PrivateBalanceController, SolanaForwardController],
  providers: [
    PrivateAccountRepository,
    PrivateBalanceService,
    PrivateAddService,
    RingsDepositBuilder,
  ],
  exports: [PrivateBalanceService, PrivateAccountRepository],
})
export class PrivateBalanceModule {}
