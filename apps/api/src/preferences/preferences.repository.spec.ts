import { drizzle } from 'drizzle-orm/pg-proxy';
import type { Database } from '../database/database.provider';
import { PreferencesRepository } from './preferences.repository';

describe('preferences repository', () => {
  it('retains themes and existing sectors while discarding unknown identifiers', async () => {
    const query = jest
      .fn<Promise<{ rows: string[][][] }>, [string, unknown[]]>()
      .mockResolvedValue({
        rows: [[['artificialIntelligence', 'energy', 'obsolete-topic']]],
      });
    const reader = new PreferencesRepository(
      drizzle(query) as unknown as Database,
    );
    await expect(reader.getSectors('did:privy:alice')).resolves.toEqual([
      'artificialIntelligence',
      'energy',
    ]);
    expect(query.mock.calls[0][1]).toEqual(['did:privy:alice']);
  });
});
