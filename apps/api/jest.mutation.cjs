// Jest config for mutation testing (stryker.config.mjs): the unit project,
// limited to the specs that cover the mutated modules. Integration specs need
// Postgres and are left out.
const { projects } = require('./jest.config.cjs');

const unit = projects.find((p) => p.displayName === 'unit');

module.exports = {
  ...unit,
  testRegex: [
    'common/amount\\.spec\\.ts$',
    'execution/(scaled-amount|stock-decimals|jupiter-slippage)\\.spec\\.ts$',
    'strategies/(limits|run-proposal|watch|watch-note|templates)\\.spec\\.ts$',
  ],
};
