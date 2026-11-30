import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

import * as tradingStatus from '../services/mcp-trading-status.ts';

const require = createRequire(import.meta.url);
function fixture(walletKind, scope = 'oren.read oren.trade.prepare', delegation, allowExecute = false) {
  const auth = { ready: true, configured: true, authenticated: true, address: 'wallet', walletKind };
  let calls = 0;
  let states;
  const reset = () => { states = [{ scope, callbackUrl: 'https://example.com/callback', callbackDestination: 'example.com' }, undefined, false, allowExecute, false, delegation, undefined]; };
  reset();
  const exports = {};
  const mocks = {
    react: { ...React, useEffect() {}, useState: () => [states.shift(), () => {}] },
    '@/components/auth/auth-context': { useOrenAuth: () => auth },
    '@/services/mcp-trading-status': tradingStatus,
    '@/services/mcp-api-origin': { mcpApiOrigin: () => 'https://api.example.com' },
    '@/services/mcp-connector': { mcpConnector: () => undefined, mcpConnectorForKind: () => undefined },
    '@/services/mcp-enrollment-flow': { mcpEnrollmentLinks: () => ({ settings: '/app/settings?mcp=resume' }) },
    '@/components/growth/growth-collector': { consentAttributionHeader: () => ({}) },
    '@/components/brand/oren-logo': { OrenLogo: () => null },
    '@/components/ui': { formatDateTime() {}, formatNumber: String },
    'next/link': { default: ({ children, ...props }) => React.createElement('a', props, children) },
    'next/image': { default: () => null },
  };
  const code = ts.transpileModule(readFileSync(new URL('../app/connect/mcp/mcp-connect.tsx', import.meta.url), 'utf8') + '\nexport { McpConnection };', { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  vm.runInNewContext(code, { exports, require: id => id in mocks ? mocks[id] : require(id), fetch: () => { calls++; throw new Error('Unexpected network call'); } });
  return { render() { reset(); return renderToStaticMarkup(React.createElement(exports.McpConnection, { uid: 'interaction' })); }, tree() { reset(); return exports.McpConnection({ uid: 'interaction' }); }, get calls() { return calls; } };
}
function connectionButton(node) {
  if (!React.isValidElement(node)) return;
  if (node.type === 'button' && React.Children.toArray(node.props.children).includes('Allow connection')) return node;
  for (const child of React.Children.toArray(node.props.children)) { const found = connectionButton(child); if (found) return found; }
}

test('external-wallet consent explains embedded-wallet eligibility and blocks submission before fetching', () => {
  const f = fixture('external');
  const html = f.render();
  assert.ok(html.includes('Agent connections currently require an Oren embedded wallet'));
  assert.ok(html.includes('/app/settings?mcp=resume'));
  const button = connectionButton(f.tree());
  assert.equal(button.props.disabled, true);
  button.props.onClick();
  assert.equal(f.calls, 0);
});

test('embedded wallets retain read/prepare consent and external wallets do not wait for trading limits', () => {
  assert.equal(connectionButton(fixture('embedded').tree()).props.disabled, false);
  const html = fixture('external', 'oren.read oren.trade.execute').render();
  assert.equal(html.includes('Checking your trading limits'), false);
});

const executeScope = 'oren.read oren.trade.prepare oren.trade.execute';

test('legacy chat trading permission links to renewal and cannot authorize execution', () => {
  const f = fixture('embedded', executeScope, { enabled: false, reenrollmentRequired: true, wallet: 'wallet' }, true);
  const html = f.render();
  assert.match(html, /Chat trading needs renewal/);
  assert.match(html, /href="\/app\/settings\?mcp=resume#chat-trading"/);
  assert.doesNotMatch(html, /Chat trading is off/);
  const button = connectionButton(f.tree());
  assert.equal(button.props.disabled, true);
  button.props.onClick();
  assert.equal(f.calls, 0);
});

test('chat consent distinguishes setup states and requires explicit consent for an active grant', () => {
  for (const [grant, expected] of [
    [{ enabled: false, pendingGrant: { wallet: 'wallet' } }, /awaits wallet approval/],
    [{ enabled: false, canEnroll: true }, /Chat trading is off/],
    [{ enabled: false, canEnroll: false }, /Chat trading is unavailable/],
    [{ enabled: true, executionAvailable: false, delegationId: 'active' }, /Chat trading is unavailable/],
  ]) {
    const f = fixture('embedded', executeScope, grant, true);
    assert.match(f.render(), expected);
    assert.equal(connectionButton(f.tree()).props.disabled, true);
  }
  const active = { enabled: true, delegationId: 'active', wallet: 'wallet' };
  assert.match(fixture('embedded', executeScope, active).render(), /Your trading limits/);
  assert.equal(connectionButton(fixture('embedded', executeScope, active).tree()).props.disabled, true);
  assert.equal(connectionButton(fixture('embedded', executeScope, active, true).tree()).props.disabled, false);
  assert.equal(connectionButton(fixture('embedded', executeScope, { ...active, wallet: 'another-wallet' }, true).tree()).props.disabled, true);
});
