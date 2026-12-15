export type TradingPermission = {
  enabled: boolean;
  reenrollmentRequired?: boolean;
  canEnroll?: boolean;
  pendingGrant?: { wallet: string };
  wallet?: string;
  executionAvailable?: boolean;
  activatedAt?: string | null;
};

export function tradingStatus(
  permission: TradingPermission | undefined,
  wallet: string | undefined,
) {
  if (!permission) return "unknown";
  const permissionWallet = permission.wallet ?? permission.pendingGrant?.wallet;
  if (permissionWallet && permissionWallet !== wallet) return "unknown";
  if (permission.reenrollmentRequired) return "renew";
  if (permission.enabled) return "on";
  if (permission.pendingGrant) return "pending";
  return permission.canEnroll ? "off" : "unavailable";
}

export function chatConnectionStatus(
  connection: { wallet: string; createdAt: string; tradeConsentExpiresAt?: string },
  permission: TradingPermission | undefined,
  wallet: string | undefined,
) {
  if (!wallet) return "unknown";
  if (connection.wallet !== wallet) return "otherWallet";
  const status = tradingStatus(permission, wallet);
  if (status === "unknown") return status;
  if (status !== "on" || permission?.executionAvailable === false) return "paused";
  const activatedAt = Date.parse(permission?.activatedAt ?? "");
  const connectedAt = Date.parse(connection.createdAt);
  if (!Number.isFinite(activatedAt) || !Number.isFinite(connectedAt)) return "unknown";
  if (connectedAt <= activatedAt) return "reconnect";
  const expiresAt = Date.parse(connection.tradeConsentExpiresAt ?? "");
  if (!Number.isFinite(expiresAt)) return "unknown";
  return expiresAt <= Date.now() ? "reconnect" : "on";
}
