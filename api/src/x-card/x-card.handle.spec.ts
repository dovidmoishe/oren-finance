import { normaliseXHandle } from './x-card.handle';

describe('normaliseXHandle', () => {
  it.each([
    ['dave', 'dave'],
    ['  Dave_99  ', 'Dave_99'],
    ['@Dave', 'Dave'],
    [' @dave ', 'dave'],
    ['x.com/Dave', 'Dave'],
    ['twitter.com/dave', 'dave'],
    ['https://x.com/Dave', 'Dave'],
    ['http://twitter.com/dave', 'dave'],
    ['https://www.x.com/dave', 'dave'],
    ['https://mobile.twitter.com/dave', 'dave'],
    ['www.twitter.com/dave/', 'dave'],
    ['https://x.com/dave/status/1234567890?s=20', 'dave'],
    ['x.com/dave?lang=en', 'dave'],
    ['https://x.com/dave#top', 'dave'],
    ['HTTPS://X.COM/Dave', 'Dave'],
    ['x.com/@dave', 'dave'],
    ['a', 'a'],
    ['abcdefghijklmno', 'abcdefghijklmno'],
  ])('reads %p as %p', (input, handle) => {
    expect(normaliseXHandle(input)).toBe(handle);
  });

  it.each([
    [''],
    ['   '],
    ['@'],
    ['@@dave'],
    ['abcdefghijklmnop'],
    ['dave smith'],
    ['dave-smith'],
    ['dave.eth'],
    ['dåve'],
    ['x.com'],
    ['x.com/'],
    ['https://x.com/'],
    ['https://example.com/dave'],
    ['https://x.com.evil.test/dave'],
    ['https://evilx.com/dave'],
    ['https://x.com/dave-smith'],
    ['ftp://x.com/dave'],
    ['javascript:alert(1)'],
    // X's own pages are not accounts.
    ['x.com/home'],
    ['https://x.com/search?q=nvda'],
    ['https://twitter.com/explore'],
    ['x.com/i/flow/login'],
    ['https://x.com/Settings/account'],
    ['https://twitter.com/intent/tweet?text=hi'],
  ])('rejects %p', (input) => {
    expect(normaliseXHandle(input)).toBeUndefined();
  });

  it('reads the account an intent link names', () => {
    expect(
      normaliseXHandle('https://twitter.com/intent/user?screen_name=Dave'),
    ).toBe('Dave');
    expect(
      normaliseXHandle('x.com/intent/follow?screen_name=dave&lang=en'),
    ).toBe('dave');
  });
});
