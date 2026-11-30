import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { mcpConnectorForKind } from '../services/mcp-connector.ts';

import * as tradingStatus from '../services/mcp-trading-status.ts';

const require = createRequire(import.meta.url);
const auth = { ready: true, authenticated: true, configured: true, address: 'wallet', email: 'test@example.com' };
function load(path, states, mocks = {}) {
  let index = 0;
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, process: { env: {} }, require(id) {
    if (id in mocks) return mocks[id];
    if (id === '@/services/mcp-trading-status') return tradingStatus;
    if (id === 'react') return { ...React, useEffect() {}, useCallback: fn => fn, useState: initial => [index < states.length ? states[index++] : initial, () => {}] };
    if (id === '@/components/auth/auth-context') return { useOrenAuth: () => auth };
    if (id === '@/services/mcp-api-origin') return { mcpApiOrigin: () => 'https://api.example.com' };
    if (id === '@/components/brand/agent-client') return { agentClient: mcpConnectorForKind, AgentClientLogo: ({ kind }) => React.createElement('img', { src: mcpConnectorForKind(kind)?.logo ?? '/generic.svg', alt: '' }) };
    if (id === '@/components/ui') return { Button: ({ children, size, variant, ...props }) => React.createElement('button', props, children), formatDate: (value) => String(value ?? "") };
    if (id === 'next/link') return { default: ({ children, ...props }) => React.createElement('a', props, children) };
    if (id.endsWith('.module.css')) return { default: {} };
    if (id === '@/components/ui/interface-icon') return { InterfaceIcon: () => null };
    if (id === 'lucide-react') return new Proxy({}, { get: () => () => null });
    if (id === '@/services/mcp-grant-authorization') return {};
    if (id === './trade-grant-editor') return { TradeGrantEditor: () => React.createElement('form', { 'data-editor': true }) };
    if (id === './connection-next-step') return { ConnectionNextStep: () => null };
    return require(id);
  } });
  return exports;
}

test('six connections retain client names, logos, distinct grant details and one limits panel above the list', () => {
  const connections = ['claude', 'cursor', 'codex', 'claude', 'cursor', null].map((clientKind, index) => ({
    clientKind, grantId: `grant-${index}`, clientId: `client-${index}`, wallet: 'wallet',
    scopes: 'oren.read oren.trade.execute', createdAt: '2026-11-07T12:00:00Z', nativeClient: clientKind === 'codex',
  }));
  const { AgentConnections } = load('../components/settings/agent-connections.tsx', [{ connections, loading: false }], {
    '@/app/settings/mcp/trade-grant': { TradeGrant: ({ connectionUid }) => React.createElement('section', { id: 'chat-trading', 'data-uid': connectionUid }) },
  });
  const html = renderToStaticMarkup(React.createElement(AgentConnections, { connectionUid: 'pending_42' }));
  assert.equal((html.match(/id="chat-trading"/g) ?? []).length, 1);
  assert.ok(html.indexOf('id="chat-trading"') < html.indexOf('id="connected-apps-heading"'));
  assert.match(html, /data-uid="pending_42"/);
  for (const kind of ['claude', 'cursor', 'codex']) assert.match(html, new RegExp(`/integrations/${kind}.svg`));
  for (let index = 0; index < 6; index++) assert.match(html, new RegExp(`grant-${index}`));
  assert.match(html, /Agent connection 6/);
  assert.match(html, /Oren cannot verify the receiving app/);
});

function renderGrant(grant, acknowledged = false, connectionUid) {
  const { TradeGrant } = load('../app/settings/mcp/trade-grant.tsx', [grant, acknowledged]);
  return renderToStaticMarkup(React.createElement(TradeGrant, { connectionUid }));
}

test('legacy permission shows an actionable renewal without empty limits or contradictory enrollment copy', () => {
  const html = renderGrant({ enabled: false, reenrollmentRequired: true, delegationId: 'old-grant', wallet: 'wallet' }, true);
  assert.match(html, /Renewal required/);
  assert.match(html, /<summary[^>]+>Renew chat trading<\/summary>/);
  assert.doesNotMatch(html, /<details[^>]+open=/);
  assert.match(html, /Renew and set limits/);
  assert.doesNotMatch(html, /Up to \$|Maximum slippage|Expires:|not available for this account|disabled=""/);
  assert.match(html, /id="chat-trading"/);
});

test('renewal still requires acknowledgement and the matching wallet', () => {
  const grant = { enabled: false, reenrollmentRequired: true, delegationId: 'old-grant', wallet: 'wallet' };
  assert.match(renderGrant(grant), /disabled=""/);
  assert.doesNotMatch(renderGrant({ ...grant, wallet: 'other-wallet' }, true), /Renew and set limits/);
});

test('eligible new permissions show the editor and unavailable accounts retain their explanation', () => {
  assert.match(renderGrant({ enabled: false, canEnroll: true }), /Turn on chat trading/);
  assert.doesNotMatch(renderGrant({ enabled: false, canEnroll: true }), /data-editor/);
  assert.match(renderGrant({ enabled: false, canEnroll: true }, false, 'pending_42'), /data-editor="true"/);
  assert.match(renderGrant({ enabled: false, canEnroll: false }), /not available for this account/);
});

test('chat-enabled app rows reflect the current wallet permission and when each app connected', () => {
  const now = Date.now();
  const day = 86_400_000;
  const date = daysAgo => new Date(now - daysAgo * day).toISOString();
  const connections = [
    { grantId: 'old', wallet: 'wallet', createdAt: date(10), tradeConsentExpiresAt: date(3) },
    { grantId: 'expired', wallet: 'wallet', createdAt: date(7), tradeConsentExpiresAt: date(0) },
    { grantId: 'current', wallet: 'wallet', createdAt: date(1), tradeConsentExpiresAt: date(-6) },
    { grantId: 'other', wallet: 'another-wallet', createdAt: date(1), tradeConsentExpiresAt: date(-6) },
  ].map(connection => ({ ...connection, scopes: 'oren.trade.execute', clientKind: 'claude' }));
  function render(permission) {
    const { AgentConnections } = load('../components/settings/agent-connections.tsx', [
      { connections, loading: false }, undefined, undefined, undefined, permission,
    ], { '@/app/settings/mcp/trade-grant': { TradeGrant: () => null } });
    return renderToStaticMarkup(React.createElement(AgentConnections));
  }
  const renewed = render({ enabled: true, wallet: 'wallet', activatedAt: date(8) });
  assert.equal((renewed.match(/Reconnect to trade/g) ?? []).length, 2);
  assert.match(renewed, /Chat trading on/);
  assert.match(renewed, /Linked to another wallet/);
  const needsRenewal = render({ enabled: false, reenrollmentRequired: true, wallet: 'wallet' });
  assert.equal((needsRenewal.match(/Chat trading paused/g) ?? []).length, 3);
  assert.doesNotMatch(needsRenewal, /Chat trading on/);
});
