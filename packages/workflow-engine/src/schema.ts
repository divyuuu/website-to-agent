import { z } from "zod";

export const locatorSchema = z.object({
  role: z.string().min(1).max(80),
  name: z.string().min(1).max(120),
});

/** Site-relative path: starts with one slash, no `..`, no absolute URL. */
export const pathSchema = z
  .string()
  .min(1)
  .max(200)
  .refine((p) => p.startsWith("/") && !p.startsWith("//"), {
    message: "navigate must be a site-relative path starting with /",
  })
  .refine((p) => !p.includes("..") && !p.includes("http"), {
    message: "navigate must not contain .. or absolute URLs",
  });

const PLACEHOLDER = /\{([a-z][a-z0-9_]*)\}/g;

/** Input names used in a navigate path, for example `/tag/{tag}/` → ["tag"]. */
export function pathInputs(path: string): string[] {
  return [...path.matchAll(PLACEHOLDER)].map((m) => m[1]);
}

/**
 * Puts input values into a navigate path. Values are encoded, so they stay inside their
 * place in the path. Empty values and dot segments would change the path and are refused.
 */
export function fillPath(path: string, inputs: Record<string, string>): string {
  return path.replace(PLACEHOLDER, (_match, name: string) => {
    const value = (inputs[name] ?? "").trim();
    if (!value || /^\.+$/.test(value)) throw new Error(`input ${name} cannot be used in the page address`);
    return encodeURIComponent(value);
  });
}

const navigateStep = z
  .object({
    navigate: pathSchema.refine((p) => !/[{}]/.test(p.replace(PLACEHOLDER, "")), {
      message: "use {input_name} for a value the agent provides",
    }),
  })
  .strict();

const fieldName = z.string().regex(/^[a-z][a-z0-9_]*$/);
/** A CSS selector: it can only find elements to read, and is passed to the page as data. */
const selectorSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[\w\s.#\-[\]="':>+~(),*^$|/@]+$/, { message: "must be a CSS selector" });
const clickStep = z.object({ click: z.object({ locator: locatorSchema }).strict() }).strict();
const fillStep = z
  .object({
    fill: z
      .object({
        locator: locatorSchema,
        valueFrom: z.string().regex(/^inputs\.[a-z][a-z0-9_]*$/, {
          message: "valueFrom must reference inputs.<name>",
        }),
      })
      .strict(),
  })
  .strict();
const selectStep = z
  .object({
    select: z
      .object({
        locator: locatorSchema,
        valueFrom: z.string().regex(/^inputs\.[a-z][a-z0-9_]*$/),
      })
      .strict(),
  })
  .strict();
const waitForStep = z
  .object({
    waitFor: z
      .object({
        locator: locatorSchema.optional(),
        timeoutMs: z.number().int().min(100).max(15000).default(5000),
      })
      .strict(),
  })
  .strict();
const assertStep = z.object({ assert: z.object({ locator: locatorSchema }).strict() }).strict();
const extractStep = z
  .object({
    extract: z
      .object({
        fields: z.array(z.string().regex(/^[a-z][a-z0-9_]*$/)).min(1).max(20),
        /**
         * Opt-in (B8): map each field to a results-table column by its header text
         * (case-insensitive). With columns, rows are objects keyed by field; without,
         * rows stay the legacy arrays of every cell, so approved v1 definitions keep working.
         */
        columns: z.record(z.string().trim().min(1).max(120)).optional(),
      })
      .strict()
      .superRefine((ex, ctx) => {
        if (!ex.columns) return;
        const fields = new Set(ex.fields);
        const keys = Object.keys(ex.columns);
        for (const k of keys) {
          if (!fields.has(k)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `columns.${k} is not one of fields` });
        }
        for (const f of ex.fields) {
          if (!(f in ex.columns)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `columns is missing field ${f}` });
        }
      }),
  })
  .strict();

/** Reads repeated items (cards, search hits) that are not a table: one row per item. */
const extractListStep = z
  .object({
    extractList: z
      .object({
        item: selectorSchema,
        fields: z.record(fieldName, selectorSchema).refine((f) => Object.keys(f).length >= 1 && Object.keys(f).length <= 20, {
          message: "needs 1 to 20 fields",
        }),
        limit: z.number().int().min(1).max(200).default(50),
      })
      .strict(),
  })
  .strict();

export const stepSchema = z.union([
  navigateStep,
  clickStep,
  fillStep,
  selectStep,
  waitForStep,
  assertStep,
  extractStep,
  extractListStep,
]);

const inputDefSchema = z.object({
  type: z.literal("string"),
  required: z.boolean(),
  maxLength: z.number().int().min(1).max(200),
});

export const workflowDefinitionSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9_]*$/).max(80),
    version: z.number().int().min(1),
    risk: z.literal("read_only"),
    inputs: z.record(inputDefSchema).refine((r) => Object.keys(r).length <= 10, {
      message: "too many inputs",
    }),
    preconditions: z.array(z.string().min(1).max(80)).max(10).default([]),
    steps: z.array(stepSchema).min(1).max(20),
    output: z.object({
      type: z.literal("object"),
      fields: z.array(z.string().regex(/^[a-z][a-z0-9_]*$/)).min(1).max(20),
    }),
  })
  .strict()
  .superRefine((def, ctx) => {
    const inputNames = new Set(Object.keys(def.inputs));
    for (const step of def.steps) {
      if ("navigate" in step) {
        for (const name of pathInputs(step.navigate)) {
          if (!def.inputs[name]?.required) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, message: `the page path needs a required input: ${name}` });
          }
        }
      }
      if ("fill" in step) {
        const ref = step.fill.valueFrom.replace("inputs.", "");
        if (!inputNames.has(ref)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `fill references unknown input: ${ref}`,
          });
        }
      }
      if ("select" in step) {
        const ref = step.select.valueFrom.replace("inputs.", "");
        if (!inputNames.has(ref)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `select references unknown input: ${ref}`,
          });
        }
      }
    }
  });

export type WorkflowDefinition = z.infer<typeof workflowDefinitionSchema>;
export type WorkflowStep = z.infer<typeof stepSchema>;
