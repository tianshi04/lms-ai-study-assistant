"use client";

import { CopilotKit } from "@copilotkit/react-core/v2";
import "@copilotkit/react-core/v2/styles.css";
import { ReactNode } from "react";
import { useAuth } from "@/components/providers/AuthProvider";

export function CopilotProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth();

  // The /copilotkit runtime requires an authenticated session. Leaving runtimeUrl
  // undefined for guests stops CopilotKit from probing /copilotkit/info (401) on
  // public pages, while keeping the provider tree stable across login/logout.
  return (
    <CopilotKit
      runtimeUrl={isAuthenticated ? "/copilotkit" : undefined}
      useSingleEndpoint={false}
      enableInspector={false}
    >
      {children}
    </CopilotKit>
  );
}
