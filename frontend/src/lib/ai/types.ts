import type { LanguageModel } from "ai";

export type AgentRole = "general" | "learn";

export type LLMProviderId = "claude" | "gemini" | "openai";

export interface LLMProviderRuntimeConfig {
  apiKey?: string;
  baseURL?: string;
}

/**
 * Common abstraction for LLM provider adapters used by CopilotKit BuiltInAgents.
 * Delegates HTTP transport, streaming, and tool calling to official @ai-sdk/* providers
 * while centralizing provider-specific defaults, base URL normalization, and env resolution.
 */
export interface LLMProviderAdapter {
  readonly id: LLMProviderId;
  readonly aliases: readonly string[];
  readonly defaultModels: Readonly<Record<AgentRole, string>>;
  resolveEnvConfig(): LLMProviderRuntimeConfig;
  createLanguageModel(modelId: string, config?: LLMProviderRuntimeConfig): LanguageModel;
}
