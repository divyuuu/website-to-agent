import { z } from "zod";

/** Roles a workflow step can target (see roleLocator in packages/workflow-engine). */
export const controlRoleSchema = z.enum(["textbox", "button", "heading", "link", "combobox"]);

/** What an inspected page offers. All names are untrusted page text: display only. */
export const siteInspectionSchema = z.object({
  path: z.string().max(500),
  title: z.string().max(200),
  controls: z.array(z.object({ role: controlRoleSchema, name: z.string().min(1).max(120) })).max(200),
  tables: z.array(z.object({ headers: z.array(z.string().max(120)).max(30), rowCount: z.number().int().min(0) })).max(10),
  links: z.array(z.object({ text: z.string().max(120), path: z.string().max(200) })).max(100),
  /** Repeated items that are not a table, with selectors for the parts most items have. */
  lists: z
    .array(
      z.object({
        item: z.string().max(200),
        count: z.number().int().min(0),
        fields: z.array(z.object({ name: z.string().max(80), selector: z.string().max(200), sample: z.string().max(120) })).max(8),
      })
    )
    .max(5)
    .default([]),
  /** The page shows a password field, so the content behind it needs a sign-in. */
  asksForSignIn: z.boolean(),
});

export type ControlRole = z.infer<typeof controlRoleSchema>;
export type SiteInspection = z.infer<typeof siteInspectionSchema>;
