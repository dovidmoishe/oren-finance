import { z } from 'zod';
import { TEST_PERIODS } from '../../../strategies/test-window';
import { defineMcpTool, jsonResult } from '../mcp-tool';
import {
  NO_CLAIMS,
  PLAYBOOK_WRITE_SCOPE,
  paramsSchema,
  playbookCall,
  readsPlaybooks,
  ticker,
  uuid,
} from './playbook-access';

const PERIODS = Object.keys(TEST_PERIODS) as [
  keyof typeof TEST_PERIODS,
  ...(keyof typeof TEST_PERIODS)[],
];

export const testPlaybookTool = defineMcpTool({
  name: 'test_playbook',
  title: 'Test playbook on history',
  description: `Replay a playbook version over past prices with paper money ("Try on history"), next to buying and holding the same stocks. Choose a period back from the last close (${PERIODS.join(', ')}), or optionally assets, params within the playbook's bounds and a starting amount. Limited to a few tests a day. Returns a testId at once; follow it with get_playbook_test. A past replay says nothing certain about the future. ${NO_CLAIMS}`,
  inputSchema: z.object({
    versionId: uuid('versionId'),
    period: z.enum(PERIODS).optional(),
    assets: z.array(ticker).min(1).max(10).optional(),
    params: paramsSchema.optional(),
    startingUsd: z.number().min(100).max(100_000).optional(),
  }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  available: readsPlaybooks(PLAYBOOK_WRITE_SCOPE),
  handler: (deps, { versionId, ...input }, context) =>
    playbookCall('test_playbook', deps, context, async (p, owner) => {
      // The test runs on after this reply and records its own failure.
      const { test } = await p.tests.start(owner, versionId, input);
      return jsonResult({
        ...test,
        next: 'Call get_playbook_test with this id until it finishes.',
      });
    }),
});
