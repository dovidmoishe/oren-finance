// One Jest config. Each project keeps its own module mapping:
// - unit: the default suite. Solana libraries are replaced by local mocks.
// - mcp-guard and withdrawals: run against the real @solana/web3.js and
//   @solana/spl-token, so they must never pick up the unit mocks.
// Plain `jest` (and `pnpm test -- <path>`) runs only unit, as before. The
// real-library suites run when named: `jest --selectProjects mcp-guard`.
const transform = { '^.+\\.(t|j)s$': 'ts-jest' };
// Tests read the shared contracts from source; only the built API needs the
// package's compiled dist/. The path goes through node_modules so a Stryker
// sandbox, which links node_modules, resolves it too.
const contracts = {
  '^@oren/contracts/(.*)$': '<rootDir>/../node_modules/@oren/contracts/src/$1',
};
const realLibraries = {
  rootDir: 'src',
  testEnvironment: 'node',
  transform,
  moduleNameMapper: { ...contracts, '^uuid$': '<rootDir>/test/uuid.mock.ts' },
};

const unit = {
  displayName: 'unit',
  rootDir: 'src',
  moduleFileExtensions: ['js', 'json', 'ts'],
  testRegex: '.*\\.spec\\.ts$',
  testEnvironment: 'node',
  transform,
  moduleNameMapper: {
    ...contracts,
    '^@solana/web3\\.js$': '<rootDir>/test/solana-web3.mock.ts',
    '^@solana/spl-token$': '<rootDir>/test/solana-spl-token.mock.ts',
  },
};

const selecting = process.argv.some((arg) =>
  arg.startsWith('--selectProjects'),
);

/** @type {import('jest').Config} */
module.exports = {
  collectCoverageFrom: ['src/**/*.(t|j)s'],
  coverageDirectory: 'coverage',
  projects: [
    unit,
    ...(selecting
      ? [
          {
            ...realLibraries,
            displayName: 'mcp-guard',
            testRegex: 'mcp-auth/.*\\.real\\.test\\.ts$',
          },
          {
            ...realLibraries,
            displayName: 'withdrawals',
            testRegex: 'execution/withdrawal(-stocks)?\\.real\\.test\\.ts$',
          },
        ]
      : []),
  ],
};
