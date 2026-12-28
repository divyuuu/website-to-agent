import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { PageHeader } from "../components/page-header.js";
import { StatusBadge } from "../components/ui/badge.js";
import { Button } from "../components/ui/button.js";
import { Card, CardTitle } from "../components/ui/card.js";
import { ConfirmDialog } from "../components/ui/dialog.js";
import { EmptyState, ErrorState, QueryView } from "../components/ui/states.js";
import { ApproveWebsite, SignInDialog, useRefreshWebsites } from "../components/website-actions.js";
import { formatDate } from "../lib/format.js";
import { connectionsSchema, okSchema, type Connection } from "../lib/schemas.js";
import { useSession } from "../lib/session.js";

const KINDS: Record<Connection["kind"], string> = {
  public: "Public website",
  local: "On this computer",
  internal: "Internal website",
  not_allowed: "No longer allowed by this server's settings",
};

function signInText({ signInSavedAt, signInPath, kind }: Connection): string {
  if (signInSavedAt) return `Saved ${formatDate(signInSavedAt)}, form at ${signInPath}`;
  return kind === "public" ? "None saved" : "None saved. The demo login is used";
}

type Confirm = "disable" | "sign-in/remove";

function WebsiteCard({ website }: { website: Connection }) {
  const { request, can } = useSession();
  const refresh = useRefreshWebsites();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState<Confirm | null>(null);
  const act = useMutation({
    mutationFn: (action: Confirm | "enable") => request(okSchema, `/connections/${website.id}/${action}`, { body: {} }),
    onSuccess: async () => {
      setConfirming(null);
      await refresh();
    },
  });
  const removing = confirming === "sign-in/remove";
  return (
    <Card aria-label={website.baseUrl}>
      <CardTitle action={<StatusBadge status={website.status} />}>
        <span className="break-all">{website.baseUrl}</span>
      </CardTitle>
      <dl className="grid gap-4 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-dim">Type</dt>
          <dd className={website.kind === "not_allowed" ? "text-warn" : undefined}>{KINDS[website.kind]}</dd>
        </div>
        <div>
          <dt className="text-dim">Sign-in details</dt>
          <dd className="break-words">{signInText(website)}</dd>
        </div>
        <div>
          <dt className="text-dim">Workflows</dt>
          <dd>{website.workflowCount}</dd>
        </div>
      </dl>
      {website.status === "pending" && (
        <div className="mt-5">
          <ApproveWebsite website={website} />
        </div>
      )}
      {can("owner") && (
        <div className="mt-5 flex flex-wrap gap-3 border-t border-line pt-5">
          <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
            {website.signInSavedAt ? "Replace sign-in details" : "Add sign-in details"}
          </Button>
          {website.signInSavedAt && (
            <Button variant="secondary" size="sm" onClick={() => setConfirming("sign-in/remove")}>
              Remove sign-in details
            </Button>
          )}
          {website.status === "disabled" ? (
            <Button variant="secondary" size="sm" loading={act.isPending} onClick={() => act.mutate("enable")}>
              Enable website
            </Button>
          ) : (
            <Button variant="danger" size="sm" onClick={() => setConfirming("disable")}>
              Disable website
            </Button>
          )}
        </div>
      )}
      {act.error && !confirming && (
        <div className="mt-4">
          <ErrorState error={act.error} />
        </div>
      )}
      <SignInDialog website={website} open={editing} onOpenChange={setEditing} />
      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => {
          if (open) return;
          setConfirming(null);
          act.reset();
        }}
        title={removing ? "Remove the saved sign-in details?" : `Disable ${website.baseUrl}?`}
        description={removing ? "Workflows that sign in to this website stop working until you save new details." : "Every workflow on this website stops working for agents. You can enable it again at any time."}
        confirmLabel={removing ? "Remove details" : "Disable"}
        loading={act.isPending}
        error={act.error?.message}
        onConfirm={() => confirming && act.mutate(confirming)}
      />
    </Card>
  );
}

export function WebsitesScreen() {
  const { request, can } = useSession();
  const query = useQuery({ queryKey: ["connections"], queryFn: () => request(connectionsSchema, "/connections") });
  const connect = can("operator") && (
    <Button asChild>
      <Link to="/setup">Connect a website</Link>
    </Button>
  );
  return (
    <>
      <PageHeader title="Websites" actions={connect}>
        The only addresses your workflows can open.
      </PageHeader>
      <QueryView
        query={query}
        isEmpty={(d) => d.connections.length === 0}
        empty={
          <Card>
            <EmptyState title="No websites yet" action={connect}>
              Connect the website whose information your agents need.
            </EmptyState>
          </Card>
        }
      >
        {({ connections }) => (
          <div className="grid gap-4">
            {connections.map((website) => (
              <WebsiteCard key={website.id} website={website} />
            ))}
          </div>
        )}
      </QueryView>
    </>
  );
}
