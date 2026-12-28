export interface ProviderRequest {
  system: string;
  user: string;
  /** JSON schema the answer has to follow. */
  schema: Record<string, unknown>;
}

export interface ProviderAnswer {
  /** Parsed JSON, or undefined when the model did not finish a usable answer. */
  output: unknown;
  /** The model that answered. */
  model: string;
  inputTokens: number;
  outputTokens: number;
}

/** One AI provider. Implementations throw `DraftFailed` with a message that is safe to show. */
export interface DraftProvider {
  name: string;
  model: string;
  ask(request: ProviderRequest, signal: AbortSignal): Promise<ProviderAnswer>;
}

export interface DraftUsage {
  model: string;
  attempts: number;
  inputTokens: number;
  outputTokens: number;
}

/**
 * - unavailable: the provider could not be used (key, limits, network). Trying later may help.
 * - no_draft: it answered, but there is no usable workflow. A clearer task may help.
 */
export class DraftFailed extends Error {
  usage?: DraftUsage;
  constructor(
    readonly kind: "unavailable" | "no_draft",
    message: string,
    /** For the log only. */
    readonly detail?: string
  ) {
    super(message);
  }
}
