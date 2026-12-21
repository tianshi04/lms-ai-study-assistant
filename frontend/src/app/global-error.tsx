"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw, Home } from "lucide-react";
import { Button } from "@/components/ui/Button";
import "@/app/globals.css";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Unhandled Global Error:", error);
  }, [error]);

  return (
    <html lang="vi" className="antialiased">
      <body className="bg-background text-foreground min-h-screen flex items-center justify-center p-4">
        <main className="w-full max-w-xl mx-auto space-y-6 text-center">
          {/* Hero Icon */}
          <div className="flex justify-center">
            <div
              className="size-20 rounded-2xl bg-destructive-soft text-destructive-soft-foreground border border-destructive/20 flex items-center justify-center shadow-inner"
              aria-hidden="true"
            >
              <AlertTriangle aria-hidden="true" className="size-10 text-destructive" />
            </div>
          </div>

          {/* Heading & Paragraph */}
          <div className="space-y-3">
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
              Sự cố hệ thống nghiêm trọng
            </h1>
            <p className="text-sm sm:text-base text-muted-foreground leading-relaxed">
              Ứng dụng đã gặp lỗi ngoài dự kiến ở cấp độ hệ thống. Bạn có thể thử tải lại hoặc quay
              về trang chủ.
            </p>
            {error.digest && (
              <p className="text-xs font-mono text-muted-foreground pt-1">
                Mã định danh lỗi: <code className="text-destructive">{error.digest}</code>
              </p>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
            <Button type="button" onClick={() => reset()} className="w-full sm:w-auto px-6 py-3">
              <RefreshCw className="size-4 mr-2" aria-hidden="true" />
              Tải lại trang
            </Button>

            <Button
              variant="outlined"
              render={<Link href="/" />}
              className="w-full sm:w-auto px-6 py-3"
            >
              <Home className="size-4" aria-hidden="true" />
              Về trang chủ
            </Button>
          </div>
        </main>
      </body>
    </html>
  );
}
