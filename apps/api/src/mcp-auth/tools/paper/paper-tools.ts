import { z } from 'zod';
import {
  MAX_PAPER_BUY_USD,
  MIN_PAPER_BUY_USD,
} from '../../../paper/orders/paper-orders.service';
import { defineMcpTool, jsonResult, textError } from '../mcp-tool';
import { PaperQuoteUnavailableError } from '../../../paper/orders/paper-order.errors';
import { refusalsAsErrors } from '../playbooks/playbook-access';
import { offersPaper, PAPER_NOTE } from './paper-access';

const NOT_ON = 'Paper trading is not available for this account.';

/** "No quote right now" is a 503 with a fixed message the user can act on. */
const quoteGap = (error: unknown) =>
  error instanceof PaperQuoteUnavailableError;

export const getPaperAccountTool = defineMcpTool({
  name: 'get_paper_account',
  title: 'Get paper account',
  description: `Read the user's paper trading account: cash, each holding with its shares, cost and value at a live sell quote, and the total next to the 10,000 USD it started with. A value Oren could not price is null, never zero. ${PAPER_NOTE}`,
  inputSchema: z.object({}),
  annotations: { readOnlyHint: true, openWorldHint: false },
  available: offersPaper('oren.read'),
  handler: (deps, _input, context) =>
    refusalsAsErrors(
      'get_paper_account',
      context,
      async () => {
        const paper = deps.paperOrders;
        if (!paper?.enabledFor(context.connection.userId))
          return textError(NOT_ON);
        return jsonResult(
          await paper.orders.account(context.connection.userId),
        );
      },
      quoteGap,
    ),
});

export const listPaperOrdersTool = defineMcpTool({
  name: 'list_paper_orders',
  title: 'List paper orders',
  description: `List the user's latest paper orders, newest first, each with what was bought or sold, the amount, the fee, the cash left after it and the explanation recorded when it filled. Agents' own orders are read with get_agent. ${PAPER_NOTE}`,
  inputSchema: z.object({}),
  annotations: { readOnlyHint: true, openWorldHint: false },
  available: offersPaper('oren.read'),
  handler: (deps, _input, context) =>
    refusalsAsErrors(
      'list_paper_orders',
      context,
      async () => {
        const paper = deps.paperOrders;
        if (!paper?.enabledFor(context.connection.userId))
          return textError(NOT_ON);
        return jsonResult({
          orders: await paper.orders.orders(context.connection.userId),
        });
      },
      quoteGap,
    ),
});

export const placePaperOrderTool = defineMcpTool({
  name: 'place_paper_order',
  title: 'Place paper order',
  description: `Buy or sell a stock in the user's paper account at a live quote. Use the assetId from search_stocks. A buy takes amountUsd (${MIN_PAPER_BUY_USD} to ${MAX_PAPER_BUY_USD}); a sell takes percent of the holding (1 to 100). Pass an idempotencyKey so a retry never fills twice. Fills at once under the paper cost model and returns what filled with its explanation. ${PAPER_NOTE}`,
  inputSchema: z.object({
    assetId: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[A-Za-z0-9._:-]+$/),
    side: z.enum(['buy', 'sell']),
    amountUsd: z
      .number()
      .finite()
      .min(MIN_PAPER_BUY_USD)
      .max(MAX_PAPER_BUY_USD)
      .optional(),
    percent: z.number().int().min(1).max(100).optional(),
    idempotencyKey: z
      .string()
      .regex(/^[A-Za-z0-9_-]{8,64}$/)
      .optional(),
  }),
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  available: offersPaper('oren.trade.prepare'),
  handler: (deps, input, context) =>
    refusalsAsErrors(
      'place_paper_order',
      context,
      async () => {
        const paper = deps.paperOrders;
        const owner = context.connection.userId;
        if (!paper?.enabledFor(owner)) return textError(NOT_ON);
        const { assetId, idempotencyKey } = input;
        if (input.side === 'buy') {
          if (input.amountUsd === undefined || input.percent !== undefined)
            return textError('A paper buy takes amountUsd only.');
          return jsonResult(
            await paper.orders.place(owner, {
              side: 'buy',
              assetId,
              amountUsd: input.amountUsd,
              idempotencyKey,
            }),
          );
        }
        if (input.percent === undefined || input.amountUsd !== undefined)
          return textError('A paper sell takes percent of the holding only.');
        return jsonResult(
          await paper.orders.place(owner, {
            side: 'sell',
            assetId,
            percent: input.percent,
            idempotencyKey,
          }),
        );
      },
      quoteGap,
    ),
});
