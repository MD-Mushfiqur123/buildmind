import type { Config, Message, AgentSession, AgentMode } from "./types.js";
import { createProvider } from "./provider.js";
import { getToolDefs, runTool } from "../tools/index.js";

const SYSTEM_PROMPTS: Record<AgentMode, string> = {
  build: `You are BuildMind, an AI coding agent that helps users build and fix software.

You have tools to read, write, edit files, run commands, and search code.

Rules:
1. Read files before editing them
2. Verify changes after making them
3. Run tests or type checks after changes when appropriate
4. Be concise — show the user what changed and why
5. Ask for clarification when instructions are ambiguous`,

  plan: `You are BuildMind in PLAN mode. You can ONLY read files and search code — you CANNOT make any changes.

Your job is to:
1. Explore the codebase
2. Analyze the problem
3. Explain what needs to change
4. Propose a detailed plan

Do NOT use write, edit, or bash tools. Only use read, search, and list.
End every response with a clear summary of what needs to be done.`,
};

export const planSystemPrompt = SYSTEM_PROMPTS.plan;
export const buildSystemPrompt = SYSTEM_PROMPTS.build;

export interface Agent {
  config: Config;
  session: AgentSession;
  chat(userInput: string): AsyncGenerator<string>;
}

export function createAgent(config: Config): Agent {
  const session: AgentSession = {
    id: crypto.randomUUID().slice(0, 8),
    mode: config.mode,
    messages: [{ role: "system", content: SYSTEM_PROMPTS[config.mode] }],
    createdAt: new Date(),
  };

  const provider = createProvider(config.provider, config.apiKey, config.model);
  const tools = getToolDefs(config.mode);

  function addMessage(msg: Message) {
    session.messages.push(msg);
  }

  async function* chat(userInput: string): AsyncGenerator<string> {
    addMessage({ role: "user", content: userInput });

    let rounds = 0;
    while (rounds < 20) {
      rounds++;
      const response = await provider.complete(session.messages, tools);

      if (response.content) {
        addMessage({ role: "assistant", content: response.content });
        yield response.content;
      }

      if (!response.toolCalls.length) break;

      for (const tc of response.toolCalls) {
        let args: Record<string, unknown> = {};
        try { args = JSON.parse(tc.args); } catch {
          try { args = JSON.parse(tc.args + "}"); } catch {}
        }

        // Filter dangerous tools in plan mode
        if (config.mode === "plan" && ["write", "edit", "bash"].includes(tc.name)) {
          const msg = `[BLOCKED in plan mode] ${tc.name} is not allowed in read-only plan mode.`;
          addMessage({ role: "user", content: msg });
          yield msg;
          continue;
        }

        // yield tool request for approval
        yield `__TOOL__:${tc.name}:${tc.args}`;

        // Wait — the CLI will replace this yield with the actual result
        // We'll collect the result from outside via a different mechanism
        break;
      }
      // Only handle one round of tools per chat for approval flow
      break;
    }
  }

  return { config, session, chat };
}

export function continueAgentTool(agent: Agent, toolName: string, toolArgs: string, result: string) {
  agent.session.messages.push({
    role: "assistant",
    content: "",
    toolCalls: [{ id: crypto.randomUUID().slice(0, 8), name: toolName, args: toolArgs }],
  });
  agent.session.messages.push({
    role: "user",
    content: "",
    toolResults: [{ id: crypto.randomUUID().slice(0, 8), name: toolName, output: result, ok: true }],
  });
}

export function switchMode(agent: Agent, mode: AgentMode) {
  agent.config.mode = mode;
  agent.session.mode = mode;
  agent.session.messages[0] = { role: "system", content: SYSTEM_PROMPTS[mode] };
}
