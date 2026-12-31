# opencode-lmstudio-effort

> **Not built by the OpenCode team and not affiliated with them in any way.**
> This is a community plugin for [OpenCode](https://opencode.ai).

Surfaces **LM Studio / LM Studio Bionic reasoning effort levels** as OpenCode
model variants — discovered live from the server, with no per-model config.

## The problem

OpenCode's built-in `lmstudio` provider discovers models from the LM Studio
server, but the reasoning effort options the server advertises
(`capabilities.reasoning.allowed_options` in `GET /api/v1/models`) never reach
the model picker — so local models show no effort levels (`#low`, `#high`, …)
even when the models and server fully support them.

## What this plugin does

At startup (and every 60 seconds thereafter) it reads the server's native model
list and maps each chat model's allowed reasoning options onto OpenCode variants:

| LM Studio native option                         | OpenCode variant | Request body sent                   |
| ----------------------------------------------- | ---------------- | ----------------------------------- |
| `off`                                           | `#none`          | `{ "reasoning_effort": "none" }`    |
| `low` / `medium` / `high` / `xhigh` / `minimal` | same name        | `{ "reasoning_effort": "<level>" }` |

The mapping is **per model and fully dynamic**: a model whose server entry only
offers `off`/`on` gets only a `#none` variant; add or remove a model in LM
Studio and OpenCode follows within one refresh interval — no restart, no config
edits. Unknown option values are ignored, so the plugin degrades safely as the
server's vocabulary changes.

## Install

Add the package to `plugins` in `~/.config/opencode/opencode.json` (or a
project `opencode.json`):

```jsonc
{
  "plugins": ["opencode-lmstudio-effort"],
}
```

OpenCode installs npm plugins automatically at startup. From a git checkout,
point OpenCode at this package directory instead:

```jsonc
{
  "plugins": ["./packages/lmstudio-effort"],
}
```

## Requirements

- OpenCode 2.6.x (uses the v2 plugin API: `ctx.model.transform`)
- An LM Studio (or LM Studio Bionic) server with the local server enabled

## Connecting to the right server

The plugin resolves the server origin in this order:

1. `LMSTUDIO_BASE_URL` environment variable (e.g. `http://127.0.0.1:1235`)
2. The configured `lmstudio` provider's `settings.baseURL` in your OpenCode config
3. Default: `http://127.0.0.1:1234` (LM Studio's documented port)

**LM Studio Bionic note:** Bionic's local server listens on port **1235** (not
LM Studio's usual 1234). Point the provider at it and the plugin follows
automatically:

```jsonc
{
  "providers": {
    "lmstudio": {
      "settings": { "baseURL": "http://127.0.0.1:1235/v1" },
    },
  },
}
```

Set `LMSTUDIO_EFFORT_REFRESH_MS` to change the 60s re-sync interval.

## Usage

Select a model in the OpenCode model picker — effort variants appear alongside
it — or reference one directly:

```
lmstudio/qwen/qwen4-35b-a3b#high
```

## How it works

The plugin registers a model transform via `ctx.model.transform` and sets
`draft.variants` for each `lmstudio` model from the server's live metadata.
Variant bodies are merged into chat completion requests by OpenCode, so selecting
`#low` sends `reasoning_effort: "low"` to the server. If the server is down,
the plugin logs once and keeps retrying; variants from the last successful sync
remain available.

## Development

From the repo root:

```sh
npm install
npm run check        # format:check + lint + typecheck
npm pack --dry-run --workspace=opencode-lmstudio-effort
```

Formatting and linting are configured at the repo root (Prettier + ESLint);
a Husky pre-commit hook formats and lints staged files via lint-staged.

The plugin source is plain TypeScript loaded directly by OpenCode's Bun runtime;
`@opencode/plugin` provides the authoring types.

## License

MIT
