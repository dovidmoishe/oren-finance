import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Satori renders this file's image elements to pixels for the Wrapped routes.
    files: ["lib/wrapped-art.tsx"],
    rules: { "@next/next/no-img-element": "off" },
    linterOptions: { reportUnusedDisableDirectives: "error" },
  },
  {
    // Product UI copy goes through t(). Marketing pages, the blog and Wrapped
    // are English-only and keep their copy inline, so they are not checked.
    files: ["app/app/**/*.tsx", "app/settings/**/*.tsx", "app/connect/**/*.tsx", "components/**/*.tsx"],
    ignores: ["components/landing/**", "components/wrapped/**", "components/brand/**", "components/changelog/**", "components/seo/**"],
    rules: {
      "react/jsx-no-literals": ["warn", { allowedStrings: ["·", "—", "–", "%", "/", "(", ")", "×", "•", "$", "+", "-", ":", "…", "|", "&middot;"] }],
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
