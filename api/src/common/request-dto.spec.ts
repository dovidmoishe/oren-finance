import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Parse, don't validate: every `@Body()` and whole-object `@Query()` must be a
 * DTO class the global ValidationPipe can check. `unknown`, `any`, inline object
 * types and `Record<…>` skip validation entirely, so they are refused here.
 */
const UNCHECKED =
  /@(Body|Query)\(\)\s*(?:\{[^}]*\}|\w+)\??\s*:\s*(unknown|any\b|\{|Record<|Partial<|Pick<|Omit<)/g;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.ts$/.test(name) && !/\.(spec|test)\.ts$/.test(name) ? [path] : [];
  });
}

describe('request bodies and queries', () => {
  it('are typed with a validated DTO in every controller', () => {
    const root = join(__dirname, '..');
    const offenders = sources(root).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(UNCHECKED)].map(
        (match) => `${relative(root, file)}: ${match[0]}`,
      ),
    );
    expect(offenders).toEqual([]);
  });

  it('catches the patterns it is meant to catch', () => {
    for (const line of [
      '@Body() body: unknown',
      '@Body() body: { note?: unknown }',
      '@Query() query: Pick<Foo, "a">',
      '@Body() body?: Record<string, unknown>',
    ])
      expect(line.match(UNCHECKED)).not.toBeNull();
    expect('@Body() body: CreateAlertDto'.match(UNCHECKED)).toBeNull();
  });
});
