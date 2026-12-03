import type OpenAI from "openai";
import { askAgent, runWithTools, serveAgent, type Tool, type ToolCallTrace } from "./common.js";

const POLICY_URL = process.env.POLICY_URL ?? "http://localhost:8002";
const RESEARCH_URL = process.env.RESEARCH_URL ?? "http://localhost:8004";
const PROVIDER_URL = process.env.PROVIDER_URL ?? "http://localhost:8003";

const INSTRUCTIONS =
  "You are a friendly healthcare concierge. " +
  "Answer questions about plan coverage, in-network providers, and costs. " +
  "Hand off your task to the PolicyAgent when there are specific questions pertaining to the user's policy details. " +
  "Hand off your task to the ResearchAgent when you need information about symptoms, health conditions, treatments, or procedures using up-to-date web resources. " +
  "Hand off your task to the ProviderAgent when you need information about the providers in network. " +
  "If unsure, ask clarifying questions before giving guidance.";

const handoff = (name: string, url: string, description: string): Tool => ({
  name: `handoff_to_${name}`,
  description,
  parameters: {
    type: "object",
    properties: { task: { type: "string", description: "The full question/task to send to the agent" } },
    required: ["task"],
  },
  run: ({ task }) => askAgent(url, task),
});

const tools: Tool[] = [
  {
    name: "think",
    description: "Plan the best approach before responding.",
    parameters: { type: "object", properties: { thoughts: { type: "string" } }, required: ["thoughts"] },
    run: async () => "Thought recorded.",
  },
  handoff("PolicyAgent", POLICY_URL, "Ask about the user's insurance policy coverage details."),
  handoff("ResearchAgent", RESEARCH_URL, "Research symptoms, conditions, treatments or procedures on the web."),
  handoff("ProviderAgent", PROVIDER_URL, "Find in-network providers by city/state."),
];

// Per-context memory keeps the conversation stateful across turns.
const memories = new Map<string, OpenAI.Chat.ChatCompletionMessageParam[]>();

serveAgent({
  name: "Healthcare Concierge",
  description: "Hi there! I can help navigate benefits, providers, and coverage details.",
  skills: [
    {
      id: "healthcare-concierge",
      name: "Healthcare concierge",
      description: "Routes questions to the Policy, Research and Provider agents.",
      tags: ["healthcare", "orchestrator"],
      examples: ["Is a cardiologist visit covered, and who can I see in Atlanta?"],
    },
  ],
  port: Number(process.env.PORT ?? 8001),
  handler: async (prompt, { contextId }) => {
    let history = memories.get(contextId);
    if (!history) memories.set(contextId, (history = [{ role: "system", content: INSTRUCTIONS }]));
    history.push({ role: "user", content: prompt });

    // Record each handoff to a sub-agent so the UI can visualize what happened behind the scenes.
    const handoffs: ToolCallTrace[] = [];
    const answer = await runWithTools(history, tools, {
      maxIterations: 20,
      log: (l) => console.log("[Concierge]", l),
      onToolCall: (trace) => {
        if (trace.name.startsWith("handoff_to_")) handoffs.push(trace);
      },
    });
    return { text: answer, metadata: handoffs.length ? { handoffs } : undefined };
  },
});
