import { Logger } from '@nestjs/common';
import { optionalModel } from './optional-commentary';

it('distinguishes selection failures without logging raw provider details or losing the fallback', async () => {
  class ProviderError extends Error {}
  const warn = jest
    .spyOn(Logger.prototype, 'warn')
    .mockImplementation(() => undefined);
  try {
    for (const error of [
      new ProviderError('private payload'),
      new TypeError('private setting'),
    ]) {
      await expect(
        optionalModel(() => {
          throw error;
        }),
      ).resolves.toBeNull();
      expect(warn).toHaveBeenLastCalledWith(
        expect.objectContaining({ error: error.constructor.name }),
      );
    }
    expect(JSON.stringify(warn.mock.calls)).not.toContain('private');
  } finally {
    warn.mockRestore();
  }
});
