"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/providers/AuthProvider";
import { googleLoginAction } from "@/lib/actions/auth";
import { resolveGoogleClientId } from "@/lib/google_oauth";
import { useToast } from "@/components/ui/Toast";

export function GoogleOneTapPrompt() {
  const { userName, setAuth } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const initializedRef = useRef(false);

  useEffect(() => {
    // If user is already logged in, skip displaying Google One Tap
    if (userName) {
      return;
    }

    // Suppress Next.js dev overlay for Google SDK GSI_LOGGER internal warnings
    const originalConsoleError = console.error;
    console.error = (...args: unknown[]) => {
      const isGsiLog = args.some(
        (arg) =>
          typeof arg === "string" &&
          (arg.includes("[GSI_LOGGER]") ||
            arg.includes("FedCM") ||
            arg.includes("Error retrieving a token")),
      );
      if (isGsiLog) {
        console.warn(...args);
        return;
      }
      originalConsoleError.apply(console, args);
    };

    let cancelled = false;
    let timer: NodeJS.Timeout | null = null;

    async function setupOneTap() {
      const googleClientId = await resolveGoogleClientId();
      if (!googleClientId || cancelled) {
        console.error = originalConsoleError;
        return;
      }

      const initOneTap = () => {
        if (typeof google === "undefined" || !google.accounts?.id || cancelled) return;

        try {
          google.accounts.id.initialize({
            client_id: googleClientId,
            callback: async (response) => {
              if (!response.credential) return;

              try {
                const res = await googleLoginAction(response.credential, "");
                if (res.success && res.user) {
                  setAuth({
                    userId: res.user.id,
                    userName: res.user.fullName,
                    userEmail: res.user.email,
                    userRole: res.user.role,
                    userAvatar: res.user.avatarUrl,
                  });
                  toast.success("Đăng nhập 1 chạm thành công!");
                  router.refresh();
                } else if (res.error) {
                  toast.error(res.error);
                }
              } catch (err) {
                console.error("Google One Tap login error:", err);
              }
            },
            auto_select: false,
            cancel_on_tap_outside: false,
          });

          google.accounts.id.prompt((notification) => {
            if (notification.isNotDisplayed()) {
              const reason = notification.getNotDisplayedReason();
              if (reason === "origin_not_allowed") {
                console.warn(
                  "[Google One Tap] Origin '" +
                    (typeof window !== "undefined" ? window.location.origin : "") +
                    "' chưa được thêm vào Authorized JavaScript origins trên Google Cloud Console.",
                );
              }
            }
          });
          initializedRef.current = true;
        } catch (error) {
          console.warn("[Google One Tap] Init error:", error);
        }
      };

      // Retry check in case GIS script is still loading asynchronously
      if (typeof google !== "undefined" && google.accounts?.id) {
        initOneTap();
      } else {
        timer = setInterval(() => {
          if (typeof google !== "undefined" && google.accounts?.id) {
            initOneTap();
            if (timer) clearInterval(timer);
          }
        }, 500);
      }
    }

    setupOneTap();

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      if (initializedRef.current && typeof google !== "undefined" && google.accounts?.id) {
        try {
          google.accounts.id.cancel();
        } catch {
          // ignore GSI cancel errors during teardown
        }
        initializedRef.current = false;
      }
      console.error = originalConsoleError;
    };
  }, [userName, setAuth, router, toast]);

  if (userName) {
    return null;
  }

  return null;
}
