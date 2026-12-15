import { wrapLanguageModel, type LanguageModel } from "ai";
import { ClaudeAdapter } from "./adapters/claude";
import { GeminiAdapter } from "./adapters/gemini";
import { OpenAIAdapter } from "./adapters/openai";
import { createContextManagementMiddleware } from "./context_middleware";
import type { AgentRole, LLMProviderAdapter, LLMProviderId } from "./types";

const CONTEXT_MANAGEMENT_MIDDLEWARE = createContextManagementMiddleware();

const ADAPTERS: readonly LLMProviderAdapter[] = [
  new ClaudeAdapter(),
  new GeminiAdapter(),
  new OpenAIAdapter(),
];

const ADAPTER_BY_ALIAS = new Map<string, LLMProviderAdapter>(
  ADAPTERS.flatMap((adapter) => adapter.aliases.map((alias) => [alias, adapter] as const)),
);

const DEFAULT_PROVIDER_ID: LLMProviderId = "claude";

export function getProviderAdapter(providerOrAlias?: string): LLMProviderAdapter {
  const key = (providerOrAlias ?? process.env.COPILOT_PROVIDER ?? DEFAULT_PROVIDER_ID)
    .trim()
    .toLowerCase();
  const adapter = ADAPTER_BY_ALIAS.get(key);
  if (!adapter) {
    const supported = ADAPTERS.map((item) => item.id).join(", ");
    throw new Error(`Unsupported COPILOT_PROVIDER "${key}". Supported providers: ${supported}.`);
  }
  return adapter;
}

interface ParsedModelSpec {
  adapter: LLMProviderAdapter;
  modelId: string;
}

/**
 * Parses either a bare model ID ("claude-sonnet-5-5", resolved via COPILOT_PROVIDER)
 * or a provider-prefixed spec ("anthropic/claude-sonnet-5-5", "google/gemini-3.8-flash",
 * "openai/claude-sonnet-5-5").
 */
export function parseModelSpec(rawSpec: string | undefined, role: AgentRole): ParsedModelSpec {
  const trimmed = rawSpec?.trim();
  if (!trimmed) {
    const adapter = getProviderAdapter();
    return { adapter, modelId: adapter.defaultModels[role] };
  }

  const slashIdx = trimmed.indexOf("/");
  if (slashIdx > 0) {
    const prefix = trimmed.slice(0, slashIdx).trim().toLowerCase();
    const rest = trimmed.slice(slashIdx + 1).trim();
    const matchedAdapter = ADAPTER_BY_ALIAS.get(prefix);
    if (matchedAdapter && rest) {
      return { adapter: matchedAdapter, modelId: rest };
    }
  }

  const adapter = getProviderAdapter();
  return { adapter, modelId: trimmed };
}

function getRawModelEnvForRole(role: AgentRole | "studio"): string | undefined {
  if (role === "general") {
    return process.env.COPILOT_GENERAL_MODEL || process.env.COPILOT_MODEL;
  }
  if (role === "studio") {
    return process.env.COPILOT_STUDIO_MODEL || process.env.COPILOT_MODEL;
  }
  return process.env.COPILOT_LEARN_MODEL || process.env.COPILOT_MODEL;
}

export function createAgentModel(role: AgentRole | "studio"): LanguageModel {
  const fallbackRole: AgentRole = role === "studio" ? "general" : role;
  const { adapter, modelId } = parseModelSpec(getRawModelEnvForRole(role), fallbackRole);
  const baseModel = adapter.createLanguageModel(modelId);
  if (typeof baseModel !== "string" && baseModel.specificationVersion === "v3") {
    return wrapLanguageModel({
      model: baseModel,
      middleware: CONTEXT_MANAGEMENT_MIDDLEWARE,
    });
  }
  return baseModel;
}

/**
 * Lightweight fast-tier model for single-turn O(1) background tasks (follow-up chips & thread titles).
 * Honors `COPILOT_SUGGESTION_MODEL` first, falling back to `COPILOT_GENERAL_MODEL` / `COPILOT_MODEL`.
 */
export function createSuggestionModel(): LanguageModel {
  const rawSpec =
    process.env.COPILOT_SUGGESTION_MODEL ||
    process.env.COPILOT_GENERAL_MODEL ||
    process.env.COPILOT_MODEL;
  const { adapter, modelId } = parseModelSpec(rawSpec, "general");
  return adapter.createLanguageModel(modelId);
}
