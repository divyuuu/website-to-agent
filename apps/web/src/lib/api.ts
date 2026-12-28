import { z } from "zod";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: Record<string, unknown> = {}
  ) {
    super(message);
  }
}

const errorBody = z.object({ error: z.string() }).passthrough();

const FRIENDLY: Record<string, string> = {
  unauthorized: "Your API key was not accepted. Sign in again.",
  forbidden: "Your key's role does not allow this.",
  rate_limited: "Too many requests at once. Wait a moment and try again.",
  ai_disabled: "AI drafting is not set up on this server.",
  ai_quota_reached: "The daily limit for AI drafts is reached. You can still write the steps yourself.",
  connection_pending: "This website is waiting for an owner's approval.",
  connection_disabled: "This website is disabled. An owner can enable it again.",
  workflow_disabled: "This workflow is disabled. An owner can enable it again.",
  needs_approval: "No version of this workflow is approved yet.",
};

export type Request = <T extends z.ZodTypeAny>(schema: T, path: string, init?: { body?: unknown; key?: string }) => Promise<z.infer<T>>;

/** Calls the API with one key. GET without a body, POST with one; answers are parsed with `schema`. */
export function createRequest(key: string, onUnauthorized: () => void): Request {
  return async (schema, path, init = {}) => {
    const hasBody = "body" in init;
    let res: Response;
    try {
      res = await fetch(path, {
        method: hasBody ? "POST" : "GET",
        headers: { "x-mcp-key": init.key ?? key, ...(hasBody ? { "content-type": "application/json" } : {}) },
        body: hasBody ? JSON.stringify(init.body) : undefined,
      });
    } catch {
      throw new ApiError("Could not reach the server. Check that it is running.", 0);
    }
    const json: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const parsed = errorBody.safeParse(json);
      const raw = parsed.success ? parsed.data.error : `The server answered with status ${res.status}.`;
      if (res.status === 401 && init.key === undefined) onUnauthorized();
      throw new ApiError(FRIENDLY[raw] ?? raw, res.status, parsed.success ? parsed.data : {});
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new ApiError("The server sent an answer this page does not understand.", res.status);
    return parsed.data;
  };
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong.";
}
