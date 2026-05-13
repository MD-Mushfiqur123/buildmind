# BuildMind

**Open-source AI coding agent. Two modes, any provider, permission-first.**

```
npx buildmind "add tests for the auth module"
```

BuildMind is the **un-Claude Code** — an open-source AI coding agent that works with any provider, doesn't lock you in, and respects your control.

---

## Features

- **Two modes** — `build` (full access) / `plan` (read-only analysis)
- **Any provider** — OpenAI, Anthropic Claude, Google Gemini, local Ollama
- **Per-step approval** — review every file edit and command
- **Smart defaults** — works out of the box
- **Client/server architecture** — desktop app & TUI share the same core
- **Minimal dependencies** — just TypeScript and a few libraries

## Quick Start

```bash
npx buildmind "explain the project structure"
```

This starts in `build` mode with OpenAI (default). Set your API key:

```bash
export OPENAI_API_KEY=sk-...
```

## Install

```bash
# Run instantly (no install)
npx buildmind

# Install globally
npm install -g buildmind

# Or from source
git clone https://github.com/MD-Mushfiqur123/buildmind.git
cd buildmind
npm install && npm run build
```

## Modes

### Build Mode (default)

Full access. The agent can read, write, edit files, and run commands:

```bash
npx buildmind "refactor the API routes to use middleware"
```

### Plan Mode (read-only)

Only reads and searches — no changes allowed. Use this to explore and plan:

```bash
npx buildmind --plan "how is authentication implemented?"
```

Switch between modes interactively with `/plan` and `/build`.

## Providers

| Provider | Env Variable | Default Model | Example |
|----------|-------------|---------------|---------|
| OpenAI | `OPENAI_API_KEY` | `gpt-4o` | `--provider openai --model gpt-4o` |
| Anthropic | `ANTHROPIC_API_KEY` | `claude-sonnet-4-20250514` | `--provider anthropic` |
| Google | `GOOGLE_API_KEY` | `gemini-2.0-flash` | `--provider google` |
| Ollama | none | `codellama` | `--provider ollama` |

```bash
# Anthropic Claude
export ANTHROPIC_API_KEY=sk-ant-...
npx buildmind --provider anthropic

# Local model (Ollama)
npx buildmind --provider ollama --model llama3.2

# Google Gemini
export GOOGLE_API_KEY=...
npx buildmind --provider google --model gemini-2.0-flash
```

## Commands

While in the interactive shell:

| Command | What it does |
|---------|-------------|
| `/plan` | Switch to plan mode (read-only) |
| `/build` | Switch to build mode (full access) |
| `/clear` | Clear conversation history |
| `/exit` | Quit |

## Approval Options

When the agent wants to use a tool, you'll see:

```
  Allow read? (y/n/a/s):
```

- `y` — approve this one
- `n` — skip
- `a` — approve all (auto-pilot)
- `s` — skip and show the result anyway

## Tools

| Tool | Mode | What it does |
|------|------|-------------|
| `read` | both | Read file contents |
| `search` | both | Search code with regex |
| `list` | both | List files by pattern |
| `write` | build | Create/overwrite files |
| `edit` | build | Replace text in files |
| `bash` | build | Run shell commands |

## Architecture

```
src/
├── core/
│   ├── types.ts      # Shared types
│   ├── agent.ts      # Agent loop and session management
│   └── provider.ts   # AI provider integrations
├── tools/
│   └── index.ts      # File system and shell tools
├── cli/
│   └── index.ts      # Terminal UI
└── server/
    └── index.ts      # HTTP server (for desktop app)
```

The core (`src/core/`) has zero terminal dependencies. It works with any frontend: CLI, desktop app, web, or API server.

## Configuration

Sensible defaults for every option:

```bash
# Auto-approve all actions (use with caution)
npx buildmind -y "update all dependencies"

# Specify working directory
npx buildmind "explain this"  # runs in current dir

# Custom model
npx buildmind --provider openai --model gpt-4o-mini
```

## License

MIT — build whatever you want.
