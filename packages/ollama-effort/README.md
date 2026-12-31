# opencode-ollama-effort

> **Not built by the OpenCode team and not affiliated with them in any way.**
> This is a community plugin for [OpenCode](https://opencode.ai).

Surfaces **Ollama reasoning (thinking) effort levels** as OpenCode model
variants — discovered live from the server, with no per-model config.

## The problem

OpenCode's built-in `ollama` provider discovers models from the Ollama server,
but the effort levels the server advertises (`thinking.values` in
`POST /api/show`) never reach the model picker — so local models show no effort
levels (`#low`, `#high`, …) even when the models and server fully support them.

## What this plugin does

At startup (and every 60 seconds thereafter) it lists models via
`GET /api/tags` and reads each model's `thinking` metadata via
`POST /api/show`, mapping the reported levels onto OpenCode variants:

| Ollama `thinking.values` entry                                      | OpenCode variant | Request sent                 |
| ------------------------------------------------------------------- | ---------------- | ---------------------------- |
| `false` / `"off"`                                                   | `#none`          | `reasoningEffort: "none"`    |
| `"low"` / `"medium"` / `"high"` / `"xhigh"` / `"minimal"` / `"max"` | same name        | `reasoningEffort: "<level>"` |

The mapping is **per model and fully dynamic**: a model that reports
`["low", "medium", "high", "xhigh"]` gets exactly those variants (no `#none`
— it always reasons); a model reporting `[false, "off", "low", "high", "xhigh"]`
gets `#none` plus the levels. Add or remove a model in Ollama and OpenCode
follows within one refresh interval — no restart, no config edits. Unknown
values (including bare `true`, which enables thinking without naming a level)
are ignored, so the plugin degrades safely as the server's vocabulary changes.

## Install

Add the package to `plugins` in `~/.config/opencode/opencode.json` (or a
project `opencode.json`):

```jsonc
{
  "plugins": ["opencode-ollama-effort"],
}
```

OpenCode installs npm plugins automatically at startup. From a git checkout,
point OpenCode at this package directory instead:

```jsonc
{
  "plugins": ["./packages/ollama-effort"],
}
```

## Requirements

- OpenCode 2.6.x (uses the v2 plugin API: `ctx.model.transform`)
- An Ollama server with its API listening (default `http://127.0.0.1:11434`)

## Connecting to the right server

The plugin resolves the server origin in this order:

1. `OLLAMA_BASE_URL` environment variable (e.g. `http://127.0.0.1:5678`, with or
   without a `/v1` suffix)
2. The configured `ollama` provider's `settings.baseURL` in your OpenCode config
3. Default: `http://127.0.0.1:11434` (Ollama's documented port)

Set `OLLAMA_EFFORT_REFRESH_MS` to change the 60s re-sync interval. If your
server requires authentication, set `OLLAMA_API_KEY` and the plugin sends it as
a bearer token to the native API.

## Usage

Select a model in the OpenCode model picker — effort variants appear alongside
it — or reference one directly:

```
ollama/muse-glimmer-1.5:latest#xhigh
ollama/qwen4:35b-a3b-dflash2-nvfp4#none
```

## How it works

The plugin registers a model transform via `ctx.model.transform` and sets
`draft.variants` for each `ollama` model from the server's live metadata. Each
variant carries `settings.reasoningEffort`, which OpenCode's OpenAI-compatible
layer sends as `reasoning_effort` in chat completion requests. `/api/show` is
only re-fetched when a model's digest changes. If the server is down, the
plugin logs once and keeps retrying; variants from the last successful sync
remain available.

## Development

From the repo root:

```sh
npm install
npm run check        # format:check + lint + typecheck
npm pack --dry-run --workspace=opencode-ollama-effort
```

Formatting and linting are configured at the repo root (Prettier + ESLint);
a Husky pre-commit hook formats and lints staged files via lint-staged.

The plugin source is plain TypeScript loaded directly by OpenCode's Bun runtime;
`@opencode/plugin` provides the authoring types.

## License

MIT
