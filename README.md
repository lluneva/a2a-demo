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

### Web UI (recommended for trying it out)

Instead of the CLI, you can use a browser chat UI built with Vue (written as TSX components, bundled with esbuild — see [Web UI internals](#web-ui-internals)). It only talks to the Healthcare Concierge (`http://localhost:8001` by default) — the Concierge decides on its own whether to hand off to PolicyAgent/ProviderAgent/ResearchAgent, so make sure those are running too if you want full answers.

```bash
npm run ui
```

Then open [http://localhost:8000](http://localhost:8000) in your browser. The UI keeps the conversation's `contextId` so follow-up questions stay in the same conversation (matching the Concierge's per-context memory); use "New conversation" to reset it.

Each agent reply includes a collapsible **"Behind the scenes"** panel showing exactly which sub-agents the Concierge called, what task it sent each one, and what each one replied — so you can see the handoffs happening in real time instead of just the final answer.

### Development: auto-restart and live reload

All server scripts (`policy`, `provider`, `research`, `concierge`, `ui`) run via `tsx watch`, which restarts the process whenever any file it imports changes (including shared files like `src/common.ts`) — no need to manually stop/restart an agent after editing its code.

The web UI goes one step further: the browser polls a `/__health` endpoint and automatically reloads the page once it detects the server restarted (e.g. after editing `src/web/App.tsx`), so the browser always reflects the latest bundle.

### Web UI internals

The browser app lives in `src/web/` and is written as Vue components in TSX (`vue/jsx-runtime`, Composition API) rather than Vue templates:

- `src/web/App.tsx` — the chat UI component (message list, input, trace panel)
- `src/web/main.tsx` — mounts `App` onto `public/index.html`'s `#root`
- `src/web/types.ts` — shared `/api/chat` request/response types (used by both `webUi.ts` and `App.tsx`)

`src/webUi.ts` (the Express server) bundles `src/web/main.tsx` with `esbuild` at startup (`bundle: true, platform: "browser", jsx: "automatic", jsxImportSource: "vue"`) and serves the result at `/app.js` — no separate frontend build step or dev server is needed.

## Environment variables

| Variable | Default | Used by | Description |
|---|---|---|---|
| `LLM_API_KEY` / `OPENAI_API_KEY` | `missing` | all LLM-backed agents | API key for the OpenAI-compatible endpoint |
| `LLM_BASE_URL` | Gemini OpenAI-compatible endpoint | all LLM-backed agents | Base URL of the OpenAI-compatible API |
| `LLM_MODEL` | `gemini-3.5-flash-lite` | all LLM-backed agents | Model name to use |
| `SERPER_API_KEY` | _(none)_ | ResearchAgent | API key for Serper web search; without it ResearchAgent replies with "No Serper API Key Provided" |
| `PORT` | `8001` | Healthcare Concierge | Port the concierge agent listens on |
| `POLICY_PORT` | `8002` | PolicyAgent | Port PolicyAgent listens on |
| `PROVIDER_PORT` | `8003` | ProviderAgent | Port ProviderAgent listens on |
| `RESEARCH_PORT` | `8004` | ResearchAgent | Port ResearchAgent listens on |
| `POLICY_URL` | `http://localhost:8002` | Healthcare Concierge | Where to reach PolicyAgent |
| `PROVIDER_URL` | `http://localhost:8003` | Healthcare Concierge | Where to reach ProviderAgent |
| `RESEARCH_URL` | `http://localhost:8004` | Healthcare Concierge | Where to reach ResearchAgent |
| `UI_PORT` | `8000` | Web UI | Port the web chat UI listens on |
| `CONCIERGE_URL` | `http://localhost:8001` | Web UI | Where the web chat UI reaches the Healthcare Concierge |

## Scripts

| Script | Description |
|---|---|
| `npm run concierge` | Start the Healthcare Concierge orchestrator agent (watch mode) |
| `npm run policy` | Start PolicyAgent (watch mode) |
| `npm run provider` | Start ProviderAgent (watch mode) |
| `npm run research` | Start ResearchAgent (watch mode) |
| `npm run ui` | Start the browser chat UI (watch mode; talks to the Concierge only) |
| `npm run client -- <url> <prompt>` | Send a prompt to any running agent via A2A |
| `npm run typecheck` | Type-check the project with `tsc` |

## Project layout

```
data/
  2026AnthemgHIPSBC.pdf   # sample insurance benefits summary consulted by PolicyAgent
  doctors.json            # sample provider directory served via MCP by ProviderAgent
public/                   # static assets served by webUi.ts
  index.html              # HTML shell (mounts the Vue app, polls /__health for live reload)
  style.css               # chat UI styles
src/
  client.ts               # CLI A2A client
  common.ts               # shared LLM/A2A/MCP helpers
  healthcareAgent.ts       # Healthcare Concierge orchestrator agent
  policyAgent.ts           # PolicyAgent (reads the plan PDF)
  providerAgent.ts         # ProviderAgent (queries doctors.json via MCP)
  researchAgent.ts         # ResearchAgent (web search via Serper)
  mcpServer.ts             # MCP stdio server exposing the list_doctors tool
  webUi.ts                 # Express server: bundles and serves the Vue UI, proxies /api/chat to the Concierge
  web/
    App.tsx                # Chat UI component (Vue + TSX)
    main.tsx               # Mounts App onto #root
    types.ts               # Shared /api/chat request/response types
    vue-jsx.d.ts            # Type augmentation for Vue JSX children (see comments in file)
```
