import Anthropic from "@anthropic-ai/sdk";
import { DraftFailed, type DraftProvider } from "./provider.js";

export const DEFAULT_MODEL = "claude-opus-5-6";

export interface AnthropicOptions {
  apiKey: string;
  model?: string;
  /** Injected in tests, so they never open a network connection. */
  fetch?: typeof fetch;
}

function explain(err: unknown, model: string): DraftFailed {
  const failed = (message: string) => new DraftFailed("unavailable", message, err instanceof Error ? err.message : undefined);
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return failed("the AI provider did not accept MODEL_API_KEY");
  if (err instanceof Anthropic.PaymentRequiredError) return failed("the AI provider account has a billing problem");
  if (err instanceof Anthropic.NotFoundError) return failed(`the AI model ${model} is not available for this key; check MODEL_NAME`);
  if (err instanceof Anthropic.RateLimitError) return failed("the AI provider's limit is reached; try again later");
  if (err instanceof Anthropic.BadRequestError) return failed("the AI provider refused the request; check MODEL_NAME and the server log");
  if (err instanceof Anthropic.APIUserAbortError || err instanceof Anthropic.APIConnectionTimeoutError) return failed("the AI took too long to answer; try again");
  if (err instanceof Anthropic.APIConnectionError) return failed("could not reach the AI provider");
  return failed("the AI provider is not available right now; try again later");
}

export function anthropicProvider({ apiKey, model = DEFAULT_MODEL, fetch }: AnthropicOptions): DraftProvider {
  // Only MODEL_API_KEY is used: another Anthropic login on this machine must not be billed by accident.
  const client = new Anthropic({ apiKey, authToken: null, baseURL: "https://api.anthropic.com", timeout: 90_000, maxRetries: 1, fetch });
  return {
    name: "anthropic",
    model,
    async ask({ system, user, schema }, signal) {
      const response = await client.beta.messages
        .create(
          {
            model,
            max_tokens: 16_000,
            system,
            messages: [{ role: "user", content: user }],
            output_config: { effort: "medium", format: { type: "json_schema", schema } },
            // If a safety filter wrongly declines, the provider retries on the model it recommends.
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
          },
          { signal }
        )
        .catch((err: unknown) => {
          throw explain(err, model);
        });
      if (response.stop_reason === "refusal") throw new DraftFailed("no_draft", "the AI declined this task; describe it differently or write the steps by hand");
      const text = response.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).at(-1);
      let output: unknown;
      // Any other stop reason (cut off, schema not met) means the text must not be used.
      if (response.stop_reason === "end_turn" && text) {
        try {
          output = JSON.parse(text);
        } catch {
          output = undefined;
        }
      }
      const { input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens } = response.usage;
      return {
        output,
        model: response.model,
        inputTokens: input_tokens + (cache_creation_input_tokens ?? 0) + (cache_read_input_tokens ?? 0),
        outputTokens: output_tokens,
      };
    },
  };
}
