import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import "dotenv/config";
import * as esbuild from "esbuild";
import express from "express";
import { ClientFactory } from "@a2a-js/sdk/client";
import { Role, type Message, type Task } from "@a2a-js/sdk";
import type { ChatRequestBody, ChatResponseBody, HandoffTrace } from "./web/types.js";

// The UI only ever talks to the Healthcare Concierge; the Concierge decides
// on its own whether to hand off to PolicyAgent/ProviderAgent/ResearchAgent.
const CONCIERGE_URL = process.env.CONCIERGE_URL ?? "http://localhost:8001";
const UI_PORT = Number(process.env.UI_PORT ?? 8000);

function replyTextOf(result: Message | Task): string {
  if ("parts" in result) {
    return result.parts.map((p) => (p.content?.$case === "text" ? p.content.value : "")).join("");
  }
  const parts = result.artifacts.flatMap((a) => a.parts);
  const text = parts.map((p) => (p.content?.$case === "text" ? p.content.value : "")).join("");
  return text || "(task " + result.id + " \u2014 state: " + result.status?.state + ")";
}

function handoffsOf(result: Message | Task): HandoffTrace[] | undefined {
  const metadata = "parts" in result ? result.metadata : result.status?.message?.metadata;
  return Array.isArray(metadata?.handoffs) ? (metadata.handoffs as HandoffTrace[]) : undefined;
}

// Bundle the browser Vue (TSX) app once at startup. esbuild resolves Vue's
// JSX runtime (vue/jsx-runtime) and the runtime-only ESM build for the browser.
async function buildClientBundle(): Promise<string> {
  const entry = fileURLToPath(new URL("./web/main.tsx", import.meta.url));
  const result = await esbuild.build({
    entryPoints: [entry],
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2020",
    jsx: "automatic",
    jsxImportSource: "vue",
    sourcemap: "inline",
    write: false,
    // Compile-time feature flags Vue's esm-bundler build expects from the
    // bundler (https://link.vuejs.org/feature-flags). The UI only uses the
    // Composition API, so the Options API can be tree-shaken out.
    define: {
      __VUE_OPTIONS_API__: "false",
      __VUE_PROD_DEVTOOLS__: "false",
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: "false",
    },
  });
  return result.outputFiles[0].text;
}

const appJs = await buildClientBundle();
// Unique per process start; the browser polls this to detect that `tsx
// watch` restarted the server (e.g. after editing App.tsx/common.ts) and
// reloads itself, so the UI always reflects the latest code.
const BUILD_ID = randomUUID();

const app = express();
app.use(express.json());

const publicDir = fileURLToPath(new URL("../public/", import.meta.url));
app.use(express.static(publicDir));

app.get("/app.js", (_req, res) => {
  res.type("application/javascript").send(appJs);
});

app.get("/__health", (_req, res) => {
  res.json({ buildId: BUILD_ID });
});

app.post("/api/chat", async (req, res) => {
  const { message, contextId } = req.body as Partial<ChatRequestBody>;
  if (typeof message !== "string" || !message.trim()) {
    res.status(400).json({ error: "message is required" });
    return;
  }
  try {
    const client = await new ClientFactory().createFromUrl(CONCIERGE_URL);
    const result = await client.sendMessage({
      tenant: "",
      configuration: undefined,
      metadata: undefined,
      message: {
        messageId: randomUUID(),
        contextId: typeof contextId === "string" ? contextId : "",
        taskId: "",
        role: Role.ROLE_USER,
        parts: [
          { content: { $case: "text", value: message }, metadata: undefined, filename: "", mediaType: "text/plain" },
        ],
        metadata: undefined,
        extensions: [],
        referenceTaskIds: [],
      },
    });
    const body: ChatResponseBody = {
      reply: replyTextOf(result),
      contextId: result.contextId,
      handoffs: handoffsOf(result),
    };
    res.json(body);
  } catch (err) {
    console.error("[WebUI]", err);
    res.status(502).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.listen(UI_PORT, () => {
  console.log("[WebUI] http://localhost:" + UI_PORT + "  (talking to Concierge at " + CONCIERGE_URL + ")");
});
