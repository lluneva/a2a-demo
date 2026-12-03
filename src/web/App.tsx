import { defineComponent, nextTick, onMounted, ref } from "vue";
import type { ChatErrorBody, ChatResponseBody, HandoffTrace } from "./types.js";

interface TraceStep {
  agent: string;
  input: string;
  output: string;
}

type MessageRole = "user" | "agent" | "error";

interface ChatMessage {
  role: MessageRole;
  text: string;
  trace?: TraceStep[];
  traceOpen?: boolean;
}

function agentNameOf(toolName: string): string {
  const prefix = "handoff_to_";
  return toolName.startsWith(prefix) ? toolName.slice(prefix.length) : toolName;
}

function traceOf(handoffs: HandoffTrace[] | undefined): TraceStep[] {
  if (!handoffs?.length) return [];
  return handoffs.map((h) => ({
    agent: agentNameOf(h.name),
    input: typeof h.args === "object" && h.args && "task" in h.args ? String((h.args as { task: unknown }).task) : "",
    output: h.output,
  }));
}

export default defineComponent({
  name: "App",
  setup() {
    const messages = ref<ChatMessage[]>([]);
    const input = ref("");
    const contextId = ref("");
    const sending = ref(false);
    const logEl = ref<HTMLDivElement>();
    const inputEl = ref<HTMLInputElement>();

    function scrollToBottom() {
      nextTick(() => {
        if (logEl.value) logEl.value.scrollTop = logEl.value.scrollHeight;
      });
    }

    function newConversation() {
      contextId.value = "";
      messages.value = [];
    }

    function toggleTrace(message: ChatMessage) {
      message.traceOpen = !message.traceOpen;
    }

    async function send(e: Event) {
      e.preventDefault();
      const text = input.value.trim();
      if (!text || sending.value) return;

      messages.value.push({ role: "user", text });
      input.value = "";
      sending.value = true;
      scrollToBottom();

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: text, contextId: contextId.value }),
        });
        const data: ChatResponseBody | ChatErrorBody = await res.json();
        if (!res.ok) throw new Error("error" in data ? data.error : "Request failed");

        contextId.value = (data as ChatResponseBody).contextId || contextId.value;
        messages.value.push({
          role: "agent",
          text: (data as ChatResponseBody).reply,
          trace: traceOf((data as ChatResponseBody).handoffs),
          traceOpen: true,
        });
      } catch (err) {
        messages.value.push({ role: "error", text: "Error: " + (err instanceof Error ? err.message : String(err)) });
      } finally {
        sending.value = false;
        scrollToBottom();
        nextTick(() => inputEl.value?.focus());
      }
    }

    onMounted(() => inputEl.value?.focus());

    return () => (
      <div class="app">
        <header>
          <div>
            <h1>Healthcare Concierge</h1>
            <p>Ask about coverage, providers, symptoms — delegation to other agents happens automatically.</p>
          </div>
          <button class="new-chat" type="button" onClick={newConversation}>
            New conversation
          </button>
        </header>
        <div class="log" ref={logEl}>
          {messages.value.map((m, i) => (
            <div key={i} class={["turn", m.role === "user" ? "user" : "agent"]}>
              <div class={["msg", m.role]}>{m.text}</div>
              {m.trace && m.trace.length > 0 && (
                <div class="trace">
                  <button type="button" class="trace-toggle" onClick={() => toggleTrace(m)}>
                    {m.traceOpen ? "\u25bc" : "\u25b6"} Behind the scenes: {m.trace.length} agent call
                    {m.trace.length > 1 ? "s" : ""}
                  </button>
                  {m.traceOpen && (
                    <div class="trace-steps">
                      {m.trace.map((step, j) => (
                        <div key={j} class="trace-step">
                          <div>
                            <span class="trace-agent">{step.agent}</span>
                          </div>
                          <div class="trace-label">Input:</div>
                          <div class="trace-text">{step.input}</div>
                          <div class="trace-label">Output:</div>
                          <div class="trace-text">{step.output}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
          {sending.value && <div class="msg pending">Thinking…</div>}
        </div>
        <form onSubmit={send}>
          <input
            ref={inputEl}
            class="input"
            type="text"
            placeholder="Ask a question…"
            autocomplete="off"
            disabled={sending.value}
            value={input.value}
            onInput={(e: Event) => (input.value = (e.target as HTMLInputElement).value)}
          />
          <button class="send" type="submit" disabled={sending.value || !input.value.trim()}>
            Send
          </button>
        </form>
      </div>
    );
  },
});
