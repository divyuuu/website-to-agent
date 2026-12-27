import type { ComponentProps } from "react";
import { cn } from "../../lib/utils.js";

/** The wrapper scrolls sideways when needed, so wide data never breaks the page layout. */
export function Table({ label, className, ...props }: { label: string } & ComponentProps<"table">) {
  return (
    <div className="overflow-x-auto" role="region" aria-label={label} tabIndex={0}>
      <table className={cn("w-full border-collapse text-left text-sm", className)} {...props} />
    </div>
  );
}

export function Th({ className, ...props }: ComponentProps<"th">) {
  return <th scope="col" className={cn("border-b border-line-strong px-3 py-2 text-[13px] font-medium text-dim first:pl-0 last:pr-0", className)} {...props} />;
}

export function Td({ className, ...props }: ComponentProps<"td">) {
  return <td className={cn("border-b border-line px-3 py-3 align-middle first:pl-0 last:pr-0", className)} {...props} />;
}
