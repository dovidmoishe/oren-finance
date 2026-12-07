import { Logger } from '@nestjs/common';

const logger = new Logger('GrowthReporting');

/** Reporting must never break login, research, or trades. */
export async function observeGrowth(
  task: () => Promise<unknown>,
): Promise<void> {
  try {
    await task();
  } catch (error) {
    // The core request already succeeded or failed on its own.
    logger.warn(
      `Growth reporting failed: error=${error instanceof Error ? error.name : 'Error'}`,
    );
  }
}
