import { Suspense } from "react";
import { SidebarProvider } from "@/components/ui/Sidebar";
import { OrgSidebarShell, OrgTopbar } from "@/components/layout/OrgShell";

export default function OrgLayout({ children }: { children: React.ReactNode }) {
  return (
    <SidebarProvider>
      <div className="min-h-screen flex bg-background text-foreground">
        <Suspense
          fallback={
            <aside className="hidden lg:block w-64 shrink-0 bg-muted border-r border-border" />
          }
        >
          <OrgSidebarShell />
        </Suspense>
        <div className="flex-1 flex flex-col min-w-0">
          <Suspense fallback={<header className="h-16 bg-secondary/90 border-b border-border" />}>
            <OrgTopbar />
          </Suspense>
          <div className="flex-1 min-w-0">{children}</div>
        </div>
      </div>
    </SidebarProvider>
  );
}
