import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

test("blog content does not link to the Oren source repository", () => {
  const blog = new URL("../app/blog/", import.meta.url);
  const files = readdirSync(blog, { recursive: true }).filter((file) => /\.(?:tsx?|mdx?)$/.test(file));
  const repository = /(?:github\.com|githubusercontent\.com)\/(?:repos\/)?dovidmoishe\/oren-finance(?![\w-])/i;
  const offenders = files.filter((file) => repository.test(readFileSync(new URL(file, blog), "utf8")));

  assert.deepEqual(offenders, [], "Remove Oren repository links from these blog files");
});
