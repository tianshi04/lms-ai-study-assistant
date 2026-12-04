"use client";

import { useEffect, useState, useTransition, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Lock, ArrowLeft, CheckCircle2, ShieldCheck, KeyRound, Mail, Send } from "lucide-react";

import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { OTPField } from "@/components/ui/OTPField";
import { Surface } from "@/components/ui/Surface";
import { useToast } from "@/components/ui/Toast";
import { GoogleAuthButton } from "@/components/auth/GoogleAuthButton";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  completeResetPasswordAction,
  sendEmailOtpAction,
  verifyEmailOtpAction,
} from "@/app/auth/actions";
import { clearPendingGoogleVerification, readPendingGoogleVerification } from "@/lib/google_oauth";
import { sanitizeRedirectPath } from "@/lib/safe_redirect";

function ForgotPasswordContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTarget = sanitizeRedirectPath(searchParams?.get("redirect"), "/");

  const { setAuth } = useAuth();
  const toast = useToast();
  const [isPending, startTransition] = useTransition();

  // Step 1: Google Re-Auth Verification | Step 2: New Password Setup
  const [step, setStep] = useState<1 | 2>(1);
  const [tempToken, setTempToken] = useState("");
  const [userEmail, setUserEmail] = useState("");
  const [userName, setUserName] = useState("");

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  // Email OTP state
  const [otpEmail, setOtpEmail] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(timer);
  }, [otpCooldown]);

  const handleSendOtp = async () => {
    const cleanEmail = otpEmail.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg("Vui lòng nhập địa chỉ email hợp lệ.");
      return;
    }
    setErrorMsg("");
    setOtpSending(true);
    try {
      const res = await sendEmailOtpAction(cleanEmail, "RESET_PASSWORD");
      if (res.success) {
        setOtpSent(true);
        setOtpCooldown(res.resendCooldownSeconds || 60);
        toast.info(res.message || "Nếu email tồn tại, mã OTP đã được gửi.");
      } else {
        const msg = "error" in res && res.error ? res.error : "Không thể gửi mã OTP.";
        setErrorMsg(msg);
        toast.error(msg);
      }
    } finally {
      setOtpSending(false);
    }
  };

  const submitResetOtpVerification = async (rawCode: string) => {
    const cleanEmail = otpEmail.trim();
    const cleanCode = rawCode.replace(/\D/g, "").trim();
    if (cleanCode.length !== 6) {
      setErrorMsg("Vui lòng nhập đủ 6 chữ số mã OTP.");
      return;
    }
    if (otpVerifying) return;
    setErrorMsg("");
    setOtpVerifying(true);
    try {
      const res = await verifyEmailOtpAction(cleanEmail, cleanCode, "RESET_PASSWORD");
      if (res.success && "tempToken" in res && res.tempToken) {
        clearPendingGoogleVerification();
        setTempToken(res.tempToken);
        setUserEmail(res.email || cleanEmail);
        setUserName(res.fullName || cleanEmail.split("@")[0] || "");
        setStep(2);
        toast.success("Xác minh OTP thành công! Hãy đặt mật khẩu mới.");
      } else {
        const msg = "error" in res && res.error ? res.error : "Mã OTP không hợp lệ.";
        setErrorMsg(msg);
        toast.error(msg);
      }
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpSent) {
      await handleSendOtp();
      return;
    }
    await submitResetOtpVerification(otpCode);
  };

  // Step 1 happens on /auth/google/callback; it hands the verified context back via sessionStorage.
  useEffect(() => {
    const pending = readPendingGoogleVerification("reset");
    if (!pending) return;
    setTempToken(pending.tempToken);
    setUserEmail(pending.email);
    setUserName(pending.fullName);
    setStep(2);
  }, []);

  // Handle Step 2: Complete Password Reset
  const handleSubmitReset = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");

    if (newPassword.length < 6 || !/[A-Z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      setErrorMsg("Mật khẩu chưa đạt yêu cầu bảo mật.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setErrorMsg("Mật khẩu xác nhận không khớp.");
      return;
    }

    startTransition(async () => {
      const res = await completeResetPasswordAction(tempToken, newPassword);
      if (res.success && res.user) {
        clearPendingGoogleVerification();
        setAuth({
          userId: res.user.id,
          userName: res.user.fullName,
          userEmail: res.user.email,
          userRole: res.user.role,
          userAvatar: res.user.avatarUrl,
        });

        toast.success("Đặt lại mật khẩu thành công! Đang chuyển hướng…");
        router.push(redirectTarget);
        router.refresh();
      } else {
        const msg = res.error || "Cập nhật mật khẩu thất bại.";
        setErrorMsg(msg);
        toast.error(msg);
      }
    });
  };

  return (
    <main className="min-h-screen flex items-center justify-center p-4 sm:p-6 bg-surface text-on-surface">
      <Surface
        variant="bright"
        shape="3xl"
        padding="lg"
        className="w-full max-w-md space-y-6 shadow-xl"
      >
        {/* Header Section */}
        <Surface.Header className="text-center p-0 space-y-2">
          <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center mx-auto mb-3 shadow-inner">
            <KeyRound aria-hidden="true" className="w-6 h-6" />
          </div>
          <Surface.Title className="text-2xl font-bold tracking-tight text-on-surface">
            Quên mật khẩu?
          </Surface.Title>
          <Surface.Description className="text-sm text-on-surface-variant">
            {step === 1
              ? "Xác minh qua mã OTP Email hoặc Google để đặt lại mật khẩu mới"
              : `Xác nhận danh tính cho ${userEmail}`}
          </Surface.Description>
        </Surface.Header>

        <Surface.Content className="p-0 space-y-6">
          {/* Step Indicator */}
          <div className="flex items-center justify-center gap-3 text-xs font-semibold">
            <span
              className={`px-3 py-1 rounded-full flex items-center gap-1.5 transition-colors ${
                step === 1
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              <ShieldCheck aria-hidden="true" className="w-3.5 h-3.5" /> 1. Xác minh Email
            </span>
            <span className="text-muted-foreground">→</span>
            <span
              className={`px-3 py-1 rounded-full flex items-center gap-1.5 transition-colors ${
                step === 2
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              <Lock aria-hidden="true" className="w-3.5 h-3.5" /> 2. Mật khẩu mới
            </span>
          </div>

          {/* Error Alert (Step 2 or general) */}
          {errorMsg && step === 2 && (
            <div className="p-3.5 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-sm font-medium animate-in fade-in">
              {errorMsg}
            </div>
          )}

          {/* STEP 1: Email OTP or Google Verification */}
          {step === 1 && (
            <div className="space-y-5 pt-2">
              {!otpSent ? (
                <>
                  <form onSubmit={handleVerifyOtp} className="space-y-4">
                    <Input
                      label="Email tài khoản"
                      type="email"
                      value={otpEmail}
                      onChange={(e) => {
                        setOtpEmail(e.target.value);
                        if (errorMsg) setErrorMsg("");
                      }}
                      placeholder="name@gmail.com hoặc email trường .edu.vn"
                      autoComplete="email"
                      startAdornment={<Mail aria-hidden="true" className="w-4 h-4" />}
                      disabled={otpSending || isPending}
                      error={errorMsg || undefined}
                    />

                    <Button
                      type="submit"
                      variant="filled"
                      disabled={otpSending || !otpEmail.trim() || isPending}
                      className="w-full py-3"
                      leadingIcon={<Send className="w-4 h-4" aria-hidden="true" />}
                    >
                      {otpSending ? "Đang gửi mã OTP…" : "Nhận mã khôi phục OTP qua Email"}
                    </Button>
                  </form>

                  <div className="relative flex items-center py-1">
                    <div className="flex-grow border-t border-border" />
                    <span className="shrink mx-3 text-[11px] uppercase font-semibold tracking-wider text-muted-foreground">
                      Hoặc
                    </span>
                    <div className="flex-grow border-t border-border" />
                  </div>

                  <GoogleAuthButton
                    intent="reset"
                    disabled={isPending}
                    text="Xác minh bằng Google để đổi MK"
                    variant="outlined"
                  />
                </>
              ) : (
                <form onSubmit={handleVerifyOtp} className="space-y-5 animate-in fade-in">
                  <div className="p-3.5 rounded-2xl bg-primary/5 border border-primary/15 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                        <Mail aria-hidden="true" className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-muted-foreground">
                          Mã khôi phục gửi tới
                        </p>
                        <p className="text-sm font-semibold text-foreground truncate">{otpEmail}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setOtpSent(false);
                        setOtpCode("");
                        setErrorMsg("");
                      }}
                      disabled={otpVerifying}
                      className="text-xs font-semibold text-primary hover:underline shrink-0 cursor-pointer disabled:opacity-50"
                    >
                      Đổi email
                    </button>
                  </div>

                  <OTPField
                    label="Nhập mã xác thực 6 chữ số"
                    length={6}
                    autoFocusFirst
                    value={otpCode}
                    onValueChange={(val) => {
                      setOtpCode(val);
                      if (errorMsg) setErrorMsg("");
                    }}
                    onValueComplete={(val) => {
                      void submitResetOtpVerification(val);
                    }}
                    disabled={otpVerifying}
                    error={errorMsg || undefined}
                    helperText="Bạn có thể gõ trực tiếp hoặc dán (Ctrl+V / Cmd+V) cả 6 chữ số từ email."
                  />

                  <Button
                    type="submit"
                    variant="filled"
                    disabled={otpVerifying || otpCode.replace(/\D/g, "").length !== 6}
                    className="w-full py-3"
                  >
                    {otpVerifying ? "Đang xác minh mã OTP…" : "Xác nhận OTP & Đặt lại mật khẩu"}
                  </Button>

                  <div className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
                    <span>Chưa nhận được thư?</span>
                    {otpCooldown > 0 ? (
                      <span className="font-semibold tabular-nums text-foreground/80">
                        Gửi lại sau {otpCooldown}s
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={handleSendOtp}
                        disabled={otpSending || otpVerifying}
                        className="font-semibold text-primary hover:underline cursor-pointer disabled:opacity-50"
                      >
                        {otpSending ? "Đang gửi lại…" : "Gửi lại mã mới"}
                      </button>
                    )}
                  </div>
                </form>
              )}
            </div>
          )}

          {/* STEP 2: Password Reset Form */}
          {step === 2 && (
            <form onSubmit={handleSubmitReset} className="space-y-4 pt-2">
              {/* Hidden username field for browser password manager identity association */}
              <input
                type="email"
                name="username"
                value={userEmail}
                autoComplete="username"
                readOnly
                tabIndex={-1}
                aria-hidden="true"
                className="sr-only"
              />

              <div className="p-3.5 rounded-xl bg-primary/5 border border-primary/15 text-xs text-foreground flex items-center gap-2.5">
                <CheckCircle2 aria-hidden="true" className="w-4 h-4 text-primary shrink-0" />
                <div>
                  <span className="font-semibold block">{userName}</span>
                  <span className="text-muted-foreground">{userEmail}</span>
                </div>
              </div>

              <Input
                id="newPassword"
                label="Mật khẩu mới"
                type="password"
                autoComplete="new-password"
                placeholder="Nhập mật khẩu mới (tối thiểu 6 ký tự)"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                disabled={isPending}
                className="rounded-xl"
              />

              <Input
                id="confirmPassword"
                label="Xác nhận mật khẩu mới"
                type="password"
                autoComplete="new-password"
                placeholder="Nhập lại mật khẩu mới để xác nhận"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                disabled={isPending}
                className="rounded-xl"
              />

              <Button
                type="submit"
                variant="filled"
                disabled={isPending}
                className="w-full py-3 rounded-xl font-bold text-sm shadow-md"
              >
                Cập nhật mật khẩu & Đăng nhập
              </Button>
            </form>
          )}

          {/* Footer Navigation */}
          <div className="pt-4 border-t border-border text-center">
            <Link
              href="/auth/login"
              className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
            >
              <ArrowLeft aria-hidden="true" className="w-3.5 h-3.5" />
              <span>Quay lại Đăng nhập</span>
            </Link>
          </div>
        </Surface.Content>
      </Surface>
    </main>
  );
}

export default function ForgotPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-sm font-semibold text-muted-foreground">
          Đang tải…
        </div>
      }
    >
      <ForgotPasswordContent />
    </Suspense>
  );
}
