import { useInfiniteQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router";
import { PageHeader } from "../components/page-header.js";
import { Button } from "../components/ui/button.js";
import { Card } from "../components/ui/card.js";
import { SelectField } from "../components/ui/field.js";
import { EmptyState, ErrorState, QueryView } from "../components/ui/states.js";
import { Table, Td, Th } from "../components/ui/table.js";
import { formatDate } from "../lib/format.js";
import { auditPageSchema, type AuditEvent } from "../lib/schemas.js";
import { useSession } from "../lib/session.js";

const ACTIONS: Record<string, string> = {
  "execution.run": "Ran a workflow",
  "workflow.draft_ai": "Drafted steps with AI",
  "workflow.propose": "Proposed a version",
  "workflow.approve": "Approved a version",
  "workflow.reject": "Rejected a version",
  "workflow.disable": "Disabled a workflow",
  "workflow.enable": "Enabled a workflow",
  "connection.create": "Connected a website",
  "connection.approve": "Approved a website",
  "connection.refuse": "Refused a website address",
  "connection.sign_in_save": "Saved sign-in details",
  "connection.sign_in_remove": "Removed sign-in details",
  "connection.disable": "Disabled a website",
  "connection.enable": "Enabled a website",
  "inspection.run": "Inspected a page",
  "key.create": "Created a key",
  "key.revoke": "Revoked a key",
};

function who(event: AuditEvent): string {
  if (event.actorName) return event.actorName;
  if (event.actor.startsWith("key:")) return `Key ${event.actor.slice(4, 12)}`;
  if (event.actor.startsWith("header:")) return "Local setup";
  return event.actor === "cli" ? "Command line" : event.actor;
}

/** Refused addresses were never connected, so the log holds the address itself. */
function what(event: AuditEvent): string | null {
  return event.targetName ?? (event.action === "connection.refuse" ? event.target : null);
}

export function AuditScreen() {
  const { request } = useSession();
  const [params, setParams] = useSearchParams();
  const action = params.get("action") ?? "";
  const query = useInfiniteQuery({
    queryKey: ["audit", action],
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams({ limit: "25" });
      if (action) q.set("action", action);
      if (pageParam) q.set("before", String(pageParam));
      return request(auditPageSchema, `/audit-events?${q}`);
    },
    getNextPageParam: (last) => last.nextBefore,
  });
  return (
    <>
      <PageHeader title="Audit log">Who did what, and when. Entries cannot be edited.</PageHeader>
      <Card>
        <div className="mb-5 sm:max-w-64">
          <SelectField label="Action" value={action} onChange={(e) => setParams(e.target.value ? { action: e.target.value } : {}, { replace: true })}>
            <option value="">All actions</option>
            {Object.entries(ACTIONS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </SelectField>
        </div>
        <QueryView
          query={query}
          isEmpty={(d) => d.pages[0].events.length === 0}
          empty={<EmptyState title={action ? "Nothing matches this filter" : "Nothing recorded yet"} />}
        >
          {({ pages }) => (
            <>
              <Table label="Audit events">
                <thead>
                  <tr>
                    <Th>When</Th>
                    <Th>What</Th>
                    <Th className="hidden sm:table-cell">Who</Th>
                  </tr>
                </thead>
                <tbody>
                  {pages.flatMap((p) => p.events).map((event) => (
                    <tr key={event.id}>
                      <Td className="text-muted sm:whitespace-nowrap">{formatDate(event.createdAt)}</Td>
                      <Td>
                        <span className="font-medium">{ACTIONS[event.action] ?? event.action}</span>
                        {what(event) && <span className="block break-all text-muted">{what(event)}</span>}
                      </Td>
                      <Td className="hidden break-all sm:table-cell">{who(event)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              {query.error && <ErrorState error={query.error} />}
              {query.hasNextPage && (
                <div className="mt-5 text-center">
                  <Button variant="secondary" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
                    Load older entries
                  </Button>
                </div>
              )}
            </>
          )}
        </QueryView>
      </Card>
    </>
  );
}
