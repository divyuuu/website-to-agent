import { useMutation } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { useState } from "react";
import type { WorkflowDefinition } from "../lib/definition.js";
import { aiDraftSchema } from "../lib/schemas.js";
import { useSession } from "../lib/session.js";
import { DefinitionDiff } from "./definition-diff.js";
import { Button } from "./ui/button.js";
import { TextField } from "./ui/field.js";
import { ErrorState } from "./ui/states.js";

/** A draft the AI wrote, and what it replaced. */
export interface AiDraft {
  id: string;
  /** The tool name the AI chose; the user may have kept another one. */
  toolName: string;
  definition: WorkflowDefinition;
  before: WorkflowDefinition;
  /** Going back from a second draft leads to the first, which is still the AI's work. */
  previous: AiDraft | null;
}

/** Asks the AI for steps. The result replaces the steps in the editor, can be undone, and is reviewed like any other. */
export function AiDraftPanel({ inspectionId, draft, onDraft, onUndo, onBusy }: {
  inspectionId: string;
  draft: AiDraft | null;
  onDraft: (id: string, definition: WorkflowDefinition) => void;
  onUndo: () => void;
  /** The steps must not change while a draft is on its way. */
  onBusy: (busy: boolean) => void;
}) {
  const { request } = useSession();
  const [task, setTask] = useState("");
  const ask = useMutation({
    mutationFn: () => request(aiDraftSchema, `/inspections/${inspectionId}/draft`, { body: { task: task.trim() } }),
    onMutate: () => onBusy(true),
  });
  return (
    <section aria-label="Draft with AI" className="grid gap-4 rounded-control border border-line bg-raised p-4">
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          // These callbacks are skipped when the user has left this step in the meantime.
          ask.mutate(undefined, { onSuccess: (answer) => onDraft(answer.id, answer.definition), onSettled: () => onBusy(false) });
        }}
      >
        <TextField
          label="Describe the task, and let AI write the steps"
          hint="Your sentence and the names on this page (fields, buttons, headings, links, columns, lists) are sent to the AI provider. Values in tables and lists are not."
          placeholder="Look up a student by ID and return the name and results"
          value={task}
          required
          minLength={5}
          maxLength={500}
          disabled={ask.isPending}
          onChange={(e) => setTask(e.target.value)}
        />
        <div>
          <Button type="submit" variant="secondary" loading={ask.isPending}>
            {!ask.isPending && <Sparkles className="size-4" aria-hidden />}
            {ask.isPending ? "Drafting" : draft ? "Draft again" : "Draft with AI"}
          </Button>
        </div>
      </form>
      <div aria-live="polite" className="grid gap-3 empty:hidden">
        {ask.isPending && <p className="text-sm text-muted">This can take a minute or two.</p>}
        {ask.error && <ErrorState error={ask.error} />}
        {draft && !ask.isPending && !ask.error && (
          <>
            <p className="text-sm">
              <span className="font-semibold">The AI suggested {draft.definition.steps.length} steps.</span> <span className="text-muted">Check each one below before you send it for review.</span>
            </p>
            <details className="text-sm">
              <summary className="cursor-pointer text-link">Show what changed</summary>
              <div className="mt-3">
                <DefinitionDiff before={draft.before} after={draft.definition} same="The AI suggested the same steps you already had." />
              </div>
            </details>
            <div>
              <Button variant="ghost" size="sm" onClick={onUndo}>
                Go back to the previous steps
              </Button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
