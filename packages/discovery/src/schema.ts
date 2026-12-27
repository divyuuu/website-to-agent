import { z } from "zod";

export const discoveryStatusSchema = z.enum([
  "queued",
  "running",
  "completed",
  "failed",
  "cancelled",
]);

export const discoveryStageSchema = z.enum([
  "queued",
  "initializing",
  "homepage",
  "navigation",
  "exploring",
  "interactions",
  "capabilities",
  "saving",
  "done",
  "failed",
  "cancelled",
]);

export const pageTypeSchema = z.enum([
  "homepage",
  "category",
  "product_listing",
  "product_detail",
  "search_results",
  "other",
]);

export const locatorSchema = z.object({
  strategy: z.enum(["role", "label", "placeholder", "text", "css"]),
  role: z.string().min(1).max(80).optional(),
  name: z.string().min(1).max(160),
  exact: z.boolean().optional(),
});

export type Locator = z.infer<typeof locatorSchema>;

export const formFieldSchema = z.object({
  name: z.string().max(120),
  type: z.string().max(40),
  label: z.string().max(160).optional(),
});

export const formSchema = z.object({
  action: z.string().max(1000).optional(),
  method: z.string().max(10).optional(),
  fields: z.array(formFieldSchema).max(40),
  submitText: z.string().max(160).optional(),
});

export const selectOptionSchema = z.object({
  value: z.string().max(300),
  text: z.string().max(200),
  disabled: z.boolean(),
});

export const scannedElementSchema = z.object({
  type: z.string().min(1).max(40),
  role: z.string().min(1).max(80),
  name: z.string().max(160),
  label: z.string().max(160).optional(),
  placeholder: z.string().max(160).optional(),
  inputType: z.string().max(40).optional(),
  text: z.string().max(300).optional(),
  locator: locatorSchema,
  attributes: z.record(z.string()).default({}),
  options: z.array(selectOptionSchema).max(60).optional(),
  form: z
    .object({
      action: z.string().max(1000).optional(),
      method: z.string().max(10).optional(),
    })
    .optional(),
  visible: z.boolean(),
  enabled: z.boolean(),
});

export const scannedLinkSchema = z.object({
  href: z.string().max(2000),
  text: z.string().max(200),
  internal: z.boolean(),
  rel: z.string().max(200).optional(),
});

export const productCardSchema = z.object({
  title: z.string().max(300),
  url: z.string().max(2000),
  imageUrl: z.string().max(2000).optional(),
  priceText: z.string().max(100).optional(),
  text: z.string().max(600).optional(),
});

export const pageImageSchema = z.object({
  src: z.string().max(2000),
  alt: z.string().max(300),
  width: z.number().int().nonnegative().optional(),
  height: z.number().int().nonnegative().optional(),
});

export const scannedPageSchema = z.object({
  url: z.string().max(2000),
  normalizedUrl: z.string().max(2000),
  title: z.string().max(500),
  pageType: pageTypeSchema,
  depth: z.number().int().min(0),
  metadata: z.record(z.string()),
  headings: z.array(z.string().max(300)).max(120),
  links: z.array(scannedLinkSchema).max(400),
  elements: z.array(scannedElementSchema).max(300),
  forms: z.array(formSchema).max(30),
  productCards: z.array(productCardSchema).max(80),
  images: z.array(pageImageSchema).max(100),
  jsonLdProducts: z.array(z.record(z.unknown())).max(20),
  textHash: z.string().max(80),
  textSnippet: z.string().max(2000),
  scannedAt: z.string().max(40),
});

export type ScannedPage = z.infer<typeof scannedPageSchema>;
export type ScannedElement = z.infer<typeof scannedElementSchema>;
export type ScannedLink = z.infer<typeof scannedLinkSchema>;
export type ProductCard = z.infer<typeof productCardSchema>;
export type FormInfo = z.infer<typeof formSchema>;

export const interactionKindSchema = z.enum([
  "search",
  "filter",
  "sort",
  "variant",
  "navigation",
]);

export const interactionObservationSchema = z.object({
  kind: interactionKindSchema,
  pageUrl: z.string().max(2000),
  elementName: z.string().max(200),
  action: z.string().max(300),
  beforeUrl: z.string().max(2000),
  afterUrl: z.string().max(2000),
  changed: z.boolean(),
  beforeHash: z.string().max(80),
  afterHash: z.string().max(80),
  resultPageUrl: z.string().max(2000).optional(),
  resultProductCount: z.number().int().nonnegative().optional(),
  note: z.string().max(500).optional(),
  error: z.string().max(500).optional(),
  status: z.enum(["tested", "verified", "review_required"]),
});

export type InteractionObservation = z.infer<typeof interactionObservationSchema>;

export const capabilityStatusSchema = z.enum([
  "discovered",
  "tested",
  "verified",
  "review_required",
  "approved",
  "rejected",
]);

export const capabilityCategorySchema = z.enum([
  "navigation",
  "search",
  "filtering",
  "sorting",
  "product_information",
  "product_variants",
  "browsing",
  "other",
]);

export const evidenceSchema = z.object({
  kind: z.string().min(1).max(80),
  summary: z.string().min(1).max(1000),
  pageUrl: z.string().max(2000).optional(),
  data: z.record(z.unknown()).optional(),
});

export type CapabilityEvidence = z.infer<typeof evidenceSchema>;

export const capabilityStepSchema = z.object({
  action: z.enum([
    "navigate",
    "fill",
    "click",
    "select",
    "press",
    "assert",
    "extract",
    "wait",
  ]),
  locator: locatorSchema.optional(),
  value: z.string().max(500).optional(),
  valueFrom: z.string().max(120).optional(),
  path: z.string().max(2000).optional(),
  fields: z.array(z.string().max(80)).max(20).optional(),
  timeoutMs: z.number().int().min(100).max(30000).optional(),
  description: z.string().max(300).optional(),
});

export const capabilityDefinitionSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9_]*$/).max(80),
    description: z.string().min(1).max(600),
    category: capabilityCategorySchema,
    inputs: z
      .array(
        z.object({
          name: z.string().regex(/^[a-z][a-z0-9_]*$/).max(80),
          type: z.literal("string"),
          required: z.boolean(),
          description: z.string().max(300).optional(),
        })
      )
      .max(20),
    execution: z.object({
      strategy: z.literal("browser_interaction"),
      steps: z.array(capabilityStepSchema).min(1).max(20),
    }),
    expected_output: z.object({
      type: z.literal("object"),
      fields: z.array(z.string().max(80)).max(20),
    }),
    verification: z
      .array(
        z.object({
          kind: z.string().min(1).max(80),
          description: z.string().min(1).max(500),
        })
      )
      .min(1)
      .max(10),
    evidence: z.array(evidenceSchema).min(1).max(20),
    confidence: z.number().min(0).max(1),
    risk_level: z.enum(["low", "medium", "high"]),
    status: capabilityStatusSchema,
    schema_version: z.literal(1),
  })
  .strict();

export type CapabilityDefinition = z.infer<typeof capabilityDefinitionSchema>;
export type CapabilityStatus = z.infer<typeof capabilityStatusSchema>;
export type CapabilityCategory = z.infer<typeof capabilityCategorySchema>;
