import { Suspense } from "react";
import { ConsumerNavbar } from "@/components/layout/ConsumerNavbar";
import { ConsumerAIChatbot } from "@/components/ai/ConsumerAIChatbot";

function NavbarFallback() {
  return <header className="sticky top-0 z-sticky h-16 bg-surface border-b border-transparent" />;
}

export default function LearnerLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground selection:bg-primary selection:text-primary-foreground">
      <Suspense fallback={<NavbarFallback />}>
        <ConsumerNavbar />
      </Suspense>
      <div className="flex-1 flex flex-col">{children}</div>
      <Suspense fallback={null}>
        <ConsumerAIChatbot />
      </Suspense>
    </div>
  );
}
