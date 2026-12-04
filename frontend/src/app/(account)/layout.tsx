import { Suspense } from "react";
import { AccountHeader, AccountSidebar } from "@/components/layout/AccountShell";

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <Suspense
        fallback={
          <header className="sticky top-0 z-sticky h-16 bg-surface-container/90 border-b border-outline-variant" />
        }
      >
        <AccountHeader />
      </Suspense>
      <div className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 flex flex-col md:flex-row gap-8">
        <Suspense fallback={<aside className="w-full md:w-56 shrink-0" />}>
          <AccountSidebar />
        </Suspense>
        <main className="flex-1 min-w-0">{children}</main>
      </div>
    </div>
  );
}
