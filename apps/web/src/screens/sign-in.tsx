import { useEffect, useState } from "react";
import { Brand } from "../components/layout.js";
import { Button } from "../components/ui/button.js";
import { TextField } from "../components/ui/field.js";
import type { SignInState } from "../lib/session.js";

export function SignInScreen({ signIn, checking, error }: SignInState) {
  const [key, setKey] = useState("");
  const [local, setLocal] = useState<string | null>(null);
  useEffect(() => {
    document.title = "Sign in · website-to-agent";
  }, []);
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-md content-center gap-8 px-4 py-10">
      <Brand />
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Sign in with your API key</h1>
        <p className="mt-2 text-muted">The key decides which team you see and what you can change.</p>
      </div>
      <form
        className="grid gap-5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const value = key.trim();
          if (!value.startsWith("w2a_")) return setLocal("API keys start with w2a_. Check that you copied the whole key.");
          setLocal(null);
          signIn(value);
        }}
      >
        <TextField
          label="API key"
          type="password"
          placeholder="w2a_…"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          error={local ?? error}
          hint="Kept only in this browser tab. Closing the tab signs you out."
        />
        <Button type="submit" loading={checking}>
          {checking ? "Checking" : "Sign in"}
        </Button>
      </form>
      <div className="rounded-card border border-line bg-surface p-5 text-sm">
        <h2 className="font-semibold">No key yet?</h2>
        <p className="mt-1 text-muted">Run this in the project folder, then paste the key it prints:</p>
        <pre className="mt-3 overflow-x-auto rounded-control bg-bg p-3 font-mono text-[13px]" tabIndex={0}>
          pnpm keys:create-owner --tenant my-team
        </pre>
      </div>
    </main>
  );
}
