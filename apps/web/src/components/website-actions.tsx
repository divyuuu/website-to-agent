import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { okSchema, type Connection } from "../lib/schemas.js";
import { useSession } from "../lib/session.js";
import { Button } from "./ui/button.js";
import { Dialog } from "./ui/dialog.js";
import { CheckboxField, TextField } from "./ui/field.js";
import { ErrorState } from "./ui/states.js";

/** Refreshes everything that shows a website's state. */
export function useRefreshWebsites() {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([queryClient.invalidateQueries({ queryKey: ["connections"] }), queryClient.invalidateQueries({ queryKey: ["workflows"] })]);
  };
}

export function WaitingForApproval({ baseUrl }: { baseUrl: string }) {
  return (
    <p className="rounded-control border border-warn/30 bg-warn/5 p-4 text-sm">
      <span className="font-semibold">{baseUrl} is waiting for approval.</span>{" "}
      <span className="text-muted">Nothing opens it until an owner approves it on the </span>
      <Link className="text-link underline underline-offset-2" to="/websites">
        Websites page
      </Link>
      .
    </p>
  );
}

/** The owner's decision to let workflows open a public website. */
export function ApproveWebsite({ website, onApproved }: { website: Pick<Connection, "id" | "baseUrl">; onApproved?: () => void }) {
  const { request, can } = useSession();
  const refresh = useRefreshWebsites();
  const [allowed, setAllowed] = useState(false);
  const approve = useMutation({
    mutationFn: () => request(okSchema, `/connections/${website.id}/approve`, { body: {} }),
    onSuccess: async () => {
      await refresh();
      onApproved?.();
    },
  });
  if (!can("owner")) return <WaitingForApproval baseUrl={website.baseUrl} />;
  return (
    <div className="grid gap-4 rounded-control border border-warn/30 bg-warn/5 p-4">
      <p className="text-sm break-words">
        <span className="font-semibold">Approve {website.baseUrl}?</span>{" "}
        <span className="text-muted">Workflows will be able to open its pages. Only approve a website you own, or one whose terms allow automation.</span>
      </p>
      <CheckboxField label="I am allowed to automate this website." checked={allowed} onChange={(e) => setAllowed(e.target.checked)} />
      {approve.error && <ErrorState error={approve.error} />}
      <div>
        <Button disabled={!allowed} loading={approve.isPending} onClick={() => approve.mutate()}>
          Approve website
        </Button>
      </div>
    </div>
  );
}

function SignInForm({ website, onDone }: { website: Pick<Connection, "id" | "signInPath">; onDone: () => void }) {
  const { request } = useSession();
  const refresh = useRefreshWebsites();
  const [path, setPath] = useState(website.signInPath ?? "/login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const save = useMutation({
    mutationFn: () => request(okSchema, `/connections/${website.id}/sign-in`, { body: { path: path.trim(), username, password } }),
    onSuccess: async () => {
      await refresh();
      onDone();
    },
  });
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        // React events bubble through the dialog to the form it was opened from.
        e.stopPropagation();
        save.mutate();
      }}
    >
      <TextField label="Sign-in page path" hint="The page with the sign-in form, for example /login" value={path} required maxLength={200} pattern="/.*" title="Starts with /" onChange={(e) => setPath(e.target.value)} />
      <TextField label="User name" value={username} required maxLength={200} onChange={(e) => setUsername(e.target.value)} />
      <TextField label="Password" type="password" autoComplete="new-password" value={password} required maxLength={200} onChange={(e) => setPassword(e.target.value)} />
      {save.error && <ErrorState error={save.error} />}
      <div className="flex flex-wrap justify-end gap-3">
        <Button variant="secondary" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" loading={save.isPending}>
          Save sign-in details
        </Button>
      </div>
    </form>
  );
}

export function SignInDialog({ website, open, onOpenChange }: { website: Pick<Connection, "id" | "baseUrl" | "signInPath">; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Sign-in details for ${website.baseUrl}`}
      description="Use an account made for this, with as few rights as possible. The password is stored encrypted and cannot be shown again."
    >
      <SignInForm website={website} onDone={() => onOpenChange(false)} />
    </Dialog>
  );
}
