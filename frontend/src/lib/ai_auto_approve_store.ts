"use client";

import { useSyncExternalStore } from "react";

const autoApproveByAgent = new Map<string, boolean>();
const listeners = new Set<() => void>();

function normalizeKey(agentId?: string): string {
  return agentId?.trim() || "default";
}

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * In-memory session-only flag for auto-approving `riskLevel: "write"` page actions.
 * Never persisted to localStorage so it resets cleanly on reload or new chat.
 * `external` and `payment` actions always remain strictly HITL-gated.
 */
export function getAutoApproveWrites(agentId?: string): boolean {
  return autoApproveByAgent.get(normalizeKey(agentId)) ?? false;
}

export function setAutoApproveWrites(agentId: string | undefined, enabled: boolean): void {
  const key = normalizeKey(agentId);
  if ((autoApproveByAgent.get(key) ?? false) === enabled) return;
  autoApproveByAgent.set(key, enabled);
  emitChange();
}

export function useAutoApproveWrites(agentId?: string): boolean {
  const key = normalizeKey(agentId);
  return useSyncExternalStore(
    subscribe,
    () => autoApproveByAgent.get(key) ?? false,
    () => false,
  );
}
