import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const repository = /(?:github\.com|githubusercontent\.com)\/(?:repos\/)?dovidmoishe\/oren-finance(?![\w-])/i;

/**
 * Source guard: public content never links to the Oren repository, which the site treats as
 * private. The changelog is included because the release bot writes entries from GitHub releases.
 */
it.each([
  ["blog", "../../app/blog/", /\.(?:tsx?|mdx?)$/],
  ["changelog", "../../content/changelog/", /\.json$/],
])("%s content does not link to the Oren source repository", (_name, path, pattern) => {
  const folder = new URL(path, import.meta.url);
  const files = readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((file) => pattern.test(file));
  const offenders = files.filter((file) => repository.test(readFileSync(new URL(file, folder), "utf8")));
  expect(files.length).toBeGreaterThan(0);
  expect(offenders).toEqual([]);
});
