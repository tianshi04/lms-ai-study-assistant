"use client";

import { useState, Suspense } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useForm } from "@tanstack/react-form";
import { loginAction } from "@/app/auth/actions";
import { useToast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { Surface } from "@/components/ui/Surface";
import { BrandLogo } from "@/components/ui/BrandLogo";
import { GoogleAuthButton } from "@/components/auth/GoogleAuthButton";

import { Eye, EyeOff, Loader2, Zap } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { normalizeUserRole } from "@/lib/jwt";
import { sanitizeRedirectPath } from "@/lib/safe_redirect";
import { getRpcClient } from "@/lib/connect_client";
import { IdentityService } from "@/gen/identity/v1/identity_pb";

function LoginFormContent() {
  const searchParams = useSearchParams();
  const rawRedirect = searchParams.get("redirect");

  const toast = useToast();
  const { setAuth } = useAuth();

  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [quickLoggingInEmail, setQuickLoggingInEmail] = useState<string | null>(null);
  const [isSuccessRedirecting, setIsSuccessRedirecting] = useState(false);

  const resolveDestinationUrl = async (role?: string) => {
    const safeRedirect = sanitizeRedirectPath(rawRedirect, "");
    if (safeRedirect) {
      return safeRedirect;
    }
    const r = role ? normalizeUserRole(role) : "";
    if (r === "USER_ROLE_ADMIN") {
      return "/admin/dashboard";
    }
    if (r === "USER_ROLE_INSTRUCTOR") {
      return "/instructor/dashboard";
    }
    try {
      const client = getRpcClient(IdentityService);
      const orgRes = await client.listMyOrganizations({});
      const orgs = orgRes.organizations || [];
      const ownedOrg = orgs.find((o) => {
        if (o.id === "partner_community") return false;
        const roleUpper = (o.roleInOrg || "").toUpperCase();
        return roleUpper.includes("OWNER") || roleUpper.includes("ADMIN");
      });
      if (ownedOrg) {
        return `/organizations/${ownedOrg.slug || ownedOrg.id}/manage`;
      }
      const isOrgTA = orgs.some((o) => (o.roleInOrg || "").toUpperCase() === "TA");
      if (isOrgTA) {
        return "/ta/dashboard";
      }
    } catch {
      // Fallback to learner dashboard if org lookup fails
    }
    return "/learner/dashboard";
  };

  const form = useForm({
    defaultValues: {
      email: "",
      password: "",
    },
    onSubmit: async ({ value }) => {
      setSubmitting(true);
      setIsSuccessRedirecting(true);
      try {
        const res = await loginAction(value.email.trim(), value.password);

        if (res.success && res.user) {
          setAuth({
            userId: res.user.id,
            userName: res.user.fullName,
            userEmail: res.user.email,
            userRole: res.user.role,
            userAvatar: res.user.avatarUrl,
          });

          window.location.replace(await resolveDestinationUrl(res.user.role));
        } else {
          setIsSuccessRedirecting(false);
          setSubmitting(false);
          toast.error(res.error || "Đăng nhập thất bại. Vui lòng kiểm tra lại thông tin.");
        }
      } catch (err: unknown) {
        setIsSuccessRedirecting(false);
        setSubmitting(false);
        const msg =
          err instanceof Error
            ? err.message
            : "Đăng nhập thất bại. Vui lòng kiểm tra lại thông tin.";
        toast.error(msg);
      }
    },
  });

  const handleQuickLogin = async (email: string, _roleName: string) => {
    form.setFieldValue("email", email);
    form.setFieldValue("password", "123456");
    setQuickLoggingInEmail(email);
    setIsSuccessRedirecting(true);
    try {
      const res = await loginAction(email, "123456");
      if (res.success && res.user) {
        setAuth({
          userId: res.user.id,
          userName: res.user.fullName,
          userEmail: res.user.email,
          userRole: res.user.role,
          userAvatar: res.user.avatarUrl,
        });

        window.location.replace(await resolveDestinationUrl(res.user.role));
      } else {
        setIsSuccessRedirecting(false);
        setQuickLoggingInEmail(null);
        toast.error(res.error || "Đăng nhập thất bại.");
      }
    } catch (err: unknown) {
      setIsSuccessRedirecting(false);
      setQuickLoggingInEmail(null);
      const msg = err instanceof Error ? err.message : "Đăng nhập thất bại.";
      toast.error(msg);
    }
  };

  const isAnyLoading = submitting || !!quickLoggingInEmail || isSuccessRedirecting;

  return (
    <div className="w-full max-w-md relative">
      <Surface
        variant="bright"
        shape="3xl"
        padding="lg"
        className="shadow-xl relative overflow-hidden"
      >
        {/* Instant smooth redirect transition overlay */}
        {isSuccessRedirecting && (
          <div className="absolute inset-0 bg-background/95 backdrop-blur-md z-50 flex flex-col items-center justify-center space-y-4 p-6 text-center animate-in fade-in zoom-in-95 duration-200">
            <div className="w-14 h-14 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center shadow-inner">
              <Loader2 className="w-7 h-7 text-primary animate-spin" />
            </div>
            <div className="space-y-1">
              <h3 className="font-bold text-lg text-foreground">Đang vào hệ thống học tập…</h3>
              <p className="text-xs text-muted-foreground">
                Đang chuẩn bị không gian học tập của bạn
              </p>
            </div>
          </div>
        )}

        <Surface.Header className="text-center p-0 mb-8 space-y-2 flex flex-col items-center">
          <div className="flex justify-center mb-4">
            <BrandLogo size="md" />
          </div>
          <Surface.Title className="text-2xl font-bold text-on-surface text-balance text-center w-full">
            {"Đăng nhập tài khoản"}
          </Surface.Title>
          <Surface.Description className="text-sm text-on-surface-variant text-center text-pretty w-full">
            {searchParams.get("redirect")
              ? "Vui lòng đăng nhập để tiếp tục bài học"
              : "Chào mừng bạn trở lại với nền tảng LMS AI"}
          </Surface.Description>
        </Surface.Header>

        <Surface.Content className="p-0">
          {/* Google 1-Click Login Option */}
          <div className="space-y-4 mb-6">
            <GoogleAuthButton
              intent="login"
              disabled={isAnyLoading}
              text="Đăng nhập với Google"
              variant="outlined"
            />

            <div className="relative flex items-center justify-center">
              <div className="border-t border-border w-full absolute"></div>
              <span className="bg-card px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground relative z-10">
                Hoặc đăng nhập bằng Email
              </span>
            </div>
          </div>

          {/* Email & Password Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              form.handleSubmit();
            }}
            className="space-y-5"
          >
            {/* Email Field */}
            <form.Field
              name="email"
              validators={{
                onChange: ({ value }) => {
                  if (!value.trim()) {
                    return "Vui lòng điền đầy đủ các thông tin bắt buộc.";
                  }
                  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) {
                    return "Địa chỉ email không hợp lệ.";
                  }
                  return undefined;
                },
              }}
            >
              {(field) => {
                const hasError = field.state.meta.isTouched && field.state.meta.errors.length > 0;
                return (
                  <div className="space-y-1.5">
                    <Input
                      label="Địa chỉ Email"
                      id={field.name}
                      name={field.name}
                      type="email"
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder="learner@example.com"
                      autoComplete="username"
                      spellCheck={false}
                      disabled={isAnyLoading}
                      error={hasError ? String(field.state.meta.errors[0]) : undefined}
                      required
                    />
                  </div>
                );
              }}
            </form.Field>

            {/* Password Field */}
            <form.Field
              name="password"
              validators={{
                onChange: ({ value }) => {
                  if (!value) {
                    return "Vui lòng nhập mật khẩu.";
                  }
                  return undefined;
                },
              }}
            >
              {(field) => {
                const hasError = field.state.meta.isTouched && field.state.meta.errors.length > 0;
                return (
                  <div className="space-y-1.5">
                    <Input
                      label="Mật khẩu"
                      id={field.name}
                      name={field.name}
                      type={showPassword ? "text" : "password"}
                      value={field.state.value}
                      onBlur={field.handleBlur}
                      onChange={(e) => field.handleChange(e.target.value)}
                      placeholder="Nhập mật khẩu của bạn"
                      autoComplete="current-password"
                      disabled={isAnyLoading}
                      error={hasError ? String(field.state.meta.errors[0]) : undefined}
                      required
                      endAdornment={
                        <IconButton
                          type="button"
                          variant="standard"
                          size="xs"
                          tabIndex={-1}
                          onClick={() => setShowPassword(!showPassword)}
                          aria-label={showPassword ? "Ẩn mật khẩu" : "Hiển thị mật khẩu"}
                          className="text-muted-foreground hover:text-foreground mr-1"
                        >
                          {showPassword ? (
                            <EyeOff className="w-4 h-4" aria-hidden="true" />
                          ) : (
                            <Eye className="w-4 h-4" aria-hidden="true" />
                          )}
                        </IconButton>
                      }
                    />
                    <div className="flex justify-end pt-1">
                      <Link
                        href="/auth/forgot-password"
                        className="text-xs font-semibold text-primary hover:underline transition-colors"
                      >
                        Quên mật khẩu?
                      </Link>
                    </div>
                  </div>
                );
              }}
            </form.Field>

            <form.Subscribe selector={(state) => [state.canSubmit, state.isSubmitting]}>
              {([canSubmit]) => (
                <Button
                  type="submit"
                  disabled={isAnyLoading || !canSubmit}
                  size="sm"
                  className="w-full h-11 rounded-xl font-semibold text-sm shadow-md shadow-primary/25 flex items-center justify-center gap-2"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{"Đang đăng nhập…"}</span>
                    </>
                  ) : (
                    <span>{"Đăng nhập ngay"}</span>
                  )}
                </Button>
              )}
            </form.Subscribe>
          </form>

          {/* Quick Test Accounts Selector for Dev Mode */}
          {process.env.NODE_ENV !== "production" &&
            process.env.NEXT_PUBLIC_ENV !== "production" && (
              <div className="mt-6 p-4 rounded-2xl bg-muted/60 border border-border/80 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                    <Zap aria-hidden="true" className="w-4 h-4 text-amber-500 fill-amber-500" />
                    {"1-Click Đăng nhập nhanh"}
                  </span>
                  <span className="text-[10px] font-mono text-muted-foreground">
                    {"Mật khẩu: 123456"}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    {
                      label: "NGUYEN THANH PHONG",
                      email: "n22dccn158@student.ptithcm.edu.vn",
                      roleTag: "Học viên PTIT",
                    },
                    {
                      label: "Nguyễn Phong",
                      email: "phongnguyen.30604@gmail.com",
                      roleTag: "Giảng viên",
                    },
                    {
                      label: "Nguyễn Thanh Phong",
                      email: "ttxmath1110@gmail.com",
                      roleTag: "Quản trị viên",
                    },
                    {
                      label: "Prof. Andrew Ng",
                      email: "instructor@coursera.ai",
                      roleTag: "Giảng viên AI",
                    },
                    {
                      label: "PGS. TS. Trần Minh Tuấn",
                      email: "tuan.tran@neu.edu.vn",
                      roleTag: "Giảng viên Kinh tế",
                    },
                    {
                      label: "Học viên Cá nhân",
                      email: "learner@coursera.ai",
                      roleTag: "Learner",
                    },
                    {
                      label: "Trợ giảng Tổ chức",
                      email: "ta@coursera.ai",
                      roleTag: "Org TA",
                    },
                    {
                      label: "Quản trị viên Tổ chức",
                      email: "partner@coursera.ai",
                      roleTag: "Org Admin",
                    },
                    {
                      label: "Super Admin toàn sàn",
                      email: "admin@coursera.ai",
                      roleTag: "Super Admin",
                    },
                  ].map((acc) => {
                    const isCurrentLoading = quickLoggingInEmail === acc.email;
                    return (
                      <Button
                        key={acc.email}
                        type="button"
                        variant="outlined"
                        disabled={isAnyLoading}
                        onClick={() => handleQuickLogin(acc.email, acc.roleTag)}
                        className="w-full text-left p-2.5 h-auto rounded-xl bg-card border border-border hover:border-primary/80 hover:shadow-sm text-xs font-medium flex items-center justify-between group cursor-pointer transition-all duration-150 disabled:opacity-60 disabled:cursor-not-allowed justify-between"
                      >
                        <div className="min-w-0 flex-1 pr-1.5 text-left">
                          <div className="font-semibold text-foreground group-hover:text-primary min-w-0 truncate text-[11px]">
                            {acc.label}
                          </div>
                          <div className="text-[10px] font-mono text-muted-foreground min-w-0 truncate">
                            {acc.email}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 flex-shrink-0">
                          {isCurrentLoading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                          ) : (
                            <span className="text-[9px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                              {acc.roleTag}
                            </span>
                          )}
                        </div>
                      </Button>
                    );
                  })}
                </div>
              </div>
            )}

          <div className="mt-6 text-center pt-4 border-t border-border">
            <p className="text-sm text-muted-foreground">
              {"Chưa có tài khoản?"}{" "}
              <Link href="/auth/register" className="font-semibold text-primary hover:underline">
                {"Đăng ký miễn phí"}
              </Link>
            </p>
          </div>
        </Surface.Content>
      </Surface>
    </div>
  );
}

export default function LoginPage() {
  return (
    <main className="flex-1 flex items-center justify-center px-4 py-12 bg-surface text-on-surface">
      <Suspense
        fallback={
          <div aria-live="polite" className="text-muted-foreground text-sm">
            {"Đang tải…"}
          </div>
        }
      >
        <LoginFormContent />
      </Suspense>
    </main>
  );
}
