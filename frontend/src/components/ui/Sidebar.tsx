"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu as MenuIcon, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { Drawer } from "@/components/ui/Drawer";
import { ScrollArea } from "@/components/ui/ScrollArea";
import { Tooltip } from "@/components/ui/Tooltip";
import { IconButton } from "@/components/ui/IconButton";
import { Badge } from "@/components/ui/Badge";
import { cn } from "@/lib/utils";

interface SidebarContextValue {
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
  toggleCollapsed: () => void;
  mobileOpen: boolean;
  setMobileOpen: (v: boolean) => void;
}

const SidebarContext = React.createContext<SidebarContextValue | null>(null);

export function useSidebar() {
  const ctx = React.useContext(SidebarContext);
  if (!ctx) {
    throw new Error("useSidebar must be used within Sidebar.Provider");
  }
  return ctx;
}

function SidebarRouteCloser({ onChange }: { onChange: () => void }) {
  const pathname = usePathname();
  const prevPathRef = React.useRef(pathname);
  React.useEffect(() => {
    if (prevPathRef.current !== pathname) {
      prevPathRef.current = pathname;
      onChange();
    }
  }, [pathname, onChange]);
  return null;
}

export function SidebarProvider({
  defaultCollapsed = false,
  children,
}: {
  defaultCollapsed?: boolean;
  children: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = React.useState(defaultCollapsed);
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const closeMobile = React.useCallback(() => setMobileOpen(false), []);

  const toggleCollapsed = React.useCallback(() => {
    setCollapsed((prev) => !prev);
  }, []);

  const value = React.useMemo(
    () => ({
      collapsed,
      setCollapsed,
      toggleCollapsed,
      mobileOpen,
      setMobileOpen,
    }),
    [collapsed, toggleCollapsed, mobileOpen],
  );

  return (
    <SidebarContext.Provider value={value}>
      <React.Suspense fallback={null}>
        <SidebarRouteCloser onChange={closeMobile} />
      </React.Suspense>
      <Tooltip.Provider delay={200}>{children}</Tooltip.Provider>
    </SidebarContext.Provider>
  );
}

function SidebarRoot({
  className,
  children,
  "aria-label": ariaLabel = "Điều hướng không gian làm việc",
  ...props
}: React.ComponentProps<"aside">) {
  const { collapsed } = useSidebar();

  return (
    <aside
      aria-label={ariaLabel}
      data-collapsed={collapsed ? "true" : "false"}
      className={cn(
        "hidden lg:flex flex-col shrink-0 overflow-hidden bg-surface-container-low text-on-surface border-r border-outline-variant sticky top-0 h-dvh transition-[width] duration-[var(--duration-normal)] ease-m3-emphasized z-sticky",
        collapsed ? "w-18" : "w-64",
        className,
      )}
      {...props}
    >
      <div className={cn("flex flex-col h-full shrink-0", collapsed ? "w-18" : "w-64")}>
        {children}
      </div>
    </aside>
  );
}

function SidebarMobileDrawer({
  title = "Điều hướng",
  children,
}: {
  title?: string;
  children: React.ReactNode;
}) {
  const ctx = useSidebar();
  const mobileCtx = React.useMemo(
    () => ({
      ...ctx,
      collapsed: false,
    }),
    [ctx],
  );

  return (
    <Drawer.Root open={ctx.mobileOpen} onOpenChange={ctx.setMobileOpen}>
      <Drawer.Content
        side="left"
        showCloseButton={true}
        className="p-0 w-72 max-w-[85vw] flex flex-col bg-surface-container-low"
      >
        <Drawer.Title className="sr-only">{title}</Drawer.Title>
        <SidebarContext.Provider value={mobileCtx}>
          <div className="flex flex-col h-full overflow-hidden">{children}</div>
        </SidebarContext.Provider>
      </Drawer.Content>
    </Drawer.Root>
  );
}

function SidebarMobileTrigger({ className }: { className?: string }) {
  const { mobileOpen, setMobileOpen } = useSidebar();

  return (
    <IconButton
      type="button"
      variant="standard"
      onClick={() => setMobileOpen(!mobileOpen)}
      aria-label={mobileOpen ? "Đóng thanh điều hướng" : "Mở thanh điều hướng"}
      aria-expanded={mobileOpen}
      className={cn("lg:hidden text-on-surface-variant hover:text-on-surface", className)}
    >
      <MenuIcon className="size-5" aria-hidden="true" />
    </IconButton>
  );
}

function SidebarHeader({ className, children, ...props }: React.ComponentProps<"div">) {
  const { collapsed } = useSidebar();
  return (
    <div
      className={cn(
        "h-16 shrink-0 flex items-center border-b border-outline-variant/60 px-3 whitespace-nowrap overflow-hidden",
        collapsed ? "justify-center" : "justify-between gap-2 px-4",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

function SidebarCollapseButton({ className }: { className?: string }) {
  const { collapsed, toggleCollapsed } = useSidebar();

  return (
    <Tooltip content={collapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên"} side="right">
      <IconButton
        type="button"
        variant="standard"
        size="sm"
        onClick={toggleCollapsed}
        aria-label={collapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên"}
        className={cn(
          "hidden lg:inline-flex text-on-surface-variant hover:text-on-surface",
          className,
        )}
      >
        {collapsed ? (
          <PanelLeftOpen className="size-4" aria-hidden="true" />
        ) : (
          <PanelLeftClose className="size-4" aria-hidden="true" />
        )}
      </IconButton>
    </Tooltip>
  );
}

function SidebarContent({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <ScrollArea className={cn("flex-1 min-h-0", className)}>
      <nav className="p-2.5 space-y-5" {...props}>
        {children}
      </nav>
    </ScrollArea>
  );
}

function SidebarGroup({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <div className={cn("group/sb-group space-y-1", className)} {...props}>
      {children}
    </div>
  );
}

function SidebarGroupLabel({ className, children, ...props }: React.ComponentProps<"p">) {
  const { collapsed } = useSidebar();
  if (collapsed) {
    return (
      <div
        className="group-first/sb-group:hidden my-2 mx-2 border-t border-outline-variant/60"
        aria-hidden="true"
      />
    );
  }
  return (
    <p
      className={cn(
        "px-3 pt-1 pb-1 text-xs font-semibold uppercase tracking-wider text-on-surface-variant/85 select-none whitespace-nowrap",
        className,
      )}
      {...props}
    >
      {children}
    </p>
  );
}

export interface SidebarItemProps {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;
  active?: boolean;
  badgeCount?: number;
  badgeVariant?: "error" | "primary" | "secondary" | "warning" | "muted";
  disabled?: boolean;
  onClick?: () => void;
  className?: string;
}

function SidebarItem({
  href,
  label,
  icon: Icon,
  active = false,
  badgeCount,
  badgeVariant = "warning",
  disabled = false,
  onClick,
  className,
}: SidebarItemProps) {
  const { collapsed, setMobileOpen } = useSidebar();

  const handleClick = () => {
    setMobileOpen(false);
    onClick?.();
  };

  const itemClasses = cn(
    "relative flex items-center gap-3 rounded-xl text-sm whitespace-nowrap transition-colors duration-[200ms] ease-m3-emphasized focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    collapsed ? "justify-center size-10 mx-auto px-0" : "px-3 py-2.5 w-full",
    active
      ? "bg-secondary-container text-on-secondary-container font-bold shadow-2xs"
      : "text-on-surface-variant font-medium hover:text-on-surface hover:bg-surface-container-high/60",
    disabled && "opacity-50 pointer-events-none",
    className,
  );

  const hasBadge = typeof badgeCount === "number" && badgeCount > 0;

  const linkEl = (
    <Link
      href={href}
      onClick={handleClick}
      aria-current={active ? "page" : undefined}
      aria-label={collapsed ? label : undefined}
      className={itemClasses}
    >
      <Icon
        className={cn(
          "size-4.5 shrink-0",
          active ? "text-on-secondary-container" : "text-on-surface-variant",
        )}
        aria-hidden="true"
      />
      {!collapsed && <span className="truncate flex-1">{label}</span>}
      {!collapsed && hasBadge && (
        <Badge size="counter" variant={badgeVariant} className="font-mono font-bold">
          {badgeCount > 99 ? "99+" : badgeCount}
        </Badge>
      )}
      {collapsed && hasBadge && (
        <span
          role="status"
          aria-label={`${badgeCount} mục đang chờ`}
          className="absolute top-1.5 right-1.5 size-2 rounded-full bg-warning ring-2 ring-surface-container-low"
        />
      )}
    </Link>
  );

  if (collapsed) {
    return (
      <Tooltip content={hasBadge ? `${label} (${badgeCount})` : label} side="right">
        {linkEl}
      </Tooltip>
    );
  }

  return linkEl;
}

function SidebarFooter({ className, children, ...props }: React.ComponentProps<"div">) {
  const { collapsed } = useSidebar();
  return (
    <div
      className={cn(
        "shrink-0 border-t border-outline-variant/60 p-2.5",
        collapsed ? "flex flex-col items-center gap-1" : "space-y-1",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

function SidebarCollapsedLogoToggle({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const { toggleCollapsed } = useSidebar();

  return (
    <Tooltip content="Mở rộng thanh bên" side="right">
      <button
        type="button"
        onClick={toggleCollapsed}
        aria-label="Mở rộng thanh bên"
        className={cn(
          "group/logo relative inline-flex items-center justify-center size-10 rounded-xl transition-colors duration-[200ms] ease-m3-emphasized hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
          className,
        )}
      >
        <span className="transition-opacity duration-150 group-hover/logo:opacity-0 group-focus-visible/logo:opacity-0">
          {children}
        </span>
        <span
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-150 group-hover/logo:opacity-100 group-focus-visible/logo:opacity-100 text-on-surface"
        >
          <PanelLeftOpen className="size-5" aria-hidden="true" />
        </span>
      </button>
    </Tooltip>
  );
}

export const Sidebar = Object.assign(SidebarRoot, {
  Provider: SidebarProvider,
  Root: SidebarRoot,
  Header: SidebarHeader,
  Content: SidebarContent,
  Group: SidebarGroup,
  GroupLabel: SidebarGroupLabel,
  Item: SidebarItem,
  Footer: SidebarFooter,
  CollapseButton: SidebarCollapseButton,
  CollapsedLogoToggle: SidebarCollapsedLogoToggle,
  MobileTrigger: SidebarMobileTrigger,
  MobileDrawer: SidebarMobileDrawer,
});
