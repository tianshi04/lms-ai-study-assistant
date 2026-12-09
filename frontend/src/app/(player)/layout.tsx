import { Suspense } from "react";
import { CopilotProvider } from "@/components/providers/CopilotProvider";
import { LEARN_VISUALIZATION_DESIGN_SKILL } from "@/components/player/ai/open_genui_design_skill";

// (player) only hosts /learn, which proxy.ts protects, so the user is always
// authenticated here and the CopilotKit runtime is reachable.
// Wrap in <Suspense> because CopilotKit calls crypto.randomUUID() during render,
// which blocks static prerendering under Next.js Cache Components.
export default function PlayerLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={null}>
      <CopilotProvider openGenerativeUI={{ designSkill: LEARN_VISUALIZATION_DESIGN_SKILL }}>
        {children}
      </CopilotProvider>
    </Suspense>
  );
}
