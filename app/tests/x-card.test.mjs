import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { loadSeo } from "./support/load-seo.mjs";

const source = readFileSync(new URL("../lib/x-card.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function loadCard() {
  const seo = loadSeo();
  const exports = {};
  vm.runInNewContext(compiled, { exports, URL, require: (id) => (id === "./seo" ? seo : {}) });
  return exports;
}

const card = { id: "abcdefghijkl", username: "dave", name: "", picks: [{ ticker: "NVDA" }, { ticker: "SBUX" }, { ticker: "TSLA" }] };

test("the prefilled post lists cashtags and links the card", () => {
  const lib = loadCard();
  const rarity = lib.cardRarity(card.id);
  assert.equal(lib.shareText(card), `My X timeline in stocks: $NVDA $SBUX $TSLA\n\nPulled ${lib.withArticle(rarity)} card. What's yours?`);
  const intent = new URL(lib.shareIntentUrl(card));
  assert.equal(intent.origin + intent.pathname, "https://x.com/intent/post");
  assert.equal(intent.searchParams.get("url"), "https://oren.finance/card/abcdefghijkl?utm_source=x&utm_medium=social&utm_campaign=x_card");
  assert.match(intent.searchParams.get("text"), /\$NVDA \$SBUX \$TSLA/);
});

test("card paths, ids and names", () => {
  const lib = loadCard();
  assert.equal(lib.cardImagePath("abcdefghijkl", true), "/card/abcdefghijkl/image?download=1");
  assert.equal(lib.isCardId("abcdefghijkl"), true);
  assert.equal(lib.isCardId("../../etc/pw"), false);
  assert.equal(lib.displayName(card), "@dave");
  assert.equal(lib.displayName({ ...card, name: " Dave " }), "Dave");
});

test("rarity is a fixed draw from the card id, roughly at the stated odds", () => {
  const lib = loadCard();
  assert.equal(lib.cardRarity("abcdefghijkl"), lib.cardRarity("abcdefghijkl"));
  const counts = {};
  for (let i = 0; i < 20000; i++) {
    const rarity = lib.cardRarity(`card${String(i).padStart(8, "0")}`);
    counts[rarity] = (counts[rarity] ?? 0) + 1;
  }
  assert.ok(counts.Common > 9000 && counts.Common < 11000, JSON.stringify(counts));
  assert.ok(counts.Legendary > 100 && counts.Legendary < 320, JSON.stringify(counts));
  assert.equal(lib.withArticle("Epic"), "an Epic");
  assert.equal(lib.withArticle("Uncommon"), "an Uncommon");
  assert.equal(lib.withArticle("Rare"), "a Rare");
  assert.equal(lib.cardNumber(42), "#0042");
});

test("interests cards say so, and make-yours links carry the referring card", () => {
  const lib = loadCard();
  assert.match(lib.shareText({ ...card, source: "interests" }), /^My Oren card: \$NVDA \$SBUX \$TSLA/);
  assert.equal(lib.makeYoursPath("abcdefghijkl"), "/card?ref=abcdefghijkl");
});
