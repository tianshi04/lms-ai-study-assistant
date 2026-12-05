import { CopilotProvider } from "@/components/providers/CopilotProvider";

// (player) only hosts /learn, which proxy.ts protects, so the user is always
// authenticated here and the CopilotKit runtime is reachable.
export default function PlayerLayout({ children }: { children: React.ReactNode }) {
  return <CopilotProvider>{children}</CopilotProvider>;
}
