import { Suspense } from "react";
import { SidebarProvider } from "@/components/ui/Sidebar";
import {
  StudioAccessBanner,
  StudioSidebarShell,
  StudioTopbar,
} from "@/components/layout/StudioShell";

export default function StudioLayout({ children }: { children: React.ReactNode }) {
  return (
    <SidebarProvider>
      <div className="min-h-dvh flex bg-background text-foreground">
        <Suspense
          fallback={
            <aside className="hidden lg:block w-64 shrink-0 bg-muted border-e border-border" />
          }
        >
          <StudioSidebarShell />
        </Suspense>
        <div className="flex-1 flex flex-col min-w-0">
          <Suspense fallback={<header className="h-16 bg-secondary/90 border-b border-border" />}>
            <StudioTopbar />
            <StudioAccessBanner />
          </Suspense>
          <div className="flex-1 min-w-0">{children}</div>
        </div>
      </div>
    </SidebarProvider>
  );
}
