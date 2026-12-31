/**
 * opencode-ollama-effort
 *
 * Surfaces Ollama reasoning (thinking) effort levels as OpenCode model
 * variants, discovered live from the server's native API.
 *
 * OpenCode's built-in `ollama` provider discovers models from the server but
 * drops the `thinking` field from its `/api/show` response schema, so no
 * effort levels ever reach the model picker. This plugin reads that metadata
 * at runtime and maps each model's `thinking.values` onto OpenCode variants:
 *
 *   native false / "off"  ->  variant "none"   (reasoningEffort: "none")
 *   native level          ->  variant "<level>" (reasoningEffort: "<level>")
 *
 * Levels are passed through when they match the OpenAI-compatible layer's
 * vocabulary (none, minimal, low, medium, high, xhigh, max). The mapping
 * re-syncs every 60 seconds, so models added or removed in Ollama appear in a
 * running OpenCode without a restart or any config change. Unknown values are
 * ignored, so the plugin degrades safely as the server's vocabulary changes.
 *
 * Server origin resolution order:
 *   1. OLLAMA_BASE_URL env var (e.g. http://127.0.0.1:5678 or .../v1)
 *   2. The configured `ollama` provider's settings.baseURL (follows opencode.json)
 *   3. Default http://127.0.0.1:11434 (Ollama's documented server port)
 */

import { Plugin } from "@opencode/plugin";
import type { VariantID } from "@opencode/schema/model";

const DEFAULT_ORIGIN = "http://127.0.0.1:11434";
const DEFAULT_REFRESH_MS = 60_000;
// Values the OpenAI-compatible layer accepts for reasoning_effort.
const EFFORT_VALUES = new Set(["none", "minimal", "low", "medium", "high", "xhigh", "max"]);

type VariantDef = { id: VariantID; settings: { reasoningEffort: string } };

function envInt(name: string, fallback: number): number {
  const raw = typeof process !== "undefined" ? process.env?.[name] : undefined;
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

let origin =
  typeof process !== "undefined" && process.env?.OLLAMA_BASE_URL
    ? normalizeOrigin(process.env.OLLAMA_BASE_URL)
    : DEFAULT_ORIGIN;
let refreshMs = envInt("OLLAMA_EFFORT_REFRESH_MS", DEFAULT_REFRESH_MS);
let variantsByModel = new Map<string, VariantDef[]>();
let snapshot = "";
let fetchFailed = false;
// model -> digest, so /api/show is only re-fetched when a model changes.
const digestByModel = new Map<string, string>();

function normalizeOrigin(base: string): string {
  try {
    // Discovery uses the native API at the origin; strip an OpenAI-style
    // /v1 or /api suffix from a configured baseURL.
    return new URL(base).origin;
  } catch {
    return DEFAULT_ORIGIN;
  }
}

function headers(): Record<string, string> {
  const key = typeof process !== "undefined" ? process.env?.OLLAMA_API_KEY : undefined;
  return key ? { Authorization: `Bearer ${key}` } : {};
}

function variantsForModel(values: unknown): VariantDef[] {
  if (!Array.isArray(values)) return [];
  const out: VariantDef[] = [];
  const seen = new Set<string>();
  for (const entry of values) {
    let value: string | undefined;
    if (entry === false) {
      value = "none";
    } else if (typeof entry === "string") {
      const lower = entry.toLowerCase();
      if (lower === "off" || lower === "none" || lower === "false") {
        value = "none";
      } else if (lower === "default") {
        // "default" keeps the provider default and adds no variant.
        continue;
      } else if (EFFORT_VALUES.has(lower)) {
        value = lower;
      }
    }
    // `true` (thinking on, no level) and unknown values have no level to offer.
    if (!value || seen.has(value)) continue;
    seen.add(value);
    // The brand is opaque at runtime; the value is a plain string the SDK accepts.
    out.push({ id: value as VariantID, settings: { reasoningEffort: value } });
  }
  return out;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

async function fetchVariants(): Promise<Map<string, VariantDef[]> | null> {
  try {
    const tagsRes = await fetch(`${origin}/api/tags`, {
      headers: headers(),
      signal: AbortSignal.timeout(5_000),
    });
    if (!tagsRes.ok) throw new Error(`HTTP ${tagsRes.status} from /api/tags`);
    const tags: unknown = await tagsRes.json();
    const modelsValue = asRecord(tags)?.models;
    const models: unknown[] = Array.isArray(modelsValue) ? modelsValue : [];

    const results = await Promise.all(
      models.map(async (m): Promise<[string, VariantDef[]] | null> => {
        const record = asRecord(m);
        if (typeof record?.model !== "string" || !record.model) return null;
        const model = record.model;
        if (digestByModel.get(model) === record.digest) {
          return [model, variantsByModel.get(model) ?? []];
        }
        try {
          const res = await fetch(`${origin}/api/show`, {
            method: "POST",
            headers: { "Content-Type": "application/json", ...headers() },
            body: JSON.stringify({ name: model }),
            signal: AbortSignal.timeout(10_000),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const show: unknown = await res.json();
          if (typeof record.digest === "string") digestByModel.set(model, record.digest);
          return [model, variantsForModel(asRecord(asRecord(show)?.thinking)?.values)];
        } catch {
          // One model failing to show must not drop the others.
          return [model, variantsByModel.get(model) ?? []];
        }
      }),
    );

    const map = new Map<string, VariantDef[]>();
    for (const r of results) if (r) map.set(r[0], r[1]);
    return map;
  } catch (err: unknown) {
    if (!fetchFailed) {
      fetchFailed = true;
      console.error(
        `[opencode-ollama-effort] cannot reach ${origin}/api/tags (${err instanceof Error ? err.message : String(err)}); retrying every ${Math.round(refreshMs / 1000)}s`,
      );
    }
    return null;
  }
}

function applyIfChanged(map: Map<string, VariantDef[]>): boolean {
  const next = JSON.stringify([...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  if (next === snapshot) return false;
  snapshot = next;
  variantsByModel = map;
  return true;
}

export default Plugin.define({
  id: "opencode-ollama-effort",
  async setup(ctx) {
    // First sync before models are first materialized, so variants exist immediately.
    const initial = await fetchVariants();
    if (initial) {
      fetchFailed = false;
      applyIfChanged(initial);
    }

    await ctx.model.transform((editor) => {
      // Follow the configured ollama provider's baseURL if it points elsewhere,
      // keeping opencode.json the source of truth.
      const configured = editor.provider?.get?.("ollama")?.provider?.settings?.baseURL;
      if (typeof configured === "string") {
        const next = normalizeOrigin(configured);
        if (next !== origin) {
          origin = next;
          refreshMs = envInt("OLLAMA_EFFORT_REFRESH_MS", DEFAULT_REFRESH_MS);
          void fetchVariants().then((map) => {
            if (map) {
              fetchFailed = false;
              if (applyIfChanged(map)) void ctx.model.reload();
            }
          });
        }
      }

      editor.list("ollama").forEach((model) => {
        editor.update("ollama", model.id, (draft) => {
          const variants = variantsByModel.get(model.id);
          draft.variants = variants
            ? variants.map((v) => ({ ...v, settings: { ...v.settings } }))
            : [];
        });
      });
    });

    // Keep in sync while OpenCode runs: models added/removed/changed in
    // Ollama surface here within one refresh interval.
    const timer = setInterval(() => {
      void fetchVariants().then((map) => {
        if (!map) return;
        fetchFailed = false;
        if (applyIfChanged(map)) void ctx.model.reload();
      });
    }, refreshMs);

    return () => clearInterval(timer);
  },
});
