import { missingValue, percent, readable, share } from "../model";
import { RecordsPanel, useRecords } from "../records";
import type { WaitlistRow, WaitlistSummary } from "../types";
import {
  DateTime,
  PageHeader,
  Panel,
  RankedList,
  Stat,
  StatStrip,
  StatusDot,
} from "../ui";
import { DashboardGate } from "./gate";

export function WaitlistPage() {
  return (
    <DashboardGate>
      <PageHeader
        title="Waitlist"
        description="People waiting for autonomous trading. Invites go out in the order they joined."
      />
      <Waitlist />
    </DashboardGate>
  );
}

function Waitlist() {
  const records = useRecords<WaitlistRow, { summary?: WaitlistSummary }>("waitlist");
  const summary = records.query.data?.summary;
  const loading = records.query.isPending;
  const count = (value?: number) => value?.toLocaleString("en-US") ?? missingValue;
  return (
    <>
      <StatStrip>
        <Stat label="Signed up" loading={loading} value={count(summary?.total)} detail="Every email that joined" />
        <Stat
          label="Confirmed"
          loading={loading}
          value={count(summary?.confirmed)}
          detail={summary && `${percent(share(summary.confirmed, summary.total))} of sign-ups`}
        />
        <Stat label="Waiting to confirm" loading={loading} value={count(summary?.pending)} detail="Haven’t opened the email yet" />
        <Stat label="Left" loading={loading} value={count(summary?.unsubscribed)} detail="Used the leave link" />
      </StatStrip>
      {summary && summary.sources.length > 0 && (
        <Panel title="Where they joined">
          <RankedList
            unit="sign-ups"
            label="Sign-ups by page"
            rows={summary.sources.map((source) => ({
              key: source.source,
              label: <span className="truncate first-letter:uppercase">{readable(source.source)}</span>,
              value: source.count,
              share: share(source.count, summary.total),
            }))}
          />
        </Panel>
      )}
      <RecordsPanel
        title="Sign-ups"
        description="Newest first"
        records={records}
        rowKey={(row) => row.id}
        empty="No one has joined yet"
        columns={[
          { label: "Email", cell: (row) => <span className="font-medium">{row.email}</span> },
          {
            label: "Status",
            cell: (row) => (
              <StatusDot
                tone={row.status === "confirmed" ? "good" : row.status === "unsubscribed" ? "neutral" : "wait"}
              >
                {row.status === "unsubscribed" ? "Left" : row.status === "pending" ? "Waiting" : "Confirmed"}
              </StatusDot>
            ),
          },
          { label: "Joined from", cell: (row) => <span className="inline-block first-letter:uppercase">{readable(row.source)}</span> },
          { label: "Joined", cell: (row) => <DateTime value={row.createdAt} /> },
        ]}
      />
    </>
  );
}
