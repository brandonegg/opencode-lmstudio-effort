# opencode-plugins

> **Not built by the OpenCode team and not affiliated with them in any way.**
> These are community plugins for [OpenCode](https://opencode.ai).

A collection of OpenCode plugins for local LLM servers. Each plugin is an
independent npm package in `packages/*`, managed as an
[npm workspace](https://docs.npmjs.com/cli/v10/using-npm/workspaces) monorepo.
Install only the plugins you use.

| Plugin                                                 | What it does                                                                                                      |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| [`opencode-lmstudio-effort`](packages/lmstudio-effort) | Surfaces LM Studio / LM Studio Bionic reasoning effort levels as model variants, discovered live from the server. |
| [`opencode-ollama-effort`](packages/ollama-effort)     | Surfaces Ollama reasoning effort levels as model variants, discovered live from the server.                       |

## Install

Add the package name to `plugins` in `~/.config/opencode/opencode.json` (or a
project `opencode.json`):

```jsonc
{
  "plugins": ["opencode-lmstudio-effort", "opencode-ollama-effort"],
}
```

OpenCode installs npm plugins automatically at startup. From a git checkout,
point OpenCode at the package directory instead:

```jsonc
{
  "plugins": ["./packages/ollama-effort"],
}
```

See each package's README for what it does, how it discovers effort levels,
and how to point it at a non-default server.

## Requirements

- OpenCode 2.6.x (uses the v2 plugin API: `ctx.model.transform`)
- The relevant local server (LM Studio, LM Studio Bionic, or Ollama) with its
  local server enabled

## Development

```sh
npm install          # installs all workspace packages
npm run format       # format all files with Prettier
npm run lint         # lint all files with ESLint (add :fix to auto-fix)
npm run typecheck    # typechecks every workspace
npm run check        # format:check + lint + typecheck (what CI runs)
```

Code is formatted with Prettier and linted with ESLint (see `.prettierrc.json`
and `eslint.config.js` at the repo root). A Husky pre-commit hook runs
lint-staged, formatting and linting only the files you staged. CI
(`.github/workflows/ci.yml`) runs `format:check`, `lint`, and `typecheck` on
every pull request and on pushes to `main`.

To inspect what a package would publish:

```sh
npm pack --dry-run --workspace=opencode-ollama-effort
```

Plugin sources are plain TypeScript loaded directly by OpenCode's Bun runtime;
`@opencode/plugin` provides the authoring types. Dependencies are hoisted to
the repo root by npm workspaces, so each package only declares its own.

Shared development definitions live at the repo root so every package uses the
same versions: TypeScript and `@types/node` are root `devDependencies`, and
each package's `tsconfig.json` extends the shared `tsconfig.base.json`.
Runtime dependencies (`@opencode/plugin`, `@opencode/schema`) stay in each
package's own `package.json`, since each package is published independently
and must declare them for npm consumers.

## Adding a plugin

1. Create `packages/<name>/` with a `package.json` (name it
   `opencode-<name>`), a `tsconfig.json`, and `src/index.ts` exporting a
   `Plugin.define({ ... })`.
2. Add a `typecheck` script (`tsc --noEmit`) and a `README.md`.
3. Add a row to the table above.

## License

MIT
