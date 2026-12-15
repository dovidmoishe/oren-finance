import type { IncomingMessage, ServerResponse } from 'node:http';
import { loggedPath, requestId } from './logging.module';

function exchange(header?: string | string[]) {
  const set = jest.fn();
  const request = { headers: { 'x-request-id': header } };
  const response = { setHeader: set };
  const id = requestId(
    request as unknown as IncomingMessage,
    response as unknown as ServerResponse,
  );
  return { id, echoed: set.mock.calls[0] as [string, string] };
}

describe('request ids', () => {
  it('keeps a safe incoming id and echoes it', () => {
    const { id, echoed } = exchange('abc12345-req');
    expect(id).toBe('abc12345-req');
    expect(echoed).toEqual(['x-request-id', 'abc12345-req']);
  });

  it.each([
    undefined,
    '',
    'short',
    'has spaces in it',
    'x'.repeat(129),
    '{"inject":1}',
  ])('mints a new id for %p', (header) => {
    const { id, echoed } = exchange(header);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(echoed).toEqual(['x-request-id', id]);
  });

  it('uses the first of repeated headers', () => {
    expect(exchange(['first-id-123', 'second-id-456']).id).toBe('first-id-123');
  });
});

describe('logged paths', () => {
  it('drops query strings, which can carry OAuth codes', () => {
    expect(loggedPath('/oauth/callback?code=secret&state=x')).toBe(
      '/oauth/callback',
    );
    expect(loggedPath('/api/health')).toBe('/api/health');
    expect(loggedPath(undefined)).toBe('');
  });
});
