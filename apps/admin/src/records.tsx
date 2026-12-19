import { iconButton, tableScroll } from "./control-styles";
import { useState, type ReactNode } from "react";
import { keepPreviousData, useQuery, type UseQueryResult } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { api } from "./api";
import type { Page } from "./types";
import { Empty, ErrorState, Icon, Loading, Pager, Panel } from "./ui";

/** One page of a read-only operational list, newest first, 25 to a page. */
export function useRecords<Row, Extra = object>(
  view: "users" | "connections" | "trades" | "waitlist" | "audit",
  enabled = true,
) {
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["operations", view, page],
    // The dashboard routes return Page<Row> as documented in the admin README.
    queryFn: () => api<Page<Row> & Extra>(`dashboard/${view}?page=${page}`),
    enabled,
    placeholderData: keepPreviousData,
  });
  return { query, page, setPage };
}

export interface Column<Row> {
  label: string;
  cell: (row: Row) => ReactNode;
  align?: "right";
}

export function RecordsPanel<Row>({
  title,
  description,
  records: { query, page, setPage },
  columns,
  rowKey,
  empty,
  action,
  limit,
}: {
  title: string;
  description?: string;
  records: {
    query: UseQueryResult<Page<Row>>;
    page: number;
    setPage: (page: number) => void;
  };
  columns: Column<Row>[];
  rowKey: (row: Row) => string;
  empty: string;
  action?: ReactNode;
  /** Show only the newest rows, without paging, as a preview. */
  limit?: number;
}) {
  const right = (column: Column<Row>) =>
    column.align === "right" ? "text-right" : "";
  return (
    <Panel
      title={title}
      description={description}
      action={
        <div className="flex items-center gap-1">
          {action}
          {/* Lists don't refetch on focus, so new records need a way in. */}
          <button
            className={`${iconButton} -my-1 ${query.isFetching ? "[&_svg]:motion-safe:animate-spin" : ""}`}
            aria-label={`Refresh ${title.toLowerCase()}`}
            title="Refresh"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <Icon icon={RefreshCw} size={16} />
          </button>
        </div>
      }
      dimmed={query.isPlaceholderData}
    >
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <ErrorState
          className="mx-5 mb-5"
          error={query.error}
          retry={() => void query.refetch()}
        />
      ) : query.data.rows.length === 0 ? (
        <Empty title={empty}>Recorded activity will appear here.</Empty>
      ) : (
        <div className={tableScroll}>
          <table>
            <thead>
              <tr>
                {columns.map((column) => (
                  <th key={column.label} className={right(column)}>
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {query.data.rows.slice(0, limit).map((row) => (
                <tr key={rowKey(row)}>
                  {columns.map((column) => (
                    <td key={column.label} className={right(column)}>
                      {column.cell(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {query.data && limit == null && (
        <Pager
          page={page}
          hasNext={query.data.hasNext}
          busy={query.isFetching}
          onPage={setPage}
        />
      )}
    </Panel>
  );
}
