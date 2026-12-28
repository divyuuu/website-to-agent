import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Navigate, Route, Routes } from "react-router";
import { Layout } from "./components/layout.js";
import { PageHeader } from "./components/page-header.js";
import { Button } from "./components/ui/button.js";
import { ApiError } from "./lib/api.js";
import { SessionProvider } from "./lib/session.js";
import { AuditScreen } from "./screens/audit.js";
import { ConnectScreen } from "./screens/connect.js";
import { KeysScreen } from "./screens/keys.js";
import { RunDetailScreen, RunsScreen } from "./screens/runs.js";
import { SetupScreen } from "./screens/setup.js";
import { SignInScreen } from "./screens/sign-in.js";
import { WebsitesScreen } from "./screens/websites.js";
import { ProposeVersionScreen, WorkflowDetailScreen } from "./screens/workflow-detail.js";
import { WorkflowsScreen } from "./screens/workflows.js";

function NotFound() {
  return (
    <PageHeader
      title="Page not found"
      actions={
        <Button asChild>
          <Link to="/workflows">Go to workflows</Link>
        </Button>
      }
    />
  );
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      // Client errors (4xx) will not fix themselves; anything else gets one more try.
      queries: { staleTime: 5000, retry: (count, err) => count < 1 && !(err instanceof ApiError && err.status >= 400 && err.status < 500) },
    },
  });
}

export function App({ client }: { client?: QueryClient }) {
  const [queryClient] = useState(() => client ?? createQueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider signIn={(state) => <SignInScreen {...state} />}>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Navigate to="/workflows" replace />} />
            <Route path="setup" element={<SetupScreen />} />
            <Route path="workflows" element={<WorkflowsScreen />} />
            <Route path="workflows/:id" element={<WorkflowDetailScreen />} />
            <Route path="workflows/:id/propose" element={<ProposeVersionScreen />} />
            <Route path="websites" element={<WebsitesScreen />} />
            <Route path="runs" element={<RunsScreen />} />
            <Route path="runs/:id" element={<RunDetailScreen />} />
            <Route path="connect" element={<ConnectScreen />} />
            <Route path="keys" element={<KeysScreen />} />
            <Route path="audit" element={<AuditScreen />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </SessionProvider>
    </QueryClientProvider>
  );
}
