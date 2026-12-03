# a2a-client-demo

A multi-agent healthcare concierge demo built on the [A2A (Agent-to-Agent) protocol](https://github.com/a2aproject/a2a-js). A set of small Node.js/TypeScript agents expose themselves over A2A, call an OpenAI-compatible LLM, and hand off tasks to one another (and to an MCP tool server) to answer questions about insurance coverage, in-network providers, and medical research.

## Architecture

```
                      ┌────────────────────────┐
  client.ts  ───────▶ │  Healthcare Concierge   │  (port 8001)
 (CLI prompt)         │  orchestrator agent     │
                      └───────────┬─────────────┘
                 handoff_to_*     │     handoff_to_*
            ┌──────────────────┬─┴───────────────────┐
            ▼                  ▼                      ▼
   ┌─────────────────┐ ┌──────────────────┐  ┌────────────────────┐
   │  PolicyAgent      │ │  ResearchAgent    │  │  ProviderAgent      │
   │  (port 8002)      │ │  (port 8004)      │  │  (port 8003)        │
   │  reads the plan   │ │  web search via   │  │  calls an MCP tool  │
   │  PDF with         │ │  Serper API       │  │  server (stdio) to  │
   │  pdf-parse        │ │                   │  │  query doctors.json │
   └─────────────────┘ └──────────────────┘  └──────────┬──────────┘
                                                          ▼
                                                 ┌──────────────────┐
                                                 │   mcpServer.ts    │
                                                 │  (list_doctors)   │
                                                 └──────────────────┘
```

- **Healthcare Concierge** (`src/healthcareAgent.ts`) — the entry-point agent. It talks to the user, decides when to delegate, and calls the other agents over A2A using `handoff_to_*` tools.
- **PolicyAgent** (`src/policyAgent.ts`) — answers coverage questions by extracting text from the bundled benefits summary PDF ([data/2026AnthemgHIPSBC.pdf](data/2026AnthemgHIPSBC.pdf)) and passing it to the LLM as context.
- **ResearchAgent** (`src/researchAgent.ts`) — answers symptom/condition/treatment questions using live web search via the [Serper](https://serper.dev/) Google Search API.
- **ProviderAgent** (`src/providerAgent.ts`) — finds in-network doctors by city/state. It spawns an MCP server over stdio (`src/mcpServer.ts`) and calls its `list_doctors` tool, which reads [data/doctors.json](data/doctors.json).
- **client.ts** (`src/client.ts`) — a minimal CLI client that fetches an agent's `agent-card.json`, sends it a message over A2A, and prints the reply.
- **common.ts** (`src/common.ts`) — shared helpers: the LLM client, A2A message helpers, `serveAgent` (spins up an Express server exposing an agent over A2A), `askAgent` (calls another agent over A2A), and `runWithTools` (a minimal OpenAI tool-calling loop).

## Prerequisites

- Node.js 20+
- An OpenAI-compatible LLM API key (defaults to Google Gemini's OpenAI-compatible endpoint)
- A [Serper](https://serper.dev/) API key (optional — only needed for `ResearchAgent` web search)

## Setup

```bash
npm install
```

Copy [.env.example](.env.example) to `.env` and fill in your values (see [Environment variables](#environment-variables) below):

```bash
cp .env.example .env
```

```env
LLM_API_KEY=your-gemini-or-openai-key
SERPER_API_KEY=your-serper-key   # optional, enables ResearchAgent web search
```

`.env` is loaded automatically at startup (via `dotenv`, imported in `src/common.ts`) and is gitignored, so there's no need to `export` anything manually.

## Running the demo

Each agent runs as its own process. Open separate terminals (or background them) and start the agents you need:

```bash
npm run policy       # PolicyAgent      -> http://localhost:8002
npm run research      # ResearchAgent    -> http://localhost:8004
npm run provider      # ProviderAgent    -> http://localhost:8003
npm run concierge     # Healthcare Concierge -> http://localhost:8001
```

Then send it a message with the CLI client:

```bash
npm run client -- http://localhost:8001 "Is a cardiologist visit covered, and who can I see in Atlanta?"
```

`client.ts` takes the agent URL as the first argument and the prompt as the second (both optional — they default to `http://localhost:41241` and `"Hello, agent!"`).

You can also talk to any individual agent directly by pointing the client at its port, e.g.:

```bash
npm run client -- http://localhost:8002 "What is my deductible?"
npm run client -- http://localhost:8003 "Find cardiologists in Atlanta, GA"
```

## Environment variables

| Variable | Default | Used by | Description |
|---|---|---|---|
| `LLM_API_KEY` / `OPENAI_API_KEY` | `missing` | all LLM-backed agents | API key for the OpenAI-compatible endpoint |
| `LLM_BASE_URL` | Gemini OpenAI-compatible endpoint | all LLM-backed agents | Base URL of the OpenAI-compatible API |
| `LLM_MODEL` | `gemini-2.5-flash-lite` | all LLM-backed agents | Model name to use |
| `SERPER_API_KEY` | _(none)_ | ResearchAgent | API key for Serper web search; without it ResearchAgent replies with "No Serper API Key Provided" |
| `PORT` | `8001` | Healthcare Concierge | Port the concierge agent listens on |
| `POLICY_PORT` | `8002` | PolicyAgent | Port PolicyAgent listens on |
| `PROVIDER_PORT` | `8003` | ProviderAgent | Port ProviderAgent listens on |
| `RESEARCH_PORT` | `8004` | ResearchAgent | Port ResearchAgent listens on |
| `POLICY_URL` | `http://localhost:8002` | Healthcare Concierge | Where to reach PolicyAgent |
| `PROVIDER_URL` | `http://localhost:8003` | Healthcare Concierge | Where to reach ProviderAgent |
| `RESEARCH_URL` | `http://localhost:8004` | Healthcare Concierge | Where to reach ResearchAgent |

## Scripts

| Script | Description |
|---|---|
| `npm run concierge` | Start the Healthcare Concierge orchestrator agent |
| `npm run policy` | Start PolicyAgent |
| `npm run provider` | Start ProviderAgent |
| `npm run research` | Start ResearchAgent |
| `npm run client -- <url> <prompt>` | Send a prompt to any running agent via A2A |
| `npm run typecheck` | Type-check the project with `tsc` |

## Project layout

```
data/
  2026AnthemgHIPSBC.pdf   # sample insurance benefits summary consulted by PolicyAgent
  doctors.json            # sample provider directory served via MCP by ProviderAgent
src/
  client.ts               # CLI A2A client
  common.ts               # shared LLM/A2A/MCP helpers
  healthcareAgent.ts       # Healthcare Concierge orchestrator agent
  policyAgent.ts           # PolicyAgent (reads the plan PDF)
  providerAgent.ts         # ProviderAgent (queries doctors.json via MCP)
  researchAgent.ts         # ResearchAgent (web search via Serper)
  mcpServer.ts             # MCP stdio server exposing the list_doctors tool
```
