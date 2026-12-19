// Explicit loopback-only browser fixture. Never imported by the application or Docker build.
import http from "node:http";
if (!process.argv.includes("--local-fixture"))
  throw new Error("Pass --local-fixture to run the disposable sample API");
const credential = "local-preview-only";
let loggedIn = false;
let mustChangePassword = false;
const accounts = [
  {
    id: "00000000-0000-4000-8000-000000000001",
    email: "admin@example.test",
    isMaster: true,
    status: "active",
    mustChangePassword: false,
    permissions: ["reports.read", "dashboard.access"],
  },
  {
    id: "00000000-0000-4000-8000-000000000002",
    email: "research@example.test",
    isMaster: false,
    status: "active",
    mustChangePassword: false,
    permissions: ["reports.read"],
  },
];
const stamp = "2026-11-07T17:30:00Z";
const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, "http://127.0.0.1:3072");
  response.setHeader("Cache-Control", "no-store");
  const send = (data, status = 200) => {
    response.writeHead(status, { "Content-Type": "application/json" });
    response.end(JSON.stringify(data));
  };
  let raw = "";
  for await (const part of request) raw += part;
  const body = raw ? JSON.parse(raw) : {};
  const path = url.pathname.replace("/api/admin/", "");
  if (path === "auth/session" && request.method === "POST") {
    if (body.email !== "admin@example.test" || body.password !== credential)
      return send(
        { message: "Use the documented local fixture credentials." },
        401,
      );
    loggedIn = true;
    response.setHeader(
      "Set-Cookie",
      "oren_admin_fixture=1; HttpOnly; SameSite=Lax; Path=/api/admin",
    );
    return send({ csrfToken: "fixture-csrf", mustChangePassword });
  }
  if (!loggedIn || !request.headers.cookie?.includes("oren_admin_fixture=1"))
    return send({ message: "Sign in to the local fixture" }, 401);
  if (path === "auth/session" && request.method === "GET")
    return send({
      ...accounts[0],
      mustChangePassword,
      csrfToken: "fixture-csrf",
      preview: true,
    });
  if (path === "auth/session/logout") {
    loggedIn = false;
    response.setHeader(
      "Set-Cookie",
      "oren_admin_fixture=; Max-Age=0; Path=/api/admin",
    );
    response.writeHead(204);
    return response.end();
  }
  if (path === "auth/accounts" && request.method === "GET")
    return send(accounts);
  if (path === "auth/accounts" && request.method === "POST") {
    if (!body.permissions?.length)
      return send({ message: "Choose at least one permission." }, 400);
    accounts.push({
      id: crypto.randomUUID(),
      email: body.email,
      isMaster: false,
      status: "invited",
      mustChangePassword: true,
      permissions: body.permissions,
    });
    return send({
      email: body.email,
      temporaryPassword: "sample-temporary-password",
      expiresAt: "2026-11-08T17:30:00Z",
    });
  }
  if (/auth\/accounts\/.+\/revoke/.test(path)) {
    const account = accounts.find((item) => item.id === path.split("/")[2]);
    if (account) account.status = "revoked";
    response.writeHead(204);
    return response.end();
  }
  if (/auth\/accounts\/.+\/temporary-password/.test(path))
    return send({
      temporaryPassword: "sample-replacement-password",
      expiresAt: "2026-11-08T17:30:00Z",
    });
  const from = url.searchParams.get("from") || "2026-10-24",
    to = url.searchParams.get("to") || "2026-11-06";
  const days = [];
  for (
    let date = new Date(from);
    date <= new Date(to) && days.length < 366;
    date.setUTCDate(date.getUTCDate() + 1)
  ) {
    const index = days.length;
    days.push({
      day: date.toISOString().slice(0, 10),
      status: "exact",
      value: Math.round(180 + index * 13 + Math.sin(index * 0.72) * 70),
      source: "beacon",
    });
  }
  const count = (value) => ({ status: "exact", value });
  const traffic = {
    timezone: url.searchParams.get("timezone") || "Africa/Lagos",
    daily: days,
    pageviews: count(days.reduce((sum, day) => sum + day.value, 0)),
    dailyUniques: {
      days: days.map((day) => ({
        day: day.day,
        value: Math.floor(day.value * 0.54),
      })),
    },
    distinctDurableVisitorsFirstSeenInRange: count(1024),
  };
  if (path === "dashboard/activity")
    return send(
      from < "2026-12-06"
        ? { volumeUsd: 8410.25, trades: 66, chats: 52, messages: 131 }
        : { volumeUsd: 10842.5, trades: 81, chats: 47, messages: 119 },
    );
  if (path === "reports/traffic") return send(traffic);
  if (path === "reports/breakdowns") {
    const rows = (entries) =>
      entries.map(([key, visits]) => ({ key, visits, pageviews: Math.round(visits * 2.4) }));
    const referrers = rows([
      ["t.co", 412], ["google.com", 238], ["com.google.android.gm", 61], ["news.ycombinator.com", 44],
      ["reddit.com", 37], ["docs.oren.finance", 29], ["github.com", 18], ["linkedin.com", 11],
      ["duckduckgo.com", 7], ["bing.com", 6], ["youtube.com", 4], ["t.me", 3],
    ]);
    const countries = rows([
      ["NG", 611], ["US", 284], ["GB", 121], ["IN", 74], ["DE", 52], ["CA", 41],
      ["GH", 33], ["FR", 21], ["KE", 17], ["ZA", 12], ["BR", 9], ["AE", 6],
    ]);
    const total = (list) => list.reduce((sum, item) => sum + item.visits, 0);
    return send({
      timezone: traffic.timezone,
      unit: "visits",
      note: "A visit is a session. One that crosses midnight counts on each day.",
      referrers: { total: total(referrers), rows: referrers, otherVisits: 0, missing: 532 },
      countries: { total: total(countries), rows: countries, otherVisits: 0, missing: 88 },
      geolocation: { provider: "DB-IP", attributionUrl: "https://db-ip.com", database: "2026-11" },
    });
  }
  if (path === "reports/pages") {
    const channel = url.searchParams.get("channel") || "all";
    const group = url.searchParams.get("group") || "path";
    const match = url.searchParams.get("match") || null;
    const scale = channel === "all" ? 1 : channel === "search" ? 0.3 : 0.15;
    const routeOf = (key) => (key.startsWith("/app/stocks/") ? "/app/stocks/*" : key);
    const list = (entries) => {
      const totals = new Map();
      for (const [key, pageviews] of entries) {
        if (match && !(match.endsWith("/*") ? key.startsWith(match.slice(0, -1)) : key === match)) continue;
        const name = group === "route" ? routeOf(key) : key;
        const entry = totals.get(name) ?? { key: name, pageviews: 0, visits: 0, visitors: 0 };
        const views = Math.round(pageviews * scale);
        entry.pageviews += views;
        entry.visits += Math.round(views * 0.7);
        entry.visitors += Math.round(views * 0.65);
        totals.set(name, entry);
      }
      const rows = [...totals.values()].filter((row) => row.pageviews > 0).sort((a, b) => b.pageviews - a.pageviews);
      const sum = (field) => rows.reduce((total, row) => total + row[field], 0);
      return { rows, total: { pageviews: sum("pageviews"), visits: sum("visits"), visitors: sum("visitors") }, otherPages: 0 };
    };
    const pages = [
      ["/", 1840], ["/agents", 920], ["/app/stocks/aapl", 610], ["/app/stocks/tsla", 488],
      ["/app/stocks/nvda", 402], ["/app/markets", 377], ["/changelog/wrapped", 140],
      ["/app/stocks/googl", 133], ["/app/stocks/msft", 97], ["/app/leaderboard/*", 61],
      ["/app/stocks/amzn", 58], ["/wrapped/*", 44],
    ];
    return send({
      timezone: traffic.timezone, channel, group, match,
      channelOptions: ["search", "social", "ai", "other", "direct"],
      routes: ["/app/stocks/*", "/app/trades/review/*", "/app/leaderboard/*", "/leaderboard/*", "/wrapped/*", "/changelog/page/*", "/changelog/*"],
      pages: list(pages),
      landings: list(pages.map(([key, views]) => [key, Math.round(views * 0.4)])),
      channels: [
        { channel: "search", visits: 257 }, { channel: "social", visits: 535 },
        { channel: "ai", visits: 12 }, { channel: "other", visits: 92 }, { channel: "direct", visits: 532 },
      ],
      splitFrom: "2026-11-25",
    });
  }
  if (path === "reports/daily") {
    response.writeHead(200, { "Content-Type": "text/csv" });
    return response.end(
      "day,status,pageviews\n" +
        days.map((day) => `${day.day},${day.status},${day.value}`).join("\n"),
    );
  }
  const slice = {
    key: `${from}:${to}`,
    setupEvents: 148,
    setupSessions: 126,
    connections: 58,
    connectedAccounts: 47,
    activeConnections: 52,
    revokedGrants: 6,
    oauthRefused: 9,
    oauthFailed: 3,
    oauthExpired: 2,
    researchCalls: 91,
    researchAccounts: 32,
    repeatResearchAccounts: 14,
    mcpResearchActivation: { calls: 5, accounts: 3 },
    mcpStockContext: { calls: 213, accounts: 38 },
  };
  if (path === "reports/funnel" || path === "reports/retention")
    return send({
      slices: [slice],
      trades: {
        preparations: { browser: 23, delegated: 17, unlinkedBrowser: 0 },
        confirmed: { browser: 15, delegated: 12, unlinkedBrowser: 0 },
        uniqueActivatedAccounts: 14,
      },
      researchRetention7d: { ...count(12), retained: 12, denominator: 28 },
      researchRetention30d: {
        status: "unavailable",
        value: null,
        denominator: 0,
        reason: "window_not_elapsed_or_empty_cohort",
      },
    });
  if (path === "reports/compare")
    return send({
      denominator:
        url.searchParams.get("dimension") === "campaign"
          ? "pageviews"
          : "unavailable",
      minimumSample: 30,
      inference: "Rates are descriptive. No significance is claimed.",
      rows: ["mcp-launch", "community", "research-weekly", "(none)"].map(
        (key, index) => ({
          key,
          sampleSize: 560 - index * 120,
          connections: 21 - index * 5,
          researchAccounts: 14 - index * 3,
          connectionRate: 0.0375 - index * 0.004,
          researchRate: 0.025,
          significance: {
            status: "unavailable",
            reason: "significance_not_computed",
          },
        }),
      ),
    });
  if (path === "reports/coverage")
    return send({
      rawRetentionDays: 30,
      identityRetentionDays: null,
      idempotencyRetentionDays: 90,
      attribution: { model: "first", windowDays: 7 },
      collectors: [{ source: "beacon", startedAt: "2026-10-29T00:25:00Z" }],
      definitions: {
        pageview:
          "One accepted document navigation after bot, prefetch, asset and internal filters.",
        dailyUniques:
          "Distinct durable visitor IDs that day. Never summed into lifetime uniques.",
        connection:
          "A server-confirmed OAuth grant. A click is not a connection.",
        research:
          "Successful in-app getStockResearch only. MCP stock context is counted separately.",
      },
    });
  if (path === "dashboard/usage") {
    const index = Number(url.searchParams.get("page") || "1");
    const usage = (input, output, costUsd, runs) => ({
      runs,
      inputTokens: input,
      outputTokens: output,
      cachedInputTokens: Math.floor(input * 0.3),
      reasoningTokens: Math.floor(output * 0.2),
      costUsd,
    });
    return send({
      totals: { ...usage(4_812_400, 391_200, null, 412), accounts: 37, unattributedRuns: 3 },
      models: [
        { model: "cencori/gpt-5.5", ...usage(2_904_100, 210_400, 17.68, 120) },
        { model: "cencori/claude-opus-5-5", ...usage(1_120_900, 98_300, 8.06, 41) },
        { model: "cencori/gemini-4-hydrogen", ...usage(402_300, 51_900, null, 38) },
        { model: "openai/gpt-5.4-mini", ...usage(385_100, 30_600, 0.08, 213) },
      ],
      rows: Array.from({ length: index === 1 ? 8 : 3 }, (_, i) => ({
        userId: i === 2 ? null : `did:privy:sample-account-${index}-${i}`,
        wallet: i % 3 === 1 ? null : "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
        chatRuns: 30 - i * 3,
        lastRunAt: stamp,
        ...usage(900_000 - i * 90_000, 70_000 - i * 7_000, i === 3 ? null : 6 - i * 0.7, 34 - i * 3),
      })),
      page: index,
      hasNext: index === 1,
      note: "Disposable local fixture data. No production users or model calls are affected.",
    });
  }
  if (path === "reports/x-cards")
    return send({
      days: Number(url.searchParams.get("days") || "30"),
      cards: 312, fromPosts: 241, fromInterests: 71, referred: 58, sharedCards: 133,
      postClicks: 96, shareClicks: 41, downloads: 27, linkCopies: 18,
      byDay: [],
      topReferrers: [
        { id: "a", username: "sample_trader", cards: 14 },
        { id: "b", username: "sample_builder", cards: 9 },
        { id: "c", username: "sample_reader", cards: 4 },
      ],
      optOuts: { total: 3, inPeriod: 1 },
      baskets: { created: 22, fromOwnCard: 15, fromOthersCards: 7, requestedUsd: 550 },
      xCredits: { spentUsd: 41.2, loadedUsd: 100 },
    });
  if (path === "dashboard/waitlist") {
    const index = Number(url.searchParams.get("page") || "1");
    return send({
      rows: Array.from({ length: index === 1 ? 8 : 3 }, (_, i) => ({
        id: `sample-signup-${index}-${i}`,
        email: `person${index}${i}@example.test`,
        status: ["confirmed", "pending", "confirmed", "unsubscribed"][i % 4],
        source: ["agents_page", "landing", "x_card"][i % 3],
        createdAt: stamp,
        confirmedAt: i % 4 === 1 ? null : stamp,
        unsubscribedAt: null,
      })),
      page: index,
      hasNext: index === 1,
      note: "Disposable local fixture data.",
      summary: {
        total: 418, pending: 96, confirmed: 309, unsubscribed: 13,
        sources: [
          { source: "agents_page", count: 221 },
          { source: "landing", count: 142 },
          { source: "x_card", count: 55 },
        ],
      },
    });
  }
  if (path.startsWith("dashboard/")) {
    const view = path.split("/")[1];
    const index = Number(url.searchParams.get("page") || "1");
    const rows = Array.from({ length: index === 1 ? 8 : 3 }, (_, i) => {
      const userId = `did:privy:sample-account-${index}-${i}`;
      if (view === "users")
        return {
          userId,
          connections: 1 + (i % 3),
          activeConnections: 1,
          firstConnectedAt: "2026-10-29T10:00:00Z",
          lastConnectedAt: stamp,
        };
      if (view === "connections")
        return {
          grantId: `sample-grant-${i}`,
          clientId: [
            "claude-sample-client",
            "codex-sample-client",
            "cursor-sample-client",
          ][i % 3],
          userId,
          wallet: "sample-wallet-identifier",
          scopes: "oren.read oren.trade.prepare",
          createdAt: stamp,
          revokedAt: i === 4 ? stamp : null,
        };
      if (view === "trades")
        return {
          id: `sample-intent-${i}`,
          userId,
          ticker: ["NVDA", "AAPL", "TSLA", "SPCX"][i % 4],
          side: i % 2 ? "sell" : "buy",
          mode: i % 3 ? "browser" : "delegated",
          amountUsd: "20.00",
          amountShares: "0.05",
          status: ["confirmed", "confirmed", "prepared", "failed"][i % 4],
          createdAt: stamp,
          expiresAt: "2026-11-07T17:31:00Z",
        };
      return {
        id: `sample-audit-${i}`,
        actorId: accounts[0].id,
        targetId: accounts[1].id,
        action: ["login_succeeded", "invited", "password_changed", "revoked"][
          i % 4
        ],
        createdAt: stamp,
      };
    });
    return send({
      rows,
      page: index,
      hasNext: index === 1,
      note: "Disposable local fixture data. No production users, permissions or trades are affected.",
    });
  }
  send({ message: "Fixture endpoint not implemented" }, 404);
});
server.listen(3072, "127.0.0.1", () =>
  console.log(
    "Local sample API http://127.0.0.1:3072 · admin@example.test / local-preview-only",
  ),
);
