"use client";

import { CopilotKit, type CopilotKitProps } from "@copilotkit/react-core/v2";
import "@copilotkit/react-core/v2/styles.css";
import { ReactNode } from "react";

/**
 * Scoped CopilotKit provider. Mount it ONLY around authenticated AI surfaces
 * (consumer AIChatbot and the /learn player), never at the root layout:
 * the /copilotkit runtime rejects guests with 401, and CopilotKit requires a
 * defined `runtimeUrl` (it throws in production when it is missing).
 */
export function CopilotProvider({
  children,
  openGenerativeUI,
}: {
  children: ReactNode;
  openGenerativeUI?: CopilotKitProps["openGenerativeUI"];
}) {
  return (
    <CopilotKit
      runtimeUrl="/copilotkit"
      useSingleEndpoint={false}
      enableInspector={false}
      openGenerativeUI={openGenerativeUI}
    >
      {children}
    </CopilotKit>
  );
}
