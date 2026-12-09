import { createGoogleGenerativeAI } from "@ai-sdk/google";
import type { LanguageModel } from "ai";
import type { LLMProviderAdapter, LLMProviderRuntimeConfig } from "../types";

function normalizeBaseUrl(rawUrl?: string): string | undefined {
  const trimmed = rawUrl?.trim().replace(/\/+$/, "");
  return trimmed || undefined;
}

export class GeminiAdapter implements LLMProviderAdapter {
  readonly id = "gemini" as const;
  readonly aliases = ["gemini", "google", "google-gemini"] as const;
  readonly defaultModels = {
    general: "gemini-3.5-flash-lite",
    learn: "gemini-3.8-flash",
  } as const;

  resolveEnvConfig(): LLMProviderRuntimeConfig {
    return {
      apiKey: process.env.GOOGLE_API_KEY?.trim() || undefined,
      baseURL: normalizeBaseUrl(process.env.GOOGLE_GENERATIVE_AI_BASE_URL),
    };
  }

  createLanguageModel(modelId: string, config?: LLMProviderRuntimeConfig): LanguageModel {
    const resolved = config ?? this.resolveEnvConfig();
    const google = createGoogleGenerativeAI({
      apiKey: resolved.apiKey,
      baseURL: normalizeBaseUrl(resolved.baseURL),
    });
    return google(modelId);
  }
}
