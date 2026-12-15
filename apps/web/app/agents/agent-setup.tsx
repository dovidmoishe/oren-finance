'use client';

import { useEffect, useId, useState } from 'react';
import { Copy as CopyIcon, Check as CheckIcon } from "lucide-react";
import { InterfaceIcon } from "@/components/ui/interface-icon";

import { AGENT_CLIENTS, AgentLogo, isAgentClient, type AgentClient } from './agent-clients';
import { trackSetup } from '@/components/growth/growth-collector';

const PRODUCTION_MCP_URL = 'https://api.oren.finance/mcp';

type Client = AgentClient;

const CLIENTS: { id: Client; label: string; where: string }[] = [
  { id: 'claude', label: 'Claude', where: 'In Claude settings' },
  { id: 'cursor', label: 'Cursor', where: 'In ~/.cursor/mcp.json' },
  { id: 'grok', label: 'Grok Bot', where: 'In Grok Bot desktop' },
  { id: 'codex', label: 'Codex', where: 'In your terminal' },
];

function CodeBlock({ label, code }: { label: string; code: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      trackSetup('copy_instructions', 'setup');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }
  return <div className="mt-[10px] overflow-hidden rounded-[16px] bg-paper-900 text-paper-50 first-of-type:mt-0">
    <div className="flex items-center justify-between border-b border-white/10 px-[14px] py-[8px] text-[12px] text-paper-400">
      <span>{label}</span>
      <button aria-label={copied ? 'Copied' : `Copy ${label.toLowerCase()}`} className="inline-flex min-h-[30px] cursor-pointer items-center gap-[6px] rounded-full bg-white/10 px-[10px] text-[12px] text-paper-50 transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" onClick={() => void copy()} type="button">
        <InterfaceIcon icon={copied ? CheckIcon : CopyIcon} size={15} aria-hidden="true" />
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
    <pre className="m-0 cursor-text select-text overflow-x-auto p-[16px] font-mono text-[13px] leading-[1.7] selection:bg-lilac-300 selection:text-paper-900"><code>{code}</code></pre>
  </div>;
}

export function AgentSetup() {
  const id = useId();
  const [client, setClient] = useState<Client>('claude');
  useEffect(() => {
    // /agents#cursor (from the nav or hero links) opens that app's setup.
    const openFromHash = () => {
      const hash = window.location.hash.slice(1);
      if (!isAgentClient(hash)) return;
      setClient(hash);
      document.getElementById('setup')?.scrollIntoView({ block: 'start' });
    };
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
    return () => window.removeEventListener('hashchange', openFromHash);
  }, []);
  // Setup instructions always connect external clients to the public MCP server.
  const url = PRODUCTION_MCP_URL;

  const cursorConfig = JSON.stringify({ mcpServers: { oren: { url } } }, null, 2);

  return <div className="mx-auto max-w-[760px] overflow-hidden rounded-[24px] bg-white shadow-ring">
    <div aria-label="Choose your agent app" className="flex flex-wrap justify-center gap-[4px] border-b border-valley-line bg-paper-100 p-[6px]" role="tablist">
      {CLIENTS.map(item => <button
        aria-controls={`${id}-${item.id}`}
        aria-selected={client === item.id}
        className="inline-flex max-w-[170px] flex-1 cursor-pointer items-center justify-center gap-[8px] rounded-[10px] px-[14px] py-[9px] text-[14px] font-medium text-valley-muted transition-[background-color,color,box-shadow] hover:text-valley-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus aria-selected:bg-white aria-selected:text-valley-ink aria-selected:shadow-ring motion-reduce:transition-none at-most-640:px-[8px] at-most-640:text-[13px]"
        id={`${id}-${item.id}-tab`}
        key={item.id}
        onClick={() => {
          trackSetup('choose_client', item.id);
          setClient(item.id);
        }}
        role="tab"
        type="button"
      ><AgentLogo src={AGENT_CLIENTS.find(entry => entry.id === item.id)!.logo} />{item.label}</button>)}
    </div>
    <div aria-labelledby={`${id}-${client}-tab`} className="p-[32px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus at-most-640:p-[20px]" id={`${id}-${client}`} role="tabpanel" tabIndex={0}>
      {client === 'claude' && <>
        <ol className="mb-[20px] grid list-decimal gap-[10px] pl-[20px] text-[15px] leading-[1.6] text-paper-700 marker:font-mono marker:text-[12px] marker:text-brand-text at-most-640:text-[13px] [&_strong]:font-medium [&_strong]:text-valley-ink">
          <li>Open <strong>Settings → Connectors</strong> in Claude and choose <strong>Add custom connector</strong>.</li>
          <li>Name it <strong>Oren</strong> and paste the server URL below.</li>
          <li>Select <strong>Connect</strong>, sign in to Oren with your email, and approve access.</li>
        </ol>
        <CodeBlock label="Server URL" code={url} />
      </>}
      {client === 'cursor' && <>
        <ol className="mb-[20px] grid list-decimal gap-[10px] pl-[20px] text-[15px] leading-[1.6] text-paper-700 marker:font-mono marker:text-[12px] marker:text-brand-text at-most-640:text-[13px] [&_strong]:font-medium [&_strong]:text-valley-ink">
          <li>Add Oren to <strong>~/.cursor/mcp.json</strong>, or to <strong>.cursor/mcp.json</strong> in one project.</li>
          <li>Restart Cursor, then open <strong>Settings → MCP</strong>.</li>
          <li>Select <strong>Connect</strong> next to Oren, sign in with your email, and approve access.</li>
        </ol>
        <CodeBlock label="mcp.json" code={cursorConfig} />
      </>}
      {client === 'grok' && <>
        <ol className="mb-[20px] grid list-decimal gap-[10px] pl-[20px] text-[15px] leading-[1.6] text-paper-700 marker:font-mono marker:text-[12px] marker:text-brand-text at-most-640:text-[13px] [&_strong]:font-medium [&_strong]:text-valley-ink">
          <li>In <strong>Connect apps</strong>, select <strong>Add a custom connector</strong>.</li>
          <li>Name it <strong>Oren</strong>, choose <strong>Remote HTTPS</strong>, and paste the server URL and OAuth Client ID below. Leave the secret and headers empty.</li>
          <li>Select <strong>Add plugin</strong>, then sign in to Oren and review access.</li>
        </ol>
        <CodeBlock label="Server URL" code={url} />
        <CodeBlock label="OAuth Client ID" code="https://cursor.com/oauth/mcp-client.json" />
      </>}
      {client === 'codex' && <>
        <ol className="mb-[20px] grid list-decimal gap-[10px] pl-[20px] text-[15px] leading-[1.6] text-paper-700 marker:font-mono marker:text-[12px] marker:text-brand-text at-most-640:text-[13px] [&_strong]:font-medium [&_strong]:text-valley-ink">
          <li>Add the Oren server, then sign in. Codex opens Oren in your browser.</li>
          <li>Approve access, then run <strong>/mcp</strong> in Codex to check it&apos;s connected.</li>
        </ol>
        <CodeBlock label="In your terminal" code={`codex mcp add oren --url ${url}\ncodex mcp login oren`} />
      </>}
      <p className="mt-[16px] text-[13px] text-valley-muted">{CLIENTS.find(item => item.id === client)?.where}. No API key to paste: your app signs in to Oren for you.</p>
    </div>
  </div>;
}
