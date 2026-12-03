import { runWithTools, serveAgent, type Tool } from "./common.js";

const INSTRUCTIONS =
  "You are a healthcare research agent tasked with providing information about health conditions. " +
  "Use the google_search tool to find information on the web about options, symptoms, treatments, and procedures. " +
  "Cite your sources (with URLs) in your responses. Output all of the information you find.";

const googleSearch = (apiKey: string): Tool => ({
  name: "google_search",
  description: "Search Google using Serper API for current information",
  parameters: {
    type: "object",
    properties: { query: { type: "string", description: "Search query to find information" } },
    required: ["query"],
  },
  run: async ({ query }) => {
    const res = await fetch("https://google.serper.dev/search", {
      method: "POST",
      headers: { "X-API-KEY": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ q: query, num: 8 }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Serper error ${res.status}`);
    return JSON.stringify(await res.json());
  },
});

serveAgent({
  name: "ResearchAgent",
  description: "Provides healthcare information using up-to-date web search (Serper).",
  skills: [
    {
      id: "google-search-agent",
      name: "Google Search Agent",
      description:
        "Provides healthcare information about symptoms, health conditions, treatments, and procedures using up-to-date web resources.",
      tags: ["Search", "Web", "Research"],
      examples: ["I have a rash and no fever, what kind of doctor should I see?"],
    },
  ],
  port: Number(process.env.RESEARCH_PORT ?? 8004),
  handler: async (prompt) => {
    const apiKey = process.env.SERPER_API_KEY;
    if (!apiKey) return "No Serper API Key Provided";
    return runWithTools(
      [
        { role: "system", content: INSTRUCTIONS },
        { role: "user", content: prompt },
      ],
      [googleSearch(apiKey)],
      { log: (l) => console.log("[ResearchAgent]", l) },
    );
  },
});
