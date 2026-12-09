import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { DesignSystemShowcaseClient } from "./DesignSystemShowcaseClient";

export const metadata: Metadata = {
  title: "Design System Showcase (Dev)",
  robots: { index: false, follow: false },
};

export default function DesignSystemPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  return <DesignSystemShowcaseClient />;
}
