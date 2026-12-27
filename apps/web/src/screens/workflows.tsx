import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { PageHeader } from "../components/page-header.js";
import { StatusBadge } from "../components/ui/badge.js";
import { Button } from "../components/ui/button.js";
import { Card } from "../components/ui/card.js";
import { EmptyState, QueryView } from "../components/ui/states.js";
import { Table, Td, Th } from "../components/ui/table.js";
import { workflowsSchema } from "../lib/schemas.js";
import { useSession } from "../lib/session.js";

export function WorkflowsScreen() {
  const { request, can } = useSession();
  const query = useQuery({ queryKey: ["workflows"], queryFn: () => request(workflowsSchema, "/workflows") });
  const create = can("operator") && (
    <Button asChild>
      <Link to="/setup">New workflow</Link>
    </Button>
  );
  return (
    <>
      <PageHeader title="Workflows" actions={create}>
        Every approved workflow is a tool your agents can call.
      </PageHeader>
      <Card>
        <QueryView
          query={query}
          isEmpty={(d) => d.workflows.length === 0}
          empty={
            <EmptyState title="No workflows yet" action={create}>
              Connect a website and describe one task to create your first tool.
            </EmptyState>
          }
        >
          {({ workflows }) => (
            <Table label="Workflows">
              <thead>
                <tr>
                  <Th>Name</Th>
                  <Th>Status</Th>
                  <Th className="hidden sm:table-cell">Live version</Th>
                  <Th className="hidden sm:table-cell">In review</Th>
                </tr>
              </thead>
              <tbody>
                {workflows.map((w) => (
                  <tr key={w.id}>
                    <Td>
                      <Link className="font-medium break-all text-link underline-offset-2 hover:underline" to={`/workflows/${w.id}`}>
                        {w.stableName}
                      </Link>
                    </Td>
                    <Td>
                      <StatusBadge status={w.status} />
                    </Td>
                    <Td className="hidden sm:table-cell">{w.liveVersion ? `Version ${w.liveVersion}` : "–"}</Td>
                    <Td className="hidden sm:table-cell">{w.pendingVersion ? `Version ${w.pendingVersion}` : "–"}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </QueryView>
      </Card>
    </>
  );
}
