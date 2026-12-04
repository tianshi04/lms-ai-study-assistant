"use client";

import * as React from "react";
import { Sidebar } from "@/components/ui/Sidebar";
import { ThemeToggle } from "@/components/providers/ThemeToggle";
import { NotificationBell } from "@/components/notification/NotificationBell";
import { WorkspaceSwitcher, type WorkspacePlane } from "@/components/layout/WorkspaceSwitcher";
import { UserMenu } from "@/components/layout/UserMenu";
import { cn } from "@/lib/utils";

export interface ShellTopbarProps {
  plane: WorkspacePlane;
  left?: React.ReactNode;
  actions?: React.ReactNode;
  showMobileTrigger?: boolean;
  className?: string;
}

export function ShellTopbar({
  plane,
  left,
  actions,
  showMobileTrigger = true,
  className,
}: ShellTopbarProps) {
  const [isScrolled, setIsScrolled] = React.useState(false);

  React.useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 10);
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  return (
    <header
      className={cn(
        "sticky top-0 z-sticky h-16 shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 transition-colors duration-m3-medium-2 ease-m3-emphasized",
        isScrolled
          ? "bg-surface-container/90 backdrop-blur-md border-b border-outline-variant shadow-xs"
          : "bg-surface border-b border-transparent",
        className,
      )}
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        {showMobileTrigger && <Sidebar.MobileTrigger />}
        <div className="min-w-0 flex-1">{left}</div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        {actions}
        <WorkspaceSwitcher currentPlane={plane} />
        <ThemeToggle />
        <NotificationBell />
        <UserMenu variant="workspace" />
      </div>
    </header>
  );
}
