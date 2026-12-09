"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Building2, ChevronRight } from "lucide-react";

interface OrgHeaderNavProps {
  slug: string;
  orgName?: string;
  avatarUrl?: string;
  activeTab?: "manage" | "members" | "invitations" | "settings";
  isOwnerOrAdmin?: boolean;
}

export function OrgHeaderNav({ slug, orgName = "Tổ chức", avatarUrl }: OrgHeaderNavProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showLogo = Boolean(avatarUrl && failedUrl !== avatarUrl);

  return (
    <div className="space-y-4">
      {/* Breadcrumb Navigation (stays inside Org Shell) */}
      <nav
        aria-label="Đường dẫn tổ chức"
        className="flex items-center space-x-2 text-xs text-muted-foreground"
      >
        <Link href="/org" className="hover:text-foreground transition-colors">
          Tổ chức của tôi
        </Link>
        <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
        <span className="text-foreground font-semibold">{orgName}</span>
      </nav>

      {/* Org Identity Header Banner */}
      <header className="bg-card border border-border rounded-3xl p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center space-x-4 min-w-0">
          <div
            className={
              showLogo
                ? "w-14 h-14 rounded-2xl bg-white p-1.5 flex items-center justify-center shrink-0 border border-border overflow-hidden"
                : "w-14 h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center font-black text-xl shrink-0 border border-primary/20"
            }
          >
            {showLogo && avatarUrl ? (
              <Image
                src={avatarUrl}
                alt={orgName || "Tổ chức"}
                width={56}
                height={56}
                unoptimized
                onError={() => setFailedUrl(avatarUrl)}
                className="w-full h-full object-contain"
              />
            ) : (
              orgName.charAt(0).toUpperCase() || "O"
            )}
          </div>
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-primary/10 text-primary border border-primary/20">
              <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
              Tổ chức đối tác
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-foreground tracking-tight truncate">
              {orgName}
            </h1>
            <p className="text-xs text-muted-foreground font-mono">Slug: {slug}</p>
          </div>
        </div>
      </header>
    </div>
  );
}
