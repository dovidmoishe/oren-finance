import type { ReactNode } from "react";
import { hasPermission } from "../model";
import { useAuth } from "../state";
import { PermissionDenied } from "../ui";

/** Renders a page only for an admin with growth reports. */
export function ReportGate({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  if (!session || !hasPermission(session, "reports.read"))
    return <PermissionDenied permission="growth reports" />;
  return <>{children}</>;
}

/** Renders a page only for an admin with the operational dashboard. */
export function DashboardGate({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  if (!session || !hasPermission(session, "dashboard.access"))
    return <PermissionDenied permission="the operational dashboard" />;
  return <>{children}</>;
}

/** Renders a page only for the master admin. */
export function MasterGate({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  if (!session?.isMaster) return <PermissionDenied permission="master-admin access" />;
  return <>{children}</>;
}
