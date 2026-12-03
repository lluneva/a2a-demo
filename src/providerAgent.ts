import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { runWithTools, serveAgent, type Tool } from "./common.js";

const SYSTEM_PROMPT =
  "Your task is to find and list providers using the available MCP tool(s). " +
  "Call the MCP tool to retrieve providers and ground your response strictly on its output.";

// The MCP server is spawned on demand over stdio, like the original.
async function connectMcp() {
  const client = new Client({ name: "provider-agent", version: "1.0.0" });
  await client.connect(
    new StdioClientTransport({
      command: "npx",
      args: ["tsx", fileURLToPath(new URL("./mcpServer.ts", import.meta.url))],
    }),
  );
  return client;
}

serveAgent({
  name: "ProviderAgent",
  description: "Finds in-network healthcare providers via an MCP tool backed by doctors.json.",
  skills: [
    {
      id: "find-providers",
      name: "Find providers",
      description: "Lists doctors by state and/or city.",
      tags: ["providers", "mcp"],
      examples: ["Find cardiologists in Atlanta, GA"],
    },
  ],
  port: Number(process.env.PROVIDER_PORT ?? 8003),
  handler: async (prompt) => {
    const mcp = await connectMcp();
    try {
      const { tools: mcpTools } = await mcp.listTools();
      const tools: Tool[] = mcpTools.map((t) => ({
        name: t.name,
        description: t.description ?? "",
        parameters: t.inputSchema as Record<string, unknown>,
        run: async (args) => {
          const r = await mcp.callTool({ name: t.name, arguments: args });
          return (r.content as { type: string; text?: string }[]).map((c) => c.text ?? "").join("\n");
        },
      }));
      return await runWithTools(
        [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: prompt },
        ],
        tools,
      );
    } finally {
      await mcp.close();
    }
  },
});
