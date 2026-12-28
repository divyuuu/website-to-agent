import { diffDefinitions } from "../lib/definition.js";
import { cn } from "../lib/utils.js";

/** The changed lines between two definitions, marked with + and - as well as color. */
export function DefinitionDiff({ before, after, same }: { before: unknown; after: unknown; same: string }) {
  const lines = diffDefinitions(before, after);
  if (lines.every((l) => l.kind === "same")) return <p className="text-sm text-muted">{same}</p>;
  return (
    <pre className="max-h-120 overflow-auto rounded-control border border-line bg-bg py-3 font-mono text-[13px] leading-relaxed" tabIndex={0} role="region" aria-label="Changes">
      {lines.map((line, i) => (
        <div key={i} className={cn("px-3", line.kind === "added" && "bg-ok/10 text-ok", line.kind === "removed" && "bg-bad/10 text-bad")}>
          {line.kind === "added" ? "+ " : line.kind === "removed" ? "- " : "  "}
          {line.text}
        </div>
      ))}
    </pre>
  );
}
