import { Sparkles, TriangleAlert } from "lucide-react";
import { describeStep, workflowDefinitionSchema } from "../lib/definition.js";

/** What a workflow version will do, in plain words, for the person who approves it. */
export function DefinitionSummary({ definition, baseUrl, aiAssisted }: { definition: unknown; baseUrl?: string; aiAssisted?: boolean }) {
  const parsed = workflowDefinitionSchema.safeParse(definition);
  if (!parsed.success) return <p className="text-sm text-bad">This definition cannot be displayed.</p>;
  const def = parsed.data;
  const inputs = Object.entries(def.inputs);
  const clicks = def.steps.flatMap((s) => ("click" in s ? [s.click.locator.name] : []));
  return (
    <div className="grid gap-5">
      {aiAssisted && (
        <p className="flex gap-3 rounded-control border border-link/30 bg-link/5 p-3 text-sm">
          <Sparkles className="mt-0.5 size-4 shrink-0 text-link" aria-hidden />
          <span className="min-w-0">Drafted with AI. Check that every step does what you expect.</span>
        </p>
      )}
      <dl className="grid gap-4 text-sm sm:grid-cols-3">
        {baseUrl && (
          <div className="min-w-0">
            <dt className="text-dim">Website</dt>
            <dd className="break-words">{baseUrl}</dd>
          </div>
        )}
        <div>
          <dt className="text-dim">Signs in first</dt>
          <dd>{def.preconditions.includes("authenticated_session") ? "Yes, with the website's sign-in details" : "No"}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-dim">Inputs from the agent</dt>
          <dd className="break-words">{inputs.length ? inputs.map(([name, i]) => `${name}${i.required ? "" : " (optional)"}`).join(", ") : "None"}</dd>
        </div>
      </dl>
      <div>
        <h3 className="mb-2 text-sm text-dim">What it does</h3>
        <ol className="list-inside list-decimal space-y-1.5 text-[15px] marker:text-link">
          {def.steps.map((step, i) => (
            <li key={i} className="break-words">
              {describeStep(step)}
            </li>
          ))}
        </ol>
      </div>
      {clicks.length > 0 && (
        <p className="flex gap-3 rounded-control border border-warn/30 bg-warn/5 p-3 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
          <span className="min-w-0 break-words">
            This workflow clicks {clicks.map((c) => `“${c}”`).join(", ")}. Make sure that only reads data and changes nothing on the website.
          </span>
        </p>
      )}
    </div>
  );
}
