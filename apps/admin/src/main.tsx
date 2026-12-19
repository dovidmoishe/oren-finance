import { button } from "./control-styles";
import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  RouterProvider,
} from "@tanstack/react-router";
import { AuthProvider, queryClient, ReportProvider } from "./state";
import { Workspace } from "./workspace";
import { AccountsPage, SecurityPage } from "./accounts";
import { UsagePage } from "./usage";
import { movedPages } from "./navigation";
import { OverviewPage } from "./pages/overview";
import { TrafficPage } from "./pages/traffic";
import { GrowthPage } from "./pages/growth";
import { TradingPage } from "./pages/trading";
import { AgentsPage } from "./pages/agents";
import { WaitlistPage } from "./pages/waitlist";
import { AuditPage } from "./pages/audit";
import { DataPage } from "./pages/data";
import { Empty } from "./ui";
import "@fontsource-variable/onest/index.css";
import "@fontsource-variable/geist/index.css";
import "./styles.css";

const root = createRootRoute({
  component: Workspace,
  notFoundComponent: () => (
    <Empty title="Page not found">Choose a section from the sidebar.</Empty>
  ),
});
function page<Path extends string>(path: Path, component: () => React.ReactNode) {
  return createRoute({ getParentRoute: () => root, path, component });
}
const routeTree = root.addChildren([
  page("/", OverviewPage),
  page("/traffic", TrafficPage),
  page("/growth", GrowthPage),
  page("/trading", TradingPage),
  page("/agents", AgentsPage),
  page("/usage", UsagePage),
  page("/waitlist", WaitlistPage),
  page("/team", AccountsPage),
  page("/audit", AuditPage),
  page("/data", DataPage),
  page("/security", SecurityPage),
  // Old addresses, kept working after pages were merged.
  ...Object.entries(movedPages).map(([path, to]) =>
    createRoute({
      getParentRoute: () => root,
      path,
      beforeLoad: () => {
        throw redirect({ href: to, replace: true });
      },
    }),
  ),
]);
const router = createRouter({
  routeTree,
  defaultPreload: "intent",
  scrollRestoration: true,
});
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

class Boundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <main className="mx-auto grid min-h-dvh max-w-md content-center justify-items-start gap-3 px-6 [&>h1]:text-2xl [&>h1]:font-medium [&>h1]:tracking-[-0.03em] [&>p]:text-muted">
        <h1>This workspace needs a refresh</h1>
        <p>Reload to restore your session and try again.</p>
        <button className={button} onClick={() => window.location.reload()}>
          Reload workspace
        </button>
      </main>
    ) : (
      this.props.children
    );
  }
}

const reactRoot = ReactDOM.createRoot(document.getElementById("root")!);
// Route/context edits can invalidate this entry during local development.
// Dispose the previous root before Vite evaluates the replacement module.
if (import.meta.hot) import.meta.hot.dispose(() => reactRoot.unmount());
reactRoot.render(
  <React.StrictMode>
    <Boundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <ReportProvider>
            <RouterProvider router={router} />
          </ReportProvider>
        </AuthProvider>
      </QueryClientProvider>
    </Boundary>
  </React.StrictMode>,
);
