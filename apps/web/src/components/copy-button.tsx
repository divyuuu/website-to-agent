import { Check, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, type ButtonProps } from "./ui/button.js";

export function CopyButton({ text, label, ...props }: { text: string; label: string } & Omit<ButtonProps, "onClick" | "children">) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 2500);
    return () => clearTimeout(timer);
  }, [state]);
  const Icon = state === "copied" ? Check : Copy;
  return (
    <Button
      variant="secondary"
      size="sm"
      {...props}
      onClick={() => {
        // The clipboard API needs https or localhost; elsewhere the user copies by hand.
        void Promise.resolve()
          .then(() => navigator.clipboard.writeText(text))
          .then(() => setState("copied"), () => setState("failed"));
      }}
    >
      <Icon className="size-4" aria-hidden />
      <span aria-live="polite">{state === "copied" ? "Copied" : state === "failed" ? "Select and copy by hand" : label}</span>
    </Button>
  );
}
