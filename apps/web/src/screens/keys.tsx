import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CopyButton } from "../components/copy-button.js";
import { PageHeader } from "../components/page-header.js";
import { StatusBadge } from "../components/ui/badge.js";
import { Button } from "../components/ui/button.js";
import { Card, CardTitle } from "../components/ui/card.js";
import { ConfirmDialog, Dialog } from "../components/ui/dialog.js";
import { SelectField, TextField } from "../components/ui/field.js";
import { EmptyState, ErrorState, QueryView } from "../components/ui/states.js";
import { Table, Td, Th } from "../components/ui/table.js";
import { formatDate, humanize } from "../lib/format.js";
import { createdKeySchema, keysSchema, okSchema, type KeyRow, type Role } from "../lib/schemas.js";
import { useSession } from "../lib/session.js";

const ROLE_HINTS: Record<Role, string> = {
  operator: "For AI agents: runs workflows and proposes changes.",
  viewer: "Read only: sees workflows, runs and the audit log.",
  owner: "Full control: approves workflows and manages keys.",
};

export function KeysScreen() {
  const { request, can, me } = useSession();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role>("operator");
  const [revoking, setRevoking] = useState<KeyRow | null>(null);
  const allowed = can("owner");
  const query = useQuery({ queryKey: ["keys"], queryFn: () => request(keysSchema, "/mcp-keys"), enabled: allowed });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["keys"] });
  const create = useMutation({
    mutationFn: () => request(createdKeySchema, "/mcp-keys", { body: { name: name.trim(), role } }),
    onSuccess: () => {
      setName("");
      void refresh();
    },
  });
  const revoke = useMutation({
    mutationFn: (id: string) => request(okSchema, `/mcp-keys/${id}/revoke`, { body: {} }),
    onSuccess: () => {
      setRevoking(null);
      void refresh();
    },
  });

  if (!allowed) {
    return (
      <>
        <PageHeader title="API keys" />
        <Card>
          <EmptyState title="Only owners can manage keys">Ask an owner if you need a new key.</EmptyState>
        </Card>
      </>
    );
  }
  return (
    <>
      <PageHeader title="API keys">Give each agent and each person their own key, so you can revoke one without affecting the others.</PageHeader>
      <div className="grid gap-6">
        <Card>
          <CardTitle>Create a key</CardTitle>
          <form
            className="grid items-start gap-4 sm:grid-cols-[1fr_1fr_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate();
            }}
          >
            <TextField label="Name" placeholder="support-agent" required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            <SelectField label="Role" hint={ROLE_HINTS[role]} value={role} onChange={(e) => setRole(e.target.value as Role)}>
              <option value="operator">Operator</option>
              <option value="viewer">Viewer</option>
              <option value="owner">Owner</option>
            </SelectField>
            <Button type="submit" className="sm:mt-[29px]" loading={create.isPending}>
              Create key
            </Button>
          </form>
          {create.error && (
            <div className="mt-4">
              <ErrorState error={create.error} />
            </div>
          )}
        </Card>
        <Card>
          <CardTitle>All keys</CardTitle>
          <QueryView query={query} isEmpty={(d) => d.keys.length === 0} empty={<EmptyState title="No keys yet">Create the first one above.</EmptyState>}>
            {({ keys }) => (
              <Table label="API keys">
                <thead>
                  <tr>
                    <Th>Name</Th>
                    <Th>Role</Th>
                    <Th className="hidden sm:table-cell">Created</Th>
                    <Th>
                      <span className="sr-only">Actions</span>
                    </Th>
                  </tr>
                </thead>
                <tbody>
                  {keys.map((k) => (
                    <tr key={k.id}>
                      <Td className="break-all">
                        {k.name}
                        {k.id === me.keyId && <span className="text-dim"> (you)</span>}
                      </Td>
                      <Td>{humanize(k.role)}</Td>
                      <Td className="hidden sm:table-cell">{formatDate(k.createdAt)}</Td>
                      <Td className="text-right">
                        {k.revoked ? (
                          <StatusBadge status="revoked" />
                        ) : (
                          <Button variant="danger" size="sm" aria-label={`Revoke ${k.name}`} disabled={k.id === me.keyId} onClick={() => setRevoking(k)}>
                            Revoke
                          </Button>
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </QueryView>
        </Card>
      </div>
      <Dialog
        open={!!create.data}
        onOpenChange={(open) => !open && create.reset()}
        title="Copy your new key now"
        description="It is shown only once. We store a fingerprint of it, not the key itself."
      >
        <p className="rounded-control border border-line bg-bg p-3 font-mono text-sm break-all" data-testid="new-key">
          {create.data?.plaintext}
        </p>
        <div className="mt-5 flex flex-wrap justify-end gap-3">
          <CopyButton text={create.data?.plaintext ?? ""} label="Copy key" size="md" />
          <Button onClick={() => create.reset()}>I saved it</Button>
        </div>
      </Dialog>
      <ConfirmDialog
        open={!!revoking}
        onOpenChange={(open) => {
          if (open) return;
          setRevoking(null);
          revoke.reset();
        }}
        title={`Revoke ${revoking?.name ?? "key"}?`}
        description="Anything using this key stops working immediately. This cannot be undone."
        confirmLabel="Revoke key"
        loading={revoke.isPending}
        error={revoke.error?.message}
        onConfirm={() => revoking && revoke.mutate(revoking.id)}
      />
    </>
  );
}
