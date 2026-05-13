#!/usr/bin/env node
import { createInterface } from "readline";
import { Command } from "commander";
import chalk from "chalk";
import { createProvider, listProviders } from "../core/provider.js";
import { createAgent, continueAgentTool, switchMode } from "../core/agent.js";
import toolList, { runTool } from "../tools/index.js";
import type { Config, AgentMode } from "../core/types.js";

const PACKAGE = { version: "1.0.0", name: "buildmind" };

const prog = new Command();
prog
  .name("buildmind")
  .description("Open-source AI coding agent. Two modes, any provider, permission-first.")
  .version(PACKAGE.version)
  .argument("[prompt]", "Optional prompt to run and exit")
  .option("-p, --provider <name>", `Provider: ${listProviders().join(", ")}`, "openai")
  .option("-m, --model <name>", "Model name", "gpt-4o")
  .option("-k, --key <key>", "API key (or set OPENAI_API_KEY / ANTHROPIC_API_KEY / GOOGLE_API_KEY)")
  .option("-y, --yes", "Auto-approve all tools")
  .option("--plan", "Start in plan mode (read-only)")
  .action(main);

prog.parse();

async function main(prompt: string | undefined, opts: any) {
  const key = opts.key || process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY || process.env.GOOGLE_API_KEY || "";
  if (!key && opts.provider !== "ollama") {
    console.log(chalk.red(`\n  ✗ No API key found for ${opts.provider}`));
    console.log(chalk.dim(`  Set OPENAI_API_KEY, ANTHROPIC_API_KEY, or GOOGLE_API_KEY\n`));
    process.exit(1);
  }

  // Verify provider exists
  try { createProvider(opts.provider, "test", opts.model); } catch (e: any) {
    console.log(chalk.red(`\n  ✗ ${e.message}\n`));
    process.exit(1);
  }

  const config: Config = {
    provider: opts.provider,
    model: opts.model,
    apiKey: key,
    mode: opts.plan ? "plan" : "build",
    autoApprove: opts.yes || false,
    cwd: process.cwd(),
  };

  const agent = createAgent(config);

  // Header
  const modeColor = config.mode === "plan" ? chalk.blue : chalk.green;
  console.log(chalk.cyan(`\n  ╔══════════════════════════════════════╗`));
  console.log(chalk.cyan(`  ║ `) + chalk.bold(`BuildMind v${PACKAGE.version}`) + chalk.cyan(`            ║`));
  console.log(chalk.cyan(`  ║ `) + chalk.dim(`${config.provider}/${config.model}`) + chalk.cyan(`          ║`));
  console.log(chalk.cyan(`  ║ Mode: `) + modeColor.bold(config.mode.toUpperCase()) + chalk.cyan(`                ║`));
  console.log(chalk.cyan(`  ╚══════════════════════════════════════╝\n`));

  console.log(chalk.dim(`  Commands: /plan  /build  /exit  /clear\n`));

  if (prompt) {
    await handlePrompt(agent, prompt, config);
    return;
  }

  // Interactive loop
  while (true) {
    const modeLabel = config.mode === "plan" ? chalk.blue("plan") : chalk.green("build");
    const input = await ask(chalk.white(`  [${modeLabel}] `) + chalk.green("You > "));

    if (!input.trim()) continue;

    if (input.startsWith("/")) {
      if (["/exit", "/quit"].includes(input.toLowerCase())) break;
      if (input.toLowerCase() === "/clear") {
        agent.session.messages = agent.session.messages.slice(0, 1);
        console.log(chalk.dim("  Cleared conversation.\n"));
        continue;
      }
      if (input.toLowerCase() === "/plan") {
        switchMode(agent, "plan");
        console.log(chalk.blue("  Switched to PLAN mode (read-only)\n"));
        continue;
      }
      if (input.toLowerCase() === "/build") {
        switchMode(agent, "build");
        console.log(chalk.green("  Switched to BUILD mode (full access)\n"));
        continue;
      }
      console.log(chalk.yellow(`  Unknown command. Try: /plan, /build, /clear, /exit\n`));
      continue;
    }

    await handlePrompt(agent, input, config);
  }
}

async function handlePrompt(agent: any, input: string, config: Config) {
  process.stdout.write(chalk.yellow(`  ${config.provider} thinking...\n\n`));

  const gen = agent.chat(input);
  let fullResponse = "";

  for await (const chunk of gen) {
    if (chunk.startsWith("__TOOL__:")) {
      const parts = chunk.split(":");
      const toolName = parts[1];
      const toolArgs = parts.slice(2).join(":");
      const args = parseArgs(toolArgs);
      const tool = findTool(toolName);

      if (!tool) {
        console.log(chalk.red(`  Unknown tool: ${toolName}\n`));
        continue;
      }

      if (config.mode === "plan" && tool.def.dangerous) {
        console.log(chalk.red(`  ⛔ ${toolName} is blocked in plan mode\n`));
        continueAgentTool(agent, toolName, toolArgs, "BLOCKED: read-only mode");
        continue;
      }

      // Ask for approval
      if (!config.autoApprove) {
        const answer = await ask(chalk.yellow(`  Allow ${toolName}? (y/n/a/s): `));
        if (answer.toLowerCase() === "a") config.autoApprove = true;
        else if (answer.toLowerCase() === "s") {
          const result = runTool(toolName, args, config.cwd);
          const short = result.length > 500 ? result.slice(0, 500) + "..." : result;
          console.log(chalk.dim(`  ${short}\n`));
          continueAgentTool(agent, toolName, toolArgs, result);
          continue;
        }
        else if (answer.toLowerCase() !== "y") {
          console.log(chalk.dim("  Skipped.\n"));
          continueAgentTool(agent, toolName, toolArgs, "USER CANCELLED");
          continue;
        }
      }

      const result = runTool(toolName, args, config.cwd);
      const short = result.length > 500 ? result.slice(0, 500) + "..." : result;
      console.log(chalk.dim(`  ${short}\n`));
      continueAgentTool(agent, toolName, toolArgs, result);

      // Get follow-up from agent
      process.stdout.write(chalk.yellow(`  ${config.provider} processing result...\n\n`));
      for await (const nextChunk of agent.chat("")) {
        if (nextChunk.startsWith("__TOOL__:")) {
          // Nested tool - push back to handle
          const p2 = nextChunk.split(":");
          const n2 = p2[1];
          const a2 = p2.slice(2).join(":");
          const args2 = parseArgs(a2);
          const tool2 = findTool(n2);

          if (!config.autoApprove) {
            const ans2 = await ask(chalk.yellow(`  Allow ${n2}? (y/n/a): `));
            if (ans2.toLowerCase() === "a") config.autoApprove = true;
            else if (ans2.toLowerCase() !== "y") {
              continueAgentTool(agent, n2, a2, "USER CANCELLED");
              continue;
            }
          }

          const r2 = runTool(n2, args2, config.cwd);
          const short2 = r2.length > 500 ? r2.slice(0, 500) + "..." : r2;
          console.log(chalk.dim(`  ${short2}\n`));
          continueAgentTool(agent, n2, a2, r2);
          continue;
        }
        fullResponse += nextChunk;
        process.stdout.write(nextChunk);
      }
      if (fullResponse) console.log("\n");
      continue;
    }

    fullResponse += chunk;
    process.stdout.write(chunk);
  }

  if (fullResponse && !fullResponse.includes("__TOOL__")) {
    console.log("\n");
  }
}

function parseArgs(raw: string): Record<string, unknown> {
  try { return JSON.parse(raw); } catch { return {}; }
}

function findTool(name: string) {
  return toolList.find((t: any) => t.def.name === name);
}

function ask(q: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((r) => rl.question(q, (a) => { rl.close(); r(a); }));
}
