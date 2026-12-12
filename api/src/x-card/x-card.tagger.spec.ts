import type OpenAI from 'openai';
import { NotFoundError } from 'openai';
import type { AppEnv } from '../config/env.schema';
import { LABEL_MAX, THEME_MAX } from './x-card.scoring';
import { modelFailure, outputTokens, XCardTagger } from './x-card.tagger';

interface SentSchema {
  properties: {
    label: { pattern: string };
    themes: { items: { properties: { theme: { pattern: string } } } };
  };
}

/** Sends one tagging request through a fake OpenAI client and returns what was sent. */
async function sentRequest(posts: number) {
  const create = jest.fn().mockResolvedValue({
    status: 'completed',
    output_text: JSON.stringify({ label: 'Builder', tags: [], themes: [] }),
  });
  const tagger = new XCardTagger(
    { responses: { create } } as unknown as OpenAI,
    { OPENAI_MODEL: 'test-model' } as AppEnv,
  );
  await tagger.tag(
    'bio',
    Array.from({ length: posts }, (_, i) => ({ id: `${i}`, text: 'coffee' })),
    [{ assetId: 'sbux', ticker: 'SBUX', name: 'Starbucks' }],
  );
  const [request] = create.mock.calls[0] as [
    { max_output_tokens: number; text: { format: { schema: SentSchema } } },
  ];
  return request;
}

describe('XCardTagger request', () => {
  it('bounds the label and themes to the lengths the card shows', async () => {
    const { properties } = (await sentRequest(30)).text.format.schema;
    const label = new RegExp(properties.label.pattern);
    const theme = new RegExp(properties.themes.items.properties.theme.pattern);
    expect(label.test('a'.repeat(LABEL_MAX))).toBe(true);
    expect(label.test('a'.repeat(LABEL_MAX + 1))).toBe(false);
    expect(label.test('two\nlines')).toBe(false);
    expect(theme.test('a'.repeat(THEME_MAX))).toBe(true);
    expect(theme.test('a'.repeat(THEME_MAX + 1))).toBe(false);
  });

  it('sizes the output budget to the posts read, up to the old ceiling', async () => {
    expect((await sentRequest(30)).max_output_tokens).toBe(outputTokens(31));
    expect(outputTokens(31)).toBe(4_050);
    expect(outputTokens(101)).toBe(6_000);
  });
});

describe('modelFailure', () => {
  // Every OpenAI SDK error is named "Error", so logging the name hid a retired model.
  it('names the failure behind an OpenAI error', () => {
    const retired = new NotFoundError(
      404,
      { message: 'The model has been deprecated', code: 'model_not_found' },
      'The model has been deprecated',
      new Headers(),
    );
    expect(modelFailure(retired)).toEqual({
      error: 'NotFoundError',
      status: 404,
      code: 'model_not_found',
    });
    expect(modelFailure(new SyntaxError('bad json'))).toEqual({
      error: 'SyntaxError',
    });
  });
});
