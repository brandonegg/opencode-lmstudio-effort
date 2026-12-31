/**
 * opencode-lmstudio-effort
 *
 * Surfaces LM Studio / LM Studio Bionic reasoning effort levels as OpenCode
 * model variants, discovered live from the server's native API.
 *
 * OpenCode's built-in `lmstudio` provider discovers models from the server but
 * does not expose the reasoning effort options the server advertises
 * (`capabilities.reasoning.allowed_options` in GET /api/v1/models), so no
 * effort levels appear for local models. This plugin reads that metadata at
 * runtime and maps each model's allowed options onto OpenCode variants:
 *
 *   native "off"  ->  variant "none"   (body: { reasoning_effort: "none" })
 *   native level  ->  variant "<level>" (body: { reasoning_effort: "<level>" })
 *
 * Levels are passed through when they match the OpenAI-compatible layer's
 * vocabulary: none, minimal, low, medium, high, xhigh. The mapping re-syncs
 * every 60 seconds, so models added or removed in LM Studio appear in a
 * running OpenCode without a restart or any config change.
 *
 * Server origin resolution order:
 *   1. LMSTUDIO_BASE_URL env var (e.g. http://127.0.0.1:1235 for Bionic)
 *   2. The configured lmstudio provider's settings.baseURL (follows opencode.json)
 *   3. Default http://127.0.0.1:1234 (LM Studio's documented server port)
 */

import { Plugin } from "@opencode/plugin";
import type { VariantID } from "@opencode/schema/model";

const DEFAULT_ORIGIN = "http://127.0.0.1:1234";
const DEFAULT_REFRESH_MS = 60_000;
// Values the OpenAI-compatible layer accepts for reasoning_effort.
const EFFORT_VALUES = new Set(["none", "minimal", "low", "medium", "high", "xhigh"]);

type VariantDef = { id: VariantID; body: Record<string, unknown> };

function envInt(name: string, fallback: number): number {
  const raw = typeof process !== "undefined" ? process.env?.[name] : undefined;
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

let origin =
  typeof process !== "undefined" && process.env?.LMSTUDIO_BASE_URL
    ? String(process.env.LMSTUDIO_BASE_URL).replace(/\/+$/, "")
    : DEFAULT_ORIGIN;
let refreshMs = envInt("LMSTUDIO_EFFORT_REFRESH_MS", DEFAULT_REFRESH_MS);
let variantsByModel = new Map<string, VariantDef[]>();
let snapshot = "";
let fetchFailed = false;

function normalizeOrigin(base: string): string {
  try {
    return new URL(base).origin;
  } catch {
    return DEFAULT_ORIGIN;
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

function variantsForModel(model: unknown): VariantDef[] {
  const allowed = asRecord(asRecord(asRecord(model)?.capabilities)?.reasoning)?.allowed_options;
  if (!Array.isArray(allowed)) return [];
  const out: VariantDef[] = [];
  const seen = new Set<string>();
  for (const opt of allowed) {
    if (typeof opt !== "string") continue;
    // Native "off" is the OpenAI layer's "none"; everything else passes through.
    const value = opt === "off" ? "none" : opt;
    if (!EFFORT_VALUES.has(value) || seen.has(value)) continue;
    seen.add(value);
    // The brand is opaque at runtime; the value is a plain string the SDK accepts.
    out.push({ id: value as VariantID, body: { reasoning_effort: value } });
  }
  return out;
}

async function fetchVariants(): Promise<Map<string, VariantDef[]> | null> {
  try {
    const res = await fetch(`${origin}/api/v1/models`, { signal: AbortSignal.timeout(5_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data: unknown = await res.json();
    const modelsValue = asRecord(data)?.models;
    const models: unknown[] = Array.isArray(modelsValue) ? modelsValue : [];
    const map = new Map<string, VariantDef[]>();
    for (const m of models) {
      const record = asRecord(m);
      if (record?.type !== "llm" || typeof record?.key !== "string") continue;
      map.set(record.key, variantsForModel(m));
    }
    return map;
  } catch (err: unknown) {
    if (!fetchFailed) {
      fetchFailed = true;
      console.error(
        `[opencode-lmstudio-effort] cannot reach ${origin}/api/v1/models (${err instanceof Error ? err.message : String(err)}); retrying every ${Math.round(refreshMs / 1000)}s`,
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
  id: "opencode-lmstudio-effort",
  async setup(ctx) {
    // First sync before models are first materialized, so variants exist immediately.
    const initial = await fetchVariants();
    if (initial) {
      fetchFailed = false;
      applyIfChanged(initial);
    }

    await ctx.model.transform((editor) => {
      // Follow the configured lmstudio provider's baseURL if it points elsewhere
      // (e.g. LM Studio Bionic's port), keeping opencode.json the source of truth.
      const configured = editor.provider?.get?.("lmstudio")?.provider?.settings?.baseURL;
      if (typeof configured === "string") {
        const next = normalizeOrigin(configured);
        if (next !== origin) {
          origin = next;
          refreshMs = envInt("LMSTUDIO_EFFORT_REFRESH_MS", DEFAULT_REFRESH_MS);
          void fetchVariants().then((map) => {
            if (map) {
              fetchFailed = false;
              if (applyIfChanged(map)) void ctx.model.reload();
            }
          });
        }
      }

      editor.list("lmstudio").forEach((model) => {
        editor.update("lmstudio", model.id, (draft) => {
          const variants = variantsByModel.get(model.id);
          draft.variants = variants ? variants.map((v) => ({ ...v })) : [];
        });
      });
    });

    // Keep in sync while OpenCode runs: models added/removed/changed in
    // LM Studio surface here within one refresh interval.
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
