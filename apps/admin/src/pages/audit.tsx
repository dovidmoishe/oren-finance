import { readable, shortId } from "../model";
import { RecordsPanel, useRecords } from "../records";
import { useAuth } from "../state";
import type { AuditRow } from "../types";
import { DateTime, Identifier, PageHeader } from "../ui";
import { MasterGate } from "./gate";

export function AuditPage() {
  const { session } = useAuth();
  const records = useRecords<AuditRow>("audit", !!session?.isMaster);
  return (
    <MasterGate>
      <PageHeader title="Audit log" description="Every sign-in and access change in this workspace." />
      <RecordsPanel
        title="Events"
        description="Newest first"
        records={records}
        rowKey={(row) => row.id}
        empty="Nothing recorded yet"
        columns={[
          { label: "What happened", cell: (row) => <span className="inline-block first-letter:uppercase">{readable(row.action)}</span> },
          { label: "By", cell: (row) => <Identifier value={row.actorId} short={shortId(row.actorId)} /> },
          { label: "Affected", cell: (row) => <Identifier value={row.targetId} short={shortId(row.targetId)} /> },
          { label: "When", cell: (row) => <DateTime value={row.createdAt} /> },
        ]}
      />
    </MasterGate>
  );
}
