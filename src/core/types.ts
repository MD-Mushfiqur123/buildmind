export type AgentMode = "build" | "plan";

export interface Config {
  provider: string;
  model: string;
  apiKey: string;
  mode: AgentMode;
  autoApprove: boolean;
  cwd: string;
}

export interface Message {
  role: "system" | "user" | "assistant";
  content: string;
  toolCalls?: ToolCall[];
  toolResults?: ToolResult[];
}

export interface ToolCall {
  id: string;
  name: string;
  args: string;
}

export interface ToolResult {
  id: string;
  name: string;
  output: string;
  ok: boolean;
}

export interface ToolDef {
  name: string;
  description: string;
  dangerous: boolean;
  parameters: Record<string, unknown>;
}

export interface ProviderResponse {
  content: string;
  toolCalls: ToolCall[];
}

export interface AgentSession {
  id: string;
  mode: AgentMode;
  messages: Message[];
  createdAt: Date;
}
