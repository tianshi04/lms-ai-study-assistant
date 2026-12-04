import { BrandLogo } from "@/components/ui/BrandLogo";
import { ThemeToggle } from "@/components/providers/ThemeToggle";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <header className="w-full px-4 sm:px-6 h-16 flex items-center justify-between border-b border-outline-variant/40 bg-surface">
        <BrandLogo size="sm" href="/" />
        <ThemeToggle />
      </header>
      <div className="flex-1 flex flex-col">{children}</div>
    </div>
  );
}
