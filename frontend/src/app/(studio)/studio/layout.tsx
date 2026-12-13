import { Suspense } from "react";
import { SidebarProvider } from "@/components/ui/Sidebar";
import {
  StudioAccessBanner,
  StudioSidebarShell,
  StudioTopbar,
} from "@/components/layout/StudioShell";
import { StudioAIChatbotMount } from "@/components/studio/StudioAIChatbotMount";

export default function StudioLayout({ children }: { children: React.ReactNode }) {
  return (
    <SidebarProvider>
      <div className="min-h-screen flex bg-background text-foreground">
        <Suspense
          fallback={
            <aside className="hidden lg:block w-64 shrink-0 bg-surface-container-low border-r border-outline-variant" />
          }
        >
          <StudioSidebarShell />
        </Suspense>
        <div className="flex-1 flex flex-col min-w-0">
          <Suspense
            fallback={
              <header className="h-16 bg-surface-container/90 border-b border-outline-variant" />
            }
          >
            <StudioTopbar />
            <StudioAccessBanner />
          </Suspense>
          <div className="flex-1 min-w-0">{children}</div>
        </div>
        <StudioAIChatbotMount />
      </div>
    </SidebarProvider>
  );
}
