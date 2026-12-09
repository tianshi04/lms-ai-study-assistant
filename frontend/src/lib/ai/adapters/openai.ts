import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import type { LLMProviderAdapter, LLMProviderRuntimeConfig } from "../types";

function normalizeBaseUrl(rawUrl?: string): string | undefined {
  const trimmed = rawUrl?.trim().replace(/\/+$/, "");
  return trimmed || undefined;
}

export class OpenAIAdapter implements LLMProviderAdapter {
  readonly id = "openai" as const;
  readonly aliases = ["openai", "openai-compatible"] as const;
  readonly defaultModels = {
    general: "gpt-6-luna",
    learn: "gpt-6.2-sol",
  } as const;

  resolveEnvConfig(): LLMProviderRuntimeConfig {
    return {
      apiKey: process.env.OPENAI_API_KEY?.trim() || undefined,
      baseURL: normalizeBaseUrl(process.env.OPENAI_BASE_URL),
    };
  }

  createLanguageModel(modelId: string, config?: LLMProviderRuntimeConfig): LanguageModel {
    const resolved = config ?? this.resolveEnvConfig();
    const baseURL = normalizeBaseUrl(resolved.baseURL);
    const openai = createOpenAI({
      apiKey: resolved.apiKey,
      baseURL,
    });
    // Third-party OpenAI-compatible gateways (e.g. FlyRouter /v1, OpenRouter, LiteLLM)
    // expose /v1/chat/completions rather than OpenAI's Responses API.
    return baseURL ? openai.chat(modelId) : openai(modelId);
  }
}
