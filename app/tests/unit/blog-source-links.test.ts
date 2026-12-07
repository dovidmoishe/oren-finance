// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

/** Source guard: the public blog must never link to the private Oren repository. */
it("blog content does not link to the Oren source repository", () => {
  const blog = new URL("../../app/blog/", import.meta.url);
  const files = readdirSync(blog, { recursive: true, encoding: "utf8" }).filter((file) => /\.(?:tsx?|mdx?)$/.test(file));
  const repository = /(?:github\.com|githubusercontent\.com)\/(?:repos\/)?dovidmoishe\/oren-finance(?![\w-])/i;
  const offenders = files.filter((file) => repository.test(readFileSync(new URL(file, blog), "utf8")));
  expect(files.length).toBeGreaterThan(0);
  expect(offenders).toEqual([]);
});
