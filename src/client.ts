import { randomUUID } from "node:crypto";
import { ClientFactory } from "@a2a-js/sdk/client";
import { Role } from "@a2a-js/sdk";

const AGENT_URL = process.argv[2] ?? "http://localhost:41241";
const PROMPT = process.argv[3] ?? "Hello, agent!";

async function main() {
  // Fetches /.well-known/agent-card.json and picks a transport
  const client = await new ClientFactory().createFromUrl(AGENT_URL);

  const result = await client.sendMessage({
    tenant: "",
    configuration: undefined,
    metadata: undefined,
    message: {
      messageId: randomUUID(),
      contextId: "",
      taskId: "",
      role: Role.ROLE_USER,
      parts: [
        { content: { $case: "text", value: PROMPT }, metadata: undefined, filename: "", mediaType: "text/plain" },
      ],
      metadata: undefined,
      extensions: [],
      referenceTaskIds: [],
    },
  });

  // The agent replies with either a Message or a Task
  if ("parts" in result) {
    for (const p of result.parts) {
      if (p.content?.$case === "text") console.log(p.content.value);
    }
  } else {
    console.log("Task", result.id, "state:", result.status?.state);
    for (const a of result.artifacts) {
      for (const p of a.parts) {
        if (p.content?.$case === "text") console.log(p.content.value);
      }
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
