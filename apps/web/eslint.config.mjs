import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Satori renders these image elements to pixels. next/image cannot draw them.
    files: ["lib/wrapped-art.tsx", "lib/stock-og.tsx"],
    rules: { "@next/next/no-img-element": "off" },
    linterOptions: { reportUnusedDisableDirectives: "error" },
  },
  {
    // Product UI copy goes through t(). Marketing pages, the blog and Wrapped
    // are English-only and keep their copy inline, so they are not checked.
    // The crawlable SEO copy in components/seo is English like the page
    // metadata, and the preview banner only shows on staff review deployments.
    files: ["app/app/**/*.tsx", "app/settings/**/*.tsx", "app/connect/**/*.tsx", "components/**/*.tsx"],
    ignores: ["components/landing/**", "components/wrapped/**", "components/brand/**", "components/changelog/**", "components/seo/**", "components/preview-banner.tsx"],
    rules: {
      "react/jsx-no-literals": ["error", {
        allowedStrings: [
          "·", "—", "–", "%", "/", "(", ")", "×", "•", "$", "+", "-", ":", "…", "...", "|", "&middot;",
          // Names that read the same in every language: the brand, the network,
          // and currency and token codes.
          "Oren", "Solana", "USD", "USDC", "SOL",
        ],
      }],
    },
  },
  {
    // Tests must assert behaviour. See "Tests" in AGENTS.md for what not to write.
    files: ["tests/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": ["error",
        {
          selector: "CallExpression[callee.object.name=/^(it|test|describe)$/][callee.property.name='only']",
          message: "Focused tests skip the rest of the suite in CI.",
        },
        {
          selector: "CallExpression[callee.name=/^(it|test)$/] > Literal.arguments:first-child[value=/^(should )?(be defined|be created|exists?|is defined|renders?( without crashing)?)$/i]",
          message: "A test that only checks something renders or exists protects nothing. Assert what the user sees or does.",
        },
        {
          selector: "CallExpression[callee.property.name=/^toMatch(Inline|File)?Snapshot$/]",
          message: "Snapshots mirror the source. Assert the behaviour that matters instead.",
        },
      ],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
