import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { WrappedAddressResponse, WrappedKind } from '../../types/wrapped';
import { APP_ENV } from '../config/constants';
import type { AppEnv } from '../config/env.schema';
import { InvalidWalletAddressError } from '../common/errors/provider.errors';
import { WalletAddressPipe } from '../common/pipes/wallet-address.pipe';
import {
  ADDRESS_LOOKUP_LIMIT_MESSAGE,
  hashLookupIp,
  LOOKUP_IP_PEPPER,
  lookupLimitKey,
  WRAPPED_LOOKUP_OWNER,
} from './wrapped.address-limit';
import type { WrappedRepository, WrappedRow } from './wrapped.repository';
import { localYear } from './wrapped.stats';
import {
  canRestartLookup,
  choices,
  chosenView,
  ID_PATTERN,
  isStale,
  lookupShareId,
  views,
  WrappedService,
} from './wrapped.service';

const walletPipe = new WalletAddressPipe();

/**
 * Public Wrapped for a pasted address. Claiming and scanning happen on POST.
 * The read never claims a slot or starts a scan, and it never returns an
 * owner's card. Days are UTC. Builds run on `WrappedService`; this class only
 * decides when one should start.
 */
@Injectable()
export class WrappedLookupService {
  private readonly logger = new Logger(WrappedLookupService.name);

  constructor(
    private readonly cards: WrappedRepository,
    private readonly wrapped: WrappedService,
    @Optional() @Inject(APP_ENV) private readonly env?: AppEnv,
  ) {}

  async lookup(ip: string, body: unknown): Promise<WrappedAddressResponse> {
    const wallet = this.lookupWallet(body);
    const kind = this.lookupKind(body);
    const pepper = this.lookupPepper();
    const year = localYear(Date.now(), 'UTC');
    const found = await this.cards.findActiveByWallet(wallet, year, 'lookup');
    const existing =
      found?.privyUserId === WRAPPED_LOOKUP_OWNER ? found : undefined;
    const restart =
      !!existing &&
      !this.wrapped.lookupBuildActive(existing.id) &&
      canRestartLookup(existing);
    const start = !existing || restart;
    if (start && !this.wrapped.reserveLookup())
      throw new ServiceUnavailableException(
        'Wrapped is busy. Try again shortly.',
      );
    let row: WrappedRow | undefined;
    let handoff = false;
    try {
      const gate = await this.cards.beginAddressLookup({
        ipHash: hashLookupIp(lookupLimitKey(ip), pepper),
        wallet,
        scan: start,
        budget: this.env?.WRAPPED_LOOKUP_SCANS_PER_HOUR ?? 30,
      });
      if (gate === 'limited')
        throw new HttpException(
          {
            statusCode: HttpStatus.TOO_MANY_REQUESTS,
            message: ADDRESS_LOOKUP_LIMIT_MESSAGE,
            error: 'ADDRESS_LOOKUP_LIMIT',
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      if (gate === 'busy')
        throw new ServiceUnavailableException(
          'Wrapped is busy. Try again shortly.',
        );
      await this.cards.pruneAddressLookups().catch((error: unknown) => {
        this.logger.warn(`Wrapped lookup prune skipped: ${message(error)}`);
      });
      if (existing && !restart) return this.addressStatus(existing, kind);
      const identity = { name: null, username: null, avatarUrl: null };
      row = existing
        ? await this.cards.restart(
            existing.id,
            existing.updatedAt,
            WRAPPED_LOOKUP_OWNER,
            identity,
          )
        : await this.cards.insertBuilding({
            id: randomBytes(9).toString('base64url'),
            privyUserId: WRAPPED_LOOKUP_OWNER,
            wallet,
            year,
            ...identity,
          });
      if (!row || this.wrapped.lookupBuildActive(row.id)) {
        const current =
          row ?? (await this.cards.findActiveByWallet(wallet, year, 'lookup'));
        if (!current || current.privyUserId !== WRAPPED_LOOKUP_OWNER)
          throw new ServiceUnavailableException(
            'Wrapped is busy. Try again shortly.',
          );
        return this.addressStatus(current, kind);
      }
      handoff = true;
    } finally {
      // The reservation is only the gap before the build is in lookupInFlight.
      if (start) this.wrapped.releaseLookupReservation();
    }
    const started = row;
    if (!handoff || !started)
      throw new ServiceUnavailableException(
        'Wrapped is busy. Try again shortly.',
      );
    this.wrapped.startTrackedLookupBuild(started);
    return { status: 'building', token: started.id, scanned: 0, total: null };
  }

  /** Status of a lookup card. No claim, no scan, and no owner card. */
  async readLookup(
    id: string,
    kind?: unknown,
  ): Promise<WrappedAddressResponse> {
    const wanted = this.lookupKind({ kind });
    if (!ID_PATTERN.test(id)) throw new NotFoundException('Wrapped not found');
    const row = await this.cards.findActive(id);
    if (!row || row.privyUserId !== WRAPPED_LOOKUP_OWNER)
      throw new NotFoundException('Wrapped not found');
    return this.addressStatus(row, wanted);
  }

  /** Public-safe status. Dollar figures, X identity and the account id stay off it. */
  private async addressStatus(
    row: WrappedRow,
    kind?: WrappedKind,
  ): Promise<WrappedAddressResponse> {
    const token = row.id;
    if (row.status === 'building') {
      return isStale(row)
        ? { status: 'failed', token }
        : { status: 'building', token, scanned: row.scanned, total: row.total };
    }
    if (row.status === 'empty')
      return { status: 'empty', token, year: row.year };
    if (row.status !== 'ready') return { status: 'failed', token };
    const view = kind ? views(row)[kind] : chosenView(row);
    if (!view) {
      throw new BadRequestException(
        kind === 'crypto'
          ? 'This wallet has no crypto trades this year.'
          : 'This wallet has no stock trades this year.',
      );
    }
    const ranks = await this.wrapped.ranksForLookup(row, view);
    const shareId = lookupShareId(row);
    return {
      status: 'ready',
      token,
      choices: choices(row),
      wrapped: {
        walletShort: `${row.wallet.slice(0, 4)}…${row.wallet.slice(-4)}`,
        stats: view.stats,
        ...(ranks ? { ranks } : {}),
        createdAt: row.createdAt.toISOString(),
        ...(shareId ? { shareId, number: row.serial } : {}),
      },
    };
  }

  /** Production without a hash key refuses the path. Other environments use a dev pepper. */
  private lookupPepper(): string {
    const key = this.env?.GROWTH_HASH_KEY?.trim();
    if (key) return key;
    if (this.env?.DEPLOYMENT_ENV === 'production')
      throw new ServiceUnavailableException('Wrapped lookup is unavailable.');
    return LOOKUP_IP_PEPPER;
  }

  private lookupWallet(body: unknown): string {
    const wallet = (body as { wallet?: unknown } | null)?.wallet;
    if (typeof wallet !== 'string')
      throw new BadRequestException('Enter a Solana address.');
    try {
      return walletPipe.transform(wallet);
    } catch (error) {
      if (error instanceof InvalidWalletAddressError)
        throw new BadRequestException('Enter a Solana address.');
      throw error;
    }
  }

  private lookupKind(body: unknown): WrappedKind | undefined {
    const kind = (body as { kind?: unknown } | null)?.kind;
    if (kind === undefined) return undefined;
    if (kind !== 'stocks' && kind !== 'crypto')
      throw new BadRequestException('kind must be stocks or crypto');
    return kind;
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
