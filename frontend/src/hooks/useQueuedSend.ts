"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Send<Args extends unknown[]> = (...args: Args) => Promise<void>;

/**
 * Holds a message sent before the assistant finished connecting. CopilotKit swaps its
 * provisional agent for the real one at that moment, which used to drop the message.
 */
export function useQueuedSend<Args extends unknown[]>(
  isConnecting: boolean,
  send: Send<Args>,
): Send<Args> {
  const [queued, setQueued] = useState<Args | null>(null);
  const sendRef = useRef(send);
  sendRef.current = send;

  useEffect(() => {
    if (isConnecting || !queued) return;
    setQueued(null);
    void sendRef.current(...queued);
  }, [isConnecting, queued]);

  return useCallback(
    async (...args: Args) => {
      if (isConnecting) setQueued(args);
      else await sendRef.current(...args);
    },
    [isConnecting],
  );
}
