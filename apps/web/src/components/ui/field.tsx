import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "../../lib/utils.js";

const control =
  "w-full min-w-0 rounded-control border border-line-strong bg-bg px-3 text-text placeholder:text-dim disabled:opacity-55 aria-invalid:border-bad";

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string | null;
}

function Wrapper({ id, label, hint, error, children }: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-[13px] text-dim">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-[13px] text-bad">
          {error}
        </p>
      )}
    </div>
  );
}

function describedBy(id: string, { hint, error }: Pick<FieldProps, "hint" | "error">): string | undefined {
  return [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined;
}

export function TextField({ label, hint, error, className, ...props }: FieldProps & ComponentProps<"input">) {
  const id = useId();
  return (
    <Wrapper id={id} label={label} hint={hint} error={error}>
      <input
        id={id}
        className={cn(control, "h-10 text-[15px]", className)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, { hint, error })}
        autoComplete="off"
        spellCheck={false}
        {...props}
      />
    </Wrapper>
  );
}

export function SelectField({ label, hint, error, className, children, ...props }: FieldProps & ComponentProps<"select">) {
  const id = useId();
  return (
    <Wrapper id={id} label={label} hint={hint} error={error}>
      <select id={id} className={cn(control, "h-10 text-[15px]", className)} aria-describedby={describedBy(id, { hint, error })} {...props}>
        {children}
      </select>
    </Wrapper>
  );
}

export function TextAreaField({ label, hint, error, className, ...props }: FieldProps & ComponentProps<"textarea">) {
  const id = useId();
  return (
    <Wrapper id={id} label={label} hint={hint} error={error}>
      <textarea
        id={id}
        className={cn(control, "min-h-80 py-2.5 font-mono text-[13px] leading-relaxed", className)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(id, { hint, error })}
        spellCheck={false}
        {...props}
      />
    </Wrapper>
  );
}

export function CheckboxField({ label, className, ...props }: { label: ReactNode } & Omit<ComponentProps<"input">, "type">) {
  const id = useId();
  return (
    <div className={cn("flex items-start gap-3", className)}>
      <input id={id} type="checkbox" className="mt-1 size-4.5 shrink-0 accent-accent" {...props} />
      <label htmlFor={id} className="text-sm">
        {label}
      </label>
    </div>
  );
}
