import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

interface Doctor {
  address: { state: string; city: string };
  [key: string]: unknown;
}

const doctors: Doctor[] = JSON.parse(
  readFileSync(new URL("../data/doctors.json", import.meta.url), "utf8"),
);

const server = new McpServer({ name: "doctorserver", version: "1.0.0" });

server.registerTool(
  "list_doctors",
  {
    description:
      "Returns a list of doctors practicing in a specific location. The search is case-insensitive.",
    inputSchema: {
      state: z.string().optional().describe('Two-letter state code, e.g. "CA"'),
      city: z.string().optional().describe('City or town, e.g. "Boston"'),
    },
  },
  async ({ state, city }) => {
    const result =
      !state && !city
        ? [{ error: "Please provide a state or a city." }]
        : doctors.filter(
            (d) =>
              (!state || d.address.state.toLowerCase() === state.trim().toLowerCase()) &&
              (!city || d.address.city.toLowerCase() === city.trim().toLowerCase()),
          );
    return { content: [{ type: "text", text: JSON.stringify(result) }] };
  },
);

await server.connect(new StdioServerTransport());
