const CHANNEL_NAME = "lms-catalog-cache-sync";

const TAB_ID =
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

interface CatalogSyncMessage {
  type: "invalidate";
  senderId: string;
  queryKeys: string[];
}

/**
 * Broadcasts catalog query-key invalidations to sibling tabs on the same browser
 * so an instructor or admin sees their mutations immediately in an already-open
 * learner catalog tab without lowering global staleTime for other learners.
 */
export function broadcastCatalogInvalidation(queryKeys: string[]): void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return;
  }
  try {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    const payload: CatalogSyncMessage = { type: "invalidate", senderId: TAB_ID, queryKeys };
    channel.postMessage(payload);
    channel.close();
  } catch {
    // Ignore BroadcastChannel errors in restricted browser contexts
  }
}

/**
 * Subscribes to catalog invalidation broadcasts from sibling browser tabs.
 * Ignores messages originated by the current tab to prevent double invalidation.
 * Returns an unsubscribe cleanup function.
 */
export function subscribeCatalogInvalidation(
  onInvalidate: (queryKeys: string[]) => void,
): () => void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") {
    return () => {};
  }
  try {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channel.onmessage = (event: MessageEvent<CatalogSyncMessage>) => {
      const data = event.data;
      if (
        data?.type === "invalidate" &&
        data.senderId !== TAB_ID &&
        Array.isArray(data.queryKeys)
      ) {
        onInvalidate(data.queryKeys);
      }
    };
    return () => {
      channel.close();
    };
  } catch {
    return () => {};
  }
}
