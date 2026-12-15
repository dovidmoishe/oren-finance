import { mcpConsentScopes } from './consent-scopes';

const CLIENT = { executeEnabled: true, agentAllowed: false };
const TERMINAL = { executeEnabled: false, agentAllowed: true };

it('accepts the actual Codex OAuth request while separating identity from financial permissions', () => {
  expect(
    mcpConsentScopes(
      'openid oren.read oren.trade.prepare oren.trade.execute offline_access',
      CLIENT,
    ),
  ).toEqual({
    requested: [
      'openid',
      'oren.read',
      'oren.trade.prepare',
      'oren.trade.execute',
      'offline_access',
    ],
    resourceScopes: ['oren.read', 'oren.trade.prepare', 'oren.trade.execute'],
    oidcScopes: [
      'openid',
      'oren.read',
      'oren.trade.prepare',
      'oren.trade.execute',
      'offline_access',
    ],
    declinedScopes: [],
  });
});
it('preserves existing Claude scopes without granting unrequested identity or execute access', () => {
  expect(
    mcpConsentScopes('oren.read oren.trade.prepare offline_access', CLIENT),
  ).toEqual({
    requested: ['oren.read', 'oren.trade.prepare', 'offline_access'],
    resourceScopes: ['oren.read', 'oren.trade.prepare'],
    oidcScopes: ['oren.read', 'oren.trade.prepare', 'offline_access'],
    declinedScopes: [],
  });
});
it.each([
  'openid',
  'openid offline_access',
  '',
  'openid profile oren.read',
  'openid oren.trade.execute',
])('rejects unsupported scopes or identity-only requests: %s', (scope) => {
  expect(
    mcpConsentScopes(scope, { executeEnabled: false, agentAllowed: false }),
  ).toBeUndefined();
});

it('grants the agent scope to the Oren Terminal', () => {
  expect(
    mcpConsentScopes('oren.read oren.agent offline_access', TERMINAL),
  ).toEqual({
    requested: ['oren.read', 'oren.agent', 'offline_access'],
    resourceScopes: ['oren.read', 'oren.agent'],
    oidcScopes: ['oren.read', 'oren.agent', 'offline_access'],
    declinedScopes: [],
  });
});

it('declines the agent scope for other clients and grants the rest (Cursor requests every advertised scope)', () => {
  expect(
    mcpConsentScopes(
      'oren.read oren.trade.prepare oren.trade.execute oren.agent offline_access',
      CLIENT,
    ),
  ).toEqual({
    requested: [
      'oren.read',
      'oren.trade.prepare',
      'oren.trade.execute',
      'oren.agent',
      'offline_access',
    ],
    resourceScopes: ['oren.read', 'oren.trade.prepare', 'oren.trade.execute'],
    oidcScopes: [
      'oren.read',
      'oren.trade.prepare',
      'oren.trade.execute',
      'offline_access',
    ],
    declinedScopes: ['oren.agent'],
  });
});

it('refuses a non-Terminal client that asks only for the agent', () => {
  expect(mcpConsentScopes('oren.agent offline_access', CLIENT)).toBeUndefined();
});
