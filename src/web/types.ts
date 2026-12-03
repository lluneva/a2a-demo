// Shared API contract between the Express backend (webUi.ts) and the
// browser Vue app (App.tsx) — keeps both sides of the /api/chat
// request/response in sync.

export interface ChatRequestBody {
  message: string;
  contextId: string;
}

/** One handoff the Concierge made to a sub-agent while answering. */
export interface HandoffTrace {
  /** Tool name as called by the LLM, e.g. "handoff_to_PolicyAgent". */
  name: string;
  /** Arguments passed to the handoff tool, typically `{ task: string }`. */
  args: unknown;
  /** The sub-agent's raw text reply. */
  output: string;
}

export interface ChatResponseBody {
  reply: string;
  contextId: string;
  handoffs?: HandoffTrace[];
}

export interface ChatErrorBody {
  error: string;
}
