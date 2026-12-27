import { humanize } from "../lib/format.js";
import type { RunResult } from "../lib/schemas.js";
import { Table, Td, Th } from "./ui/table.js";

/** Extracted rows as a table. All text comes from the website and is shown as plain text. */
export function ResultView({ result }: { result: RunResult }) {
  if (result.rows.length === 0) {
    return <p className="text-sm text-muted">{result.truncated ? "The result was too large to store." : "The run worked, but the table had no matching rows."}</p>;
  }
  const cells = (row: RunResult["rows"][number]) => (Array.isArray(row) ? row : result.fields.map((f) => row[f] ?? ""));
  const labelled = !Array.isArray(result.rows[0]);
  return (
    <>
      <Table label="Extracted data">
        {labelled && (
          <thead>
            <tr>
              {result.fields.map((f) => (
                <Th key={f}>{humanize(f)}</Th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {result.rows.map((row, i) => (
            <tr key={i}>
              {cells(row).map((cell, j) => (
                <Td key={j}>{cell}</Td>
              ))}
            </tr>
          ))}
        </tbody>
      </Table>
      {result.truncated && <p className="mt-3 text-[13px] text-warn">Only the first {result.rows.length} rows were stored.</p>}
    </>
  );
}
