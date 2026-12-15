import { createHash, randomUUID } from 'node:crypto';
import type { VersionAuthoring } from '../../types/strategies';
import { type StrategySecrets, StrategySecretUnreadableError } from './secrets';
import type { VersionRow } from './strategy-versions.store';

export const sha256 = (text: string) =>
  createHash('sha256').update(text).digest('hex');

export type SealedVersion = {
  id: string;
  source: string;
  authoring: VersionAuthoring;
};

export class StrategyVersionSecrets {
  constructor(private readonly secrets: StrategySecrets) {}

  async sealStrategy(input: {
    ownerId: string;
    thesis: string | null;
    source: string;
    authoring: VersionAuthoring;
  }) {
    const id = randomUUID();
    const thesis = await this.secrets.sealNullable(
      input.ownerId,
      'strategy.thesis',
      input.thesis,
      id,
    );
    const sealed = await this.sealVersion(
      input.ownerId,
      input.source,
      input.authoring,
    );
    return { id, thesis, sealed };
  }

  async thesis(strategy: {
    ownerId: string | null;
    thesis: string | null;
    id: string;
  }) {
    return strategy.ownerId === null
      ? strategy.thesis
      : this.secrets.openNullable(
          strategy.ownerId,
          'strategy.thesis',
          strategy.thesis,
          strategy.id,
        );
  }

  /** The stored forms of an owner's code and authoring thesis. */
  async sealVersion(
    ownerId: string,
    source: string,
    authoring: VersionAuthoring,
  ): Promise<SealedVersion> {
    const id = randomUUID();
    return {
      id,
      source: await this.secrets.seal(
        ownerId,
        'strategy_version.source',
        source,
        id,
      ),
      authoring: {
        ...authoring,
        thesis: await this.secrets.sealNullable(
          ownerId,
          'strategy_version.authoring_thesis',
          authoring.thesis,
          id,
        ),
      },
    };
  }

  /** A stored version with its owner's code and thesis opened. Built-ins are stored open. */
  async reveal(v: VersionRow, ownerId: string | null): Promise<VersionRow> {
    if (ownerId === null) return v;
    const source = await this.secrets.open(
      ownerId,
      'strategy_version.source',
      v.source,
      v.id,
    );
    // Even valid ciphertext from the same owner must match the approved version.
    if (sha256(source) !== v.sha256)
      throw new StrategySecretUnreadableError('authentication_failed');
    const thesis = v.authoring?.thesis ?? null;
    return {
      ...v,
      source,
      authoring: v.authoring && {
        ...v.authoring,
        thesis: await this.secrets.openNullable(
          ownerId,
          'strategy_version.authoring_thesis',
          thesis,
          v.id,
        ),
      },
    };
  }
}
