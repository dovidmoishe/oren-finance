import { splitTelegramText, toTelegramText } from './telegram-text';

describe('toTelegramText', () => {
  // Catches markdown reaching Telegram as raw ** and [](), since the bot sends without parse_mode.
  it('flattens the chat markdown and makes app links absolute', () => {
    const reply = [
      '## QQQ today',
      '**QQQ** is above its 200-day average. See [the chart](/app/stocks/qqq) or [Invesco](https://invesco.com).',
      '* first',
      ':::details Numbers',
      'Close 650.99',
      ':::',
    ].join('\n');
    expect(toTelegramText(reply, 'https://oren.finance/')).toBe(
      [
        'QQQ today',
        'QQQ is above its 200-day average. See the chart (https://oren.finance/app/stocks/qqq) or Invesco (https://invesco.com).',
        '- first',
        '',
        'Close 650.99',
      ].join('\n'),
    );
  });

  // Catches a link to "undefined/app/..." when the app origin isn't configured.
  it('keeps only the text of an app link when there is no app origin', () => {
    expect(toTelegramText('Open [your agent](/app/agents/1).')).toBe(
      'Open your agent.',
    );
  });
});

describe('splitTelegramText', () => {
  // Catches a long answer being cut off at Telegram's limit, or split mid-word.
  it('splits at paragraph breaks and keeps every word', () => {
    const paragraph = 'word '.repeat(15).trim();
    const text = [paragraph, paragraph, paragraph].join('\n\n');
    const parts = splitTelegramText(text, 160);
    expect(parts.every((part) => part.length <= 160)).toBe(true);
    expect(parts).toEqual([`${paragraph}\n\n${paragraph}`, paragraph]);
    expect(splitTelegramText('x'.repeat(25), 10)).toEqual([
      'x'.repeat(10),
      'x'.repeat(10),
      'x'.repeat(5),
    ]);
  });
});
