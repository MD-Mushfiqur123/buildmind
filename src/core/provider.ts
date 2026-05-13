import type { Message, ToolDef, ToolCall, ProviderResponse } from "./types.js";

export interface Provider {
  readonly name: string;
  complete(messages: Message[], tools: ToolDef[]): Promise<ProviderResponse>;
}

const PROVIDERS: Record<string, new (key: string, model: string) => Provider> = {};

export function registerProvider(name: string, ctor: new (key: string, model: string) => Provider) {
  PROVIDERS[name] = ctor;
}

export function createProvider(name: string, key: string, model: string): Provider {
  const Ctor = PROVIDERS[name];
  if (!Ctor) throw new Error(`Unknown provider "${name}". Available: ${Object.keys(PROVIDERS).join(", ")}`);
  return new Ctor(key, model);
}

export function listProviders(): string[] {
  return Object.keys(PROVIDERS);
}

// ── OpenAI ────────────────────────────────────────────────────────
registerProvider("openai", class implements Provider {
  readonly name = "openai";
  constructor(private key: string, private model: string) {}

  async complete(messages: Message[], tools: ToolDef[]) {
    const body: any = {
      model: this.model,
      messages: messages.map((m) => {
        const msg: any = { role: m.role, content: m.content };
        if (m.toolCalls?.length) {
          msg.tool_calls = m.toolCalls.map((tc) => ({
            id: tc.id,
            type: "function",
            function: { name: tc.name, arguments: tc.args },
          }));
        }
        if (m.toolResults?.length) {
          msg.role = "tool";
          m.toolResults.forEach((tr) => {
            msg.content = JSON.stringify({ tool: tr.name, result: tr.output });
          });
        }
        return msg;
      }),
      tools: tools.map((t) => ({
        type: "function",
        function: { name: t.name, description: t.description, parameters: t.parameters },
      })),
    };

    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.key}` },
      body: JSON.stringify(body),
    });
    const data = await res.json() as any;
    if (!res.ok) throw new Error(`OpenAI ${res.status}: ${data.error?.message || "unknown"}`);
    return {
      content: data.choices?.[0]?.message?.content || "",
      toolCalls: (data.choices?.[0]?.message?.tool_calls || []).map((tc: any) => ({
        id: tc.id,
        name: tc.function.name,
        args: tc.function.arguments,
      })),
    };
  }
});

// ── Anthropic ─────────────────────────────────────────────────────
registerProvider("anthropic", class implements Provider {
  readonly name = "anthropic";
  constructor(private key: string, private model: string) {}

  async complete(messages: Message[], tools: ToolDef[]) {
    const system = messages.find((m) => m.role === "system")?.content || "";
    const other = messages.filter((m) => m.role !== "system");

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": this.key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: 8192,
        system,
        messages: other.map((m) => {
          if (m.toolResults?.length) {
            return {
              role: "user",
              content: m.toolResults.map((tr) => ({
                type: "tool_result",
                tool_use_id: tr.id,
                content: tr.output,
              })),
            };
          }
          if (m.toolCalls?.length) {
            return {
              role: "assistant",
              content: m.toolCalls.map((tc) => ({
                type: "tool_use",
                id: tc.id,
                name: tc.name,
                input: JSON.parse(tc.args),
              })),
            };
          }
          return { role: m.role, content: m.content };
        }),
        tools: tools.map((t) => ({
          name: t.name,
          description: t.description,
          input_schema: t.parameters,
        })),
      }),
    });
    const data = await res.json() as any;
    if (!res.ok) throw new Error(`Anthropic ${res.status}: ${data.error?.message || "unknown"}`);
    const text = (data.content || []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
    const toolCalls: ToolCall[] = (data.content || []).filter((b: any) => b.type === "tool_use").map((b: any) => ({
      id: b.id,
      name: b.name,
      args: JSON.stringify(b.input || {}),
    }));
    return { content: text, toolCalls };
  }
});

// ── Google Gemini ─────────────────────────────────────────────────
registerProvider("google", class implements Provider {
  readonly name = "google";
  constructor(private key: string, private model: string) {}

  async complete(messages: Message[], tools: ToolDef[]) {
    const parts: any[] = [];
    for (const m of messages) {
      if (m.role === "system") {
        parts.unshift({ text: m.content });
      } else if (m.toolResults?.length) {
        for (const tr of m.toolResults) {
          parts.push({ text: `[${tr.name} result]\n${tr.output}` });
        }
      } else {
        parts.push({ text: m.content });
      }
    }

    const body: any = {
      contents: [{ parts }],
      tools: tools.map((t) => ({
        functionDeclarations: [{
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        }],
      })),
    };

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${this.key}`,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    );
    const data = await res.json() as any;
    if (!res.ok) throw new Error(`Google ${res.status}: ${data.error?.message || "unknown"}`);

    const candidate = data.candidates?.[0];
    const fc = candidate?.content?.parts?.[0]?.functionCall;
    return {
      content: candidate?.content?.parts?.filter((p: any) => p.text).map((p: any) => p.text).join("") || "",
      toolCalls: fc ? [{ id: fc.name, name: fc.name, args: JSON.stringify(fc.args || {}) }] : [],
    };
  }
});

// ── Ollama (local) ────────────────────────────────────────────────
registerProvider("ollama", class implements Provider {
  readonly name = "ollama";
  constructor(private key: string, private model: string) {}

  async complete(messages: Message[], tools: ToolDef[]) {
    const res = await fetch("http://localhost:11434/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.model,
        stream: false,
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
        tools: tools.map((t) => ({
          type: "function",
          function: { name: t.name, description: t.description, parameters: t.parameters },
        })),
      }),
    });
    const data = await res.json() as any;
    if (!res.ok) throw new Error(`Ollama: ${data.error || "connection failed"}`);
    return {
      content: data.message?.content || "",
      toolCalls: (data.message?.tool_calls || []).map((tc: any) => ({
        id: tc.function.name,
        name: tc.function.name,
        args: JSON.stringify(tc.function.arguments || {}),
      })),
    };
  }
});
