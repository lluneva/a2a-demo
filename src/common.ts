import { randomUUID } from "node:crypto";
import "dotenv/config";
import express from "express";
import OpenAI from "openai";
import { A2A_PROTOCOL_VERSION, AGENT_CARD_PATH, Role, type AgentCard, type Message } from "@a2a-js/sdk";
import {
  AgentEvent,
  DefaultRequestHandler,
  InMemoryTaskStore,
  type AgentExecutor,
  type ExecutionEventBus,
  type RequestContext,
} from "@a2a-js/sdk/server";
import { agentCardHandler, jsonRpcHandler, UserBuilder } from "@a2a-js/sdk/server/express";
import { ClientFactory } from "@a2a-js/sdk/client";

// ---- LLM (any OpenAI-compatible endpoint) ----
// Defaults to Gemini's OpenAI-compatible API. gemini-2.5-flash-lite has been
// retired by Google for new users in favor of gemini-3.5-flash-lite.
export const MODEL = process.env.LLM_MODEL ?? "gemini-3.5-flash-lite";
export const llm = new OpenAI({
  apiKey: process.env.LLM_API_KEY ?? process.env.OPENAI_API_KEY ?? "missing",
  baseURL: process.env.LLM_BASE_URL ?? "https://generativelanguage.googleapis.com/v1beta/openai/",
});

// ---- A2A message helpers ----
export function textOf(message: Message): string {
  return message.parts
    .map((p) => (p.content?.$case === "text" ? p.content.value : ""))
    .join("");
}

export function agentMessage(
  text: string,
  taskId = "",
  contextId = "",
  metadata?: Record<string, unknown>,
): Message {
  return {
    messageId: randomUUID(),
    contextId,
    taskId,
    role: Role.ROLE_AGENT,
    parts: [{ content: { $case: "text", value: text }, metadata: undefined, filename: "", mediaType: "text/plain" }],
    metadata,
    extensions: [],
    referenceTaskIds: [],
  };
}

// ---- Calling another A2A agent (replaces BeeAI's HandoffTool) ----
export async function askAgent(baseUrl: string, text: string): Promise<string> {
  const client = await new ClientFactory().createFromUrl(baseUrl);
  const result = await client.sendMessage({
    tenant: "",
    configuration: undefined,
    metadata: undefined,
    message: { ...agentMessage(text), role: Role.ROLE_USER },
  });
  if ("parts" in result) return textOf(result);
  const parts = [...result.artifacts.flatMap((a) => a.parts), ...(result.status?.message?.parts ?? [])];
  return parts.map((p) => (p.content?.$case === "text" ? p.content.value : "")).join("") || "(no output)";
}

// ---- Serving an agent over A2A ----
export type HandlerResult = string | { text: string; metadata?: Record<string, unknown> };
export type Handler = (prompt: string, ctx: { contextId: string }) => Promise<HandlerResult>;

export function serveAgent(opts: {
  name: string;
  description: string;
  skills: { id: string; name: string; description: string; tags: string[]; examples: string[] }[];
  port: number;
  handler: Handler;
}) {
  const url = `http://localhost:${opts.port}/`;
  const card: AgentCard = {
    name: opts.name,
    description: opts.description,
    supportedInterfaces: [{ url, protocolBinding: "JSONRPC", tenant: "", protocolVersion: A2A_PROTOCOL_VERSION }],
    provider: undefined,
    version: "1.0.0",
    capabilities: { streaming: false, pushNotifications: false, extensions: [], extendedAgentCard: false },
    securitySchemes: {},
    securityRequirements: [],
    defaultInputModes: ["text"],
    defaultOutputModes: ["text"],
    skills: opts.skills.map((s) => ({ ...s, inputModes: ["text"], outputModes: ["text"], securityRequirements: [] })),
    documentationUrl: "",
    signatures: [],
  };

  const executor: AgentExecutor = {
    async execute(ctx: RequestContext, bus: ExecutionEventBus) {
      let reply: string;
      let metadata: Record<string, unknown> | undefined;
      try {
        const result = await opts.handler(textOf(ctx.userMessage), { contextId: ctx.contextId });
        if (typeof result === "string") {
          reply = result;
        } else {
          reply = result.text;
          metadata = result.metadata;
        }
      } catch (err) {
        console.error(`[${opts.name}]`, err);
        reply = `Error: ${err instanceof Error ? err.message : String(err)}`;
      }
      bus.publish(AgentEvent.message(agentMessage(reply, ctx.taskId, ctx.contextId, metadata)));
    },
    cancelTask: async () => {},
  };

  const requestHandler = new DefaultRequestHandler(card, new InMemoryTaskStore(), executor);
  const app = express();
  app.use(`/${AGENT_CARD_PATH}`, agentCardHandler({ agentCardProvider: requestHandler }));
  app.use(jsonRpcHandler({ requestHandler, userBuilder: UserBuilder.noAuthentication }));
  app.listen(opts.port, () => console.log(`[${opts.name}] ${url}  (card: ${url}${AGENT_CARD_PATH})`));
}

// ---- Minimal tool-calling loop (replaces BeeAI RequirementAgent) ----
export interface Tool {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  run: (args: any) => Promise<string>;
}

export interface ToolCallTrace {
  name: string;
  args: unknown;
  output: string;
}

export async function runWithTools(
  messages: OpenAI.Chat.ChatCompletionMessageParam[],
  tools: Tool[],
  opts: {
    maxIterations?: number;
    log?: (line: string) => void;
    onToolCall?: (trace: ToolCallTrace) => void;
  } = {},
): Promise<string> {
  const log = opts.log ?? (() => {});
  const specs = tools.map((t) => ({
    type: "function" as const,
    function: { name: t.name, description: t.description, parameters: t.parameters },
  }));

  for (let i = 0; i < (opts.maxIterations ?? 10); i++) {
    const res = await llm.chat.completions.create({
      model: MODEL,
      temperature: 0,
      messages,
      ...(specs.length ? { tools: specs } : {}),
    });
    const msg = res.choices[0].message;
    messages.push(msg);
    if (!msg.tool_calls?.length) return msg.content ?? "";

    for (const call of msg.tool_calls) {
      if (call.type !== "function") continue;
      const tool = tools.find((t) => t.name === call.function.name);
      let output: string;
      let args: unknown = {};
      try {
        args = JSON.parse(call.function.arguments || "{}");
        log(`${call.function.name} (request): ${call.function.arguments.slice(0, 400)}`);
        output = tool ? await tool.run(args) : `Unknown tool ${call.function.name}`;
      } catch (err) {
        output = `Tool error: ${err instanceof Error ? err.message : String(err)}`;
      }
      log(`${call.function.name} (response): ${output.slice(0, 400)}`);
      opts.onToolCall?.({ name: call.function.name, args, output });
      messages.push({ role: "tool", tool_call_id: call.id, content: output });
    }
  }
  return "I couldn't complete the request within the iteration limit.";
}
