import { createAnthropic } from "@ai-sdk/anthropic";
import type { LanguageModel } from "ai";
import type { LLMProviderAdapter, LLMProviderRuntimeConfig } from "../types";

/**
 * @ai-sdk/anthropic appends "/messages" directly to custom baseURLs (only auto-adding "/v1"
 * for https://api.anthropic.com). Normalize custom gateways such as "https://api.flyrouter.ai"
 * to "https://api.flyrouter.ai/v1" so both root and "/v1" forms work seamlessly.
 */
export function normalizeAnthropicBaseUrl(rawUrl?: string): string | undefined {
  const trimmed = rawUrl?.trim().replace(/\/+$/, "");
  if (!trimmed) return undefined;
  return trimmed.endsWith("/v1") ? trimmed : `${trimmed}/v1`;
}

export class ClaudeAdapter implements LLMProviderAdapter {
  readonly id = "claude" as const;
  readonly aliases = ["claude", "anthropic"] as const;
  readonly defaultModels = {
    general: "claude-sonnet-5-5",
    learn: "claude-sonnet-5-5",
  } as const;

  resolveEnvConfig(): LLMProviderRuntimeConfig {
    return {
      apiKey: process.env.ANTHROPIC_API_KEY?.trim() || undefined,
      baseURL: normalizeAnthropicBaseUrl(process.env.ANTHROPIC_BASE_URL),
    };
  }

  createLanguageModel(modelId: string, config?: LLMProviderRuntimeConfig): LanguageModel {
    const resolved = config ?? this.resolveEnvConfig();
    const anthropic = createAnthropic({
      apiKey: resolved.apiKey,
      baseURL: normalizeAnthropicBaseUrl(resolved.baseURL),
    });
    return anthropic(modelId);
  }
}
