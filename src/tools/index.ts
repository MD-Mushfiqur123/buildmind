import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { dirname } from "path";
import { execSync } from "child_process";
import { globbySync } from "globby";
import type { ToolDef } from "../core/types.js";

export interface Tool {
  def: ToolDef;
  run(args: Record<string, unknown>, cwd: string): string;
}

const toolList: Tool[] = [
  {
    def: {
      name: "read",
      description: "Read the contents of a file. Use this to inspect code, configs, docs, etc.",
      dangerous: false,
      parameters: {
        type: "object",
        properties: { path: { type: "string", description: "Path to the file relative to project root" } },
        required: ["path"],
      },
    },
    run(args, cwd) {
      try {
        return readFileSync(args.path as string, "utf-8").slice(0, 10000);
      } catch (e: any) {
        return `Error: ${e.message}`;
      }
    },
  },
  {
    def: {
      name: "write",
      description: "Create a new file or completely overwrite an existing file with new content.",
      dangerous: true,
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "File path relative to project root" },
          content: { type: "string", description: "Full file content" },
        },
        required: ["path", "content"],
      },
    },
    run(args, cwd) {
      try {
        const fullPath = args.path as string;
        mkdirSync(dirname(fullPath), { recursive: true });
        writeFileSync(fullPath, args.content as string, "utf-8");
        return `Wrote ${(args.content as string).length} bytes to ${fullPath}`;
      } catch (e: any) {
        return `Error: ${e.message}`;
      }
    },
  },
  {
    def: {
      name: "edit",
      description: "Make a targeted edit to an existing file by finding and replacing exact text. Use this for surgical changes without rewriting the entire file.",
      dangerous: true,
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "File path" },
          old: { type: "string", description: "Exact text to find (must match exactly)" },
          next: { type: "string", description: "Replacement text" },
        },
        required: ["path", "old", "next"],
      },
    },
    run(args, cwd) {
      try {
        const path = args.path as string;
        const old = args.old as string;
        const next = args.next as string;
        const content = readFileSync(path, "utf-8");
        const idx = content.indexOf(old);
        if (idx === -1) return `Error: Could not find the text to replace in ${path}`;
        const updated = content.slice(0, idx) + next + content.slice(idx + old.length);
        writeFileSync(path, updated, "utf-8");
        return `Edited ${path}`;
      } catch (e: any) {
        return `Error: ${e.message}`;
      }
    },
  },
  {
    def: {
      name: "bash",
      description: "Execute a shell command in the project directory. Use this to run tests, install dependencies, build, lint, or debug.",
      dangerous: true,
      parameters: {
        type: "object",
        properties: { command: { type: "string", description: "Shell command to run" } },
        required: ["command"],
      },
    },
    run(args, cwd) {
      try {
        const output = execSync(args.command as string, {
          cwd,
          encoding: "utf-8",
          timeout: 60000,
          maxBuffer: 5 * 1024 * 1024,
        });
        return output.slice(0, 3000) || "(no output)";
      } catch (e: any) {
        return `Error: ${e.message}\n${e.stdout || ""}\n${e.stderr || ""}`.slice(0, 3000);
      }
    },
  },
  {
    def: {
      name: "search",
      description: "Search for text patterns across files using regex. Good for finding function definitions, imports, usages, etc.",
      dangerous: false,
      parameters: {
        type: "object",
        properties: {
          pattern: { type: "string", description: "Regular expression to search for" },
          include: { type: "string", description: "File glob filter (e.g. *.ts, *.js)" },
        },
        required: ["pattern"],
      },
    },
    run(args, cwd) {
      try {
        const include = args.include ? `--include "${args.include}"` : "";
        const out = execSync(`rg -n --no-heading ${include} "${args.pattern}" .`, {
          cwd,
          encoding: "utf-8",
          timeout: 15000,
        });
        return out.slice(0, 3000) || "No matches found.";
      } catch {
        return "No matches found.";
      }
    },
  },
  {
    def: {
      name: "list",
      description: "List files in the project matching a glob pattern. Use this to explore project structure.",
      dangerous: false,
      parameters: {
        type: "object",
        properties: { pattern: { type: "string", description: "Glob pattern (e.g. **/*.ts, src/**/*)" } },
        required: ["pattern"],
      },
    },
    run(args, cwd) {
      try {
        const files = globbySync(args.pattern as string, { cwd, dot: true });
        return files.length ? files.join("\n") : "No files found.";
      } catch (e: any) {
        return `Error: ${e.message}`;
      }
    },
  },
];

export default toolList;

export function getToolDefs(mode: "build" | "plan"): ToolDef[] {
  if (mode === "plan") {
    return toolList.filter((t) => !t.def.dangerous).map((t) => t.def);
  }
  return toolList.map((t) => t.def);
}

export function runTool(name: string, args: Record<string, unknown>, cwd: string): string {
  const tool = toolList.find((t) => t.def.name === name);
  if (!tool) return `Error: Unknown tool "${name}"`;
  return tool.run(args, cwd);
}
