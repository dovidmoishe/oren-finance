import type { AppEnv } from '../config/env.schema';
import type { XCardPickRow } from '../database/schema';
import { equalPlan } from './x-card.basket-plan';
import { WEIGH_TIMEOUT_MS, XCardWeigher } from './x-card.weigher';

const env = { OPENAI_MODEL: 'test-model' } as AppEnv;
const picks: XCardPickRow[] = [
  {
    assetId: 'nvda',
    ticker: 'NVDA',
    name: 'NVIDIA',
    theme: 'late-night coding sessions',
    posts: 6,
  },
  {
    assetId: 'sbux',
    ticker: 'SBUX',
    name: 'Starbucks',
    theme: 'coffee runs',
    posts: 3,
  },
  { assetId: 'ttwo', ticker: 'TTWO', name: 'Take-Two', posts: 1 },
];

/** The OpenAI SDK is the network edge; this fakes `responses.create`. */
function weigherWith(create: jest.Mock) {
  const client = { responses: { create } };
  return { weigher: new XCardWeigher(client as never, env), create };
}

function completed(body: unknown) {
  return jest.fn().mockResolvedValue({
    status: 'completed',
    output_text: JSON.stringify(body),
  });
}

describe('XCardWeigher', () => {
  it('stores the model weights for a posts card, given only the picks', async () => {
    const { weigher, create } = weigherWith(
      completed({
        weights: [
          {
            ticker: 'NVDA',
            weight: 55,
            reason: 'most of the posts are about late-night coding',
          },
          { ticker: 'SBUX', weight: 30, reason: 'coffee runs come up a lot' },
          { ticker: 'TTWO', weight: 15, reason: 'a post about games' },
        ],
      }),
    );
    const plan = await weigher.weigh(picks, 'posts');
    expect(plan).toEqual({
      source: 'ai',
      weights: [
        {
          assetId: 'nvda',
          weightPercent: 55,
          reason: 'most of the posts are about late-night coding',
        },
        {
          assetId: 'sbux',
          weightPercent: 30,
          reason: 'coffee runs come up a lot',
        },
        { assetId: 'ttwo', weightPercent: 15, reason: 'a post about games' },
      ],
    });
    const [request, options] = create.mock.calls[0] as [
      { input: string; reasoning: unknown },
      { timeout: number; maxRetries: number },
    ];
    expect(JSON.parse(request.input)).toEqual({
      stocks: [
        {
          ticker: 'NVDA',
          name: 'NVIDIA',
          theme: 'late-night coding sessions',
          posts: 6,
        },
        { ticker: 'SBUX', name: 'Starbucks', theme: 'coffee runs', posts: 3 },
        { ticker: 'TTWO', name: 'Take-Two', theme: null, posts: 1 },
      ],
    });
    expect(request.reasoning).toEqual({ effort: 'low' });
    expect(options).toEqual({ timeout: WEIGH_TIMEOUT_MS, maxRetries: 0 });
  });

  it('splits an interests card equally without calling the model', async () => {
    const { weigher, create } = weigherWith(jest.fn());
    expect(await weigher.weigh(picks, 'interests')).toEqual(equalPlan(picks));
    expect(create).not.toHaveBeenCalled();
  });

  it('splits equally when there is no model key', async () => {
    const weigher = new XCardWeigher(null, env);
    expect(await weigher.weigh(picks, 'posts')).toEqual(equalPlan(picks));
  });

  it('splits equally when the model fails, times out or answers badly', async () => {
    const timeout = Object.assign(new Error('Request timed out.'), {
      name: 'APIConnectionTimeoutError',
    });
    for (const create of [
      jest.fn().mockRejectedValue(timeout),
      jest.fn().mockResolvedValue({ status: 'incomplete', output_text: '' }),
      jest
        .fn()
        .mockResolvedValue({ status: 'completed', output_text: 'not json' }),
      completed({ weights: [{ ticker: 'NVDA', weight: 100, reason: '' }] }),
    ]) {
      const { weigher } = weigherWith(create);
      expect(await weigher.weigh(picks, 'posts')).toEqual(equalPlan(picks));
    }
  });
});
