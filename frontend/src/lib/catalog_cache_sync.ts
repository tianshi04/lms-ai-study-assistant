const CHANNEL_NAME = "lms-catalog-cache-sync";

interface CatalogSyncMessage {
  type: "invalidate";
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
    const payload: CatalogSyncMessage = { type: "invalidate", queryKeys };
    channel.postMessage(payload);
    channel.close();
  } catch {
    // Ignore BroadcastChannel errors in restricted browser contexts
  }
}

/**
 * Subscribes to catalog invalidation broadcasts from sibling browser tabs.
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
      if (data?.type === "invalidate" && Array.isArray(data.queryKeys)) {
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
