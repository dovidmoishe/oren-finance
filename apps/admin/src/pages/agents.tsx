import { segment, segmentGroup } from "../control-styles";
import { useState } from "react";
import { shortId } from "../model";
import { RecordsPanel, useRecords } from "../records";
import type { ConnectionRow, UserRow } from "../types";
import { DateTime, Identifier, PageHeader, StatusDot, Tag } from "../ui";
import { DashboardGate } from "./gate";

type View = "users" | "connections";

export function AgentsPage() {
  const [view, setView] = useState<View>("users");
  return (
    <DashboardGate>
      <PageHeader
        title="Agents"
        description="Accounts that connected an AI agent to Oren, and each connection they made."
        actions={
          <div className={segmentGroup} role="group" aria-label="Show">
            {(
              [
                ["users", "Accounts"],
                ["connections", "Connections"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={view === value}
                className={segment(view === value)}
                onClick={() => setView(value)}
              >
                {label}
              </button>
            ))}
          </div>
        }
      />
      {view === "users" ? <AccountList /> : <ConnectionList />}
    </DashboardGate>
  );
}

function AccountList() {
  const records = useRecords<UserRow>("users");
  return (
    <RecordsPanel
      title="Accounts"
      description="Newest connection first"
      records={records}
      rowKey={(row) => row.userId}
      empty="No account has connected an agent yet"
      columns={[
        { label: "Account", cell: (row) => <Identifier value={row.userId} short={shortId(row.userId)} /> },
        {
          label: "Connections",
          align: "right",
          cell: (row) => (
            <span className="font-money tabular-nums">
              {row.activeConnections}
              <span className="text-muted"> open of {row.connections}</span>
            </span>
          ),
        },
        { label: "First connected", cell: (row) => <DateTime value={row.firstConnectedAt} /> },
        { label: "Last connected", cell: (row) => <DateTime value={row.lastConnectedAt} /> },
      ]}
    />
  );
}

function ConnectionList() {
  const records = useRecords<ConnectionRow>("connections");
  return (
    <RecordsPanel
      title="Connections"
      description="An open connection can still expire"
      records={records}
      rowKey={(row) => row.grantId}
      empty="No agent connections yet"
      columns={[
        {
          label: "Agent",
          cell: (row) => (
            <>
              <span className="font-medium">{row.clientId}</span>
              <span className="block text-[13px] text-muted" title={row.grantId}>
                {shortId(row.grantId)}
              </span>
            </>
          ),
        },
        {
          label: "Account",
          cell: (row) => (
            <>
              <Identifier value={row.userId} short={shortId(row.userId)} />
              <span className="block text-[13px] text-muted" title={row.wallet}>
                Wallet {shortId(row.wallet)}
              </span>
            </>
          ),
        },
        {
          label: "Can",
          cell: (row) => (
            <div className="flex flex-wrap gap-1">
              {row.scopes
                .split(" ")
                .filter(Boolean)
                .map((scope) => (
                  <Tag key={scope}>{scope}</Tag>
                ))}
            </div>
          ),
        },
        {
          label: "Status",
          cell: (row) => (
            <StatusDot tone={row.revokedAt ? "bad" : "good"}>
              {row.revokedAt ? "Revoked" : "Open"}
            </StatusDot>
          ),
        },
        { label: "Connected", cell: (row) => <DateTime value={row.createdAt} /> },
      ]}
    />
  );
}
