import { Test } from '@nestjs/testing';
import { OPENAI_CLIENT } from '../agent/openai.provider';
import { AlchemyService } from '../alchemy/alchemy.service';
import { PrivyWalletAuth } from '../auth/privy-wallet-auth';
import { APP_ENV, DRIZZLE } from '../config/constants';
import { JupiterGateway } from '../execution/jupiter/jupiter-gateway';
import { PortfolioService } from '../portfolio/portfolio.service';
import { TokensService } from '../tokens/tokens.service';
import { WrappedController } from './wrapped.controller';
import { WrappedLookupService } from './wrapped-lookup.service';
import { WrappedPersonaWriter } from './wrapped.persona-writer';
import { WrappedPrices } from './wrapped.prices';
import { WrappedRepository } from './wrapped.repository';
import { WrappedScanner } from './wrapped.scanner';
import { WrappedService } from './wrapped.service';

jest.mock('@privy-io/node', () => ({ PrivyClient: jest.fn() }));

describe('WrappedModule providers', () => {
  it('resolves the address lookup service through Nest', async () => {
    // The wrapped providers as WrappedModule registers them. Only external
    // dependencies (database, auth, chain and price clients, OpenAI) are stubbed.
    const moduleRef = await Test.createTestingModule({
      controllers: [WrappedController],
      providers: [
        WrappedRepository,
        WrappedScanner,
        WrappedService,
        WrappedLookupService,
        WrappedPrices,
        WrappedPersonaWriter,
        { provide: DRIZZLE, useValue: {} },
        { provide: APP_ENV, useValue: {} },
        { provide: OPENAI_CLIENT, useValue: null },
        { provide: PrivyWalletAuth, useValue: {} },
        { provide: AlchemyService, useValue: {} },
        { provide: TokensService, useValue: {} },
        { provide: JupiterGateway, useValue: {} },
        { provide: PortfolioService, useValue: {} },
      ],
    }).compile();
    expect(moduleRef.get(WrappedLookupService)).toBeInstanceOf(
      WrappedLookupService,
    );
    expect(moduleRef.get(WrappedController)).toBeInstanceOf(WrappedController);
    await moduleRef.close();
  });
});
