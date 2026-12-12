// Mutation testing: Stryker changes the code (flips a comparison, drops a
// line) and reruns the tests. A change no test notices marks a test that
// isn't protecting that code. Runs weekly in .github/workflows/mutation.yml;
// run locally with `pnpm run test:mutation`. Keep `mutate` to pure money and
// rule logic so a run stays under the workflow's time limit.
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  testRunner: 'jest',
  // pnpm's strict node_modules hides plugins from discovery, so name it.
  plugins: ['@stryker-mutator/jest-runner'],
  jest: { projectType: 'custom', configFile: 'jest.mutation.cjs' },
  coverageAnalysis: 'perTest',
  mutate: [
    'src/common/amount.ts',
    'src/execution/jupiter-slippage.ts',
    'src/strategies/limits.ts',
    'src/strategies/holds.ts',
  ],
  reporters: ['clear-text', 'html', 'progress'],
  htmlReporter: { fileName: 'reports/mutation/index.html' },
  thresholds: { high: 90, low: 75, break: null },
  tempDirName: '.stryker-tmp',
  cleanTempDir: 'always',
};
