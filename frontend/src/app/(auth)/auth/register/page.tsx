"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "@tanstack/react-form";
import {
  completeEmailRegistrationAction,
  completeGoogleRegistrationAction,
  sendEmailOtpAction,
  verifyEmailOtpAction,
} from "@/app/auth/actions";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/ui/Toast";
import { GoogleAuthButton } from "@/components/auth/GoogleAuthButton";
import { UserRole } from "@/gen/identity/v1/identity_pb";
import { clearPendingGoogleVerification, readPendingGoogleVerification } from "@/lib/google_oauth";
import { sanitizeRedirectPath } from "@/lib/safe_redirect";

import {
  User,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  ShieldCheck,
  ArrowLeft,
  Mail,
  Send,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { OTPField } from "@/components/ui/OTPField";
import { Progress } from "@/components/ui/Progress";
import { Surface } from "@/components/ui/Surface";
import { BrandLogo } from "@/components/ui/BrandLogo";

function RegisterContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const { setAuth } = useAuth();

  const initialEmail = (searchParams?.get("email") || "").trim();
  const inviteToken = (searchParams?.get("invite_token") || "").trim();
  const redirectTarget = sanitizeRedirectPath(
    searchParams?.get("redirect") || (inviteToken ? `/invitations/${inviteToken}` : null),
    "/",
  );

  const [step, setStep] = useState<1 | 2>(1);
  const [authMethod, setAuthMethod] = useState<"google" | "email">("google");
  const [verifiedEmail, setVerifiedEmail] = useState("");
  const [tempToken, setTempToken] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Email OTP state
  const [otpEmail, setOtpEmail] = useState(initialEmail);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpError, setOtpError] = useState("");

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(timer);
  }, [otpCooldown]);

  const handleSendOtp = async () => {
    const cleanEmail = otpEmail.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setOtpError("Vui lòng nhập địa chỉ email hợp lệ.");
      return;
    }
    setOtpError("");
    setOtpSending(true);
    try {
      const res = await sendEmailOtpAction(cleanEmail, "REGISTER");
      if (res.success) {
        setOtpSent(true);
        setOtpCooldown(res.resendCooldownSeconds || 60);
        toast.success(res.message || "Đã gửi mã xác thực OTP tới email của bạn.");
      } else {
        const msg = "error" in res && res.error ? res.error : "Không thể gửi mã OTP.";
        setOtpError(msg);
        toast.error(msg);
      }
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpSent) {
      await handleSendOtp();
      return;
    }
    const cleanEmail = otpEmail.trim();
    if (otpCode.trim().length !== 6) {
      setOtpError("Vui lòng nhập đủ 6 chữ số mã OTP.");
      return;
    }
    setOtpError("");
    setOtpVerifying(true);
    try {
      const res = await verifyEmailOtpAction(cleanEmail, otpCode, "REGISTER");
      if (res.success && "tempToken" in res && res.tempToken) {
        clearPendingGoogleVerification();
        setAuthMethod("email");
        setTempToken(res.tempToken);
        setVerifiedEmail(res.email || cleanEmail);
        form.setFieldValue(
          "fullName",
          res.fullName || (res.email || cleanEmail).split("@")[0] || "",
        );
        setStep(2);
        toast.success("Xác minh Email thành công! Hãy tạo mật khẩu của bạn.");
      } else {
        const msg = "error" in res && res.error ? res.error : "Mã OTP không hợp lệ.";
        setOtpError(msg);
        toast.error(msg);
      }
    } finally {
      setOtpVerifying(false);
    }
  };

  // Form for Step 2: Password setup & Profile completion
  const form = useForm({
    defaultValues: {
      fullName: "",
      password: "",
      confirmPassword: "",
    },
    onSubmit: async ({ value }) => {
      if (
        value.password.length < 6 ||
        !/[A-Z]/.test(value.password) ||
        !/[0-9]/.test(value.password)
      ) {
        toast.error("Mật khẩu chưa đạt yêu cầu bảo mật.");
        return;
      }

      if (value.password !== value.confirmPassword) {
        toast.error("Mật khẩu xác nhận không khớp.");
        return;
      }

      setSubmitting(true);
      try {
        const res =
          authMethod === "email"
            ? await completeEmailRegistrationAction(
                tempToken,
                value.password,
                value.fullName.trim(),
              )
            : await completeGoogleRegistrationAction(
                tempToken,
                value.password,
                value.fullName.trim(),
                UserRole.LEARNER,
              );

        if (res.success && res.user) {
          clearPendingGoogleVerification();
          setAuth({
            userId: res.user.id,
            userName: res.user.fullName,
            userEmail: res.user.email,
            userRole: res.user.role,
            userAvatar: res.user.avatarUrl,
          });

          toast.success("Đăng ký tài khoản thành công! Đang chuyển hướng…");
          setTimeout(() => {
            router.push(redirectTarget);
            router.refresh();
          }, 800);
        } else {
          toast.error(res.error || "Đăng ký thất bại. Vui lòng thử lại.");
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Đăng ký thất bại.";
        toast.error(msg);
      } finally {
        setSubmitting(false);
      }
    },
  });

  // Step 1 happens on /auth/google/callback; it hands the verified context back via sessionStorage.
  useEffect(() => {
    const pending = readPendingGoogleVerification("register");
    if (!pending) return;
    setAuthMethod("google");
    setTempToken(pending.tempToken);
    setVerifiedEmail(pending.email);
    form.setFieldValue("fullName", pending.fullName || pending.email.split("@")[0]);
    setStep(2);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, []);

  return (
    <main className="flex-1 flex items-center justify-center px-4 py-12 bg-surface text-on-surface">
      <div className="w-full max-w-md">
        <Surface variant="bright" shape="3xl" padding="lg" className="shadow-xl">
          <Surface.Header className="text-center p-0 mb-8 space-y-2">
            <div className="flex justify-center mb-4">
              <BrandLogo size="md" />
            </div>

            {/* Stepper Progress */}
            <div className="flex items-center justify-center gap-2 mb-2">
              <span
                className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                  step === 1
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                1. Xác minh Email
              </span>
              <span className="text-muted-foreground">→</span>
              <span
                className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                  step === 2
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                2. Tạo Mật khẩu
              </span>
            </div>

            <Surface.Title className="text-2xl font-bold text-on-surface text-balance text-center w-full">
              {step === 1 ? "Đăng ký tài khoản" : "Hoàn tất hồ sơ & Mật khẩu"}
            </Surface.Title>
            <Surface.Description className="text-sm text-on-surface-variant text-center max-w-sm mx-auto">
              {step === 1
                ? "Xác minh qua mã OTP gửi về Email hoặc tài khoản Google"
                : "Thiết lập mật khẩu để đăng nhập an toàn vào hệ thống"}
            </Surface.Description>
          </Surface.Header>

          <Surface.Content className="p-0">
            {step === 1 ? (
              /* STEP 1: EMAIL OTP OR GOOGLE VERIFICATION */
              <div className="space-y-5">
                <div className="p-3.5 rounded-2xl bg-muted/60 border border-border flex items-start gap-3">
                  <div className="w-9 h-9 rounded-full bg-success/10 text-success flex items-center justify-center shrink-0 mt-0.5">
                    <ShieldCheck aria-hidden="true" className="w-5 h-5" />
                  </div>
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-semibold text-foreground">
                      Xác minh Email chính chủ
                    </h3>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Nhận mã OTP 6 chữ số qua Email hoặc xác minh nhanh một chạm bằng Google.
                    </p>
                  </div>
                </div>

                {otpError && (
                  <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs font-medium">
                    {otpError}
                  </div>
                )}

                <form onSubmit={handleVerifyOtp} className="space-y-4">
                  <Input
                    label="Địa chỉ Email"
                    type="email"
                    value={otpEmail}
                    onChange={(e) => {
                      setOtpEmail(e.target.value);
                      if (otpError) setOtpError("");
                    }}
                    placeholder="name@example.com"
                    autoComplete="email"
                    startAdornment={<Mail aria-hidden="true" className="w-4 h-4" />}
                    disabled={otpSending || otpVerifying}
                  />

                  <Button
                    type="button"
                    variant={otpSent ? "outlined" : "filled"}
                    onClick={handleSendOtp}
                    disabled={otpSending || otpCooldown > 0 || !otpEmail.trim()}
                    className="w-full"
                    leadingIcon={<Send className="w-4 h-4" aria-hidden="true" />}
                  >
                    {otpSending
                      ? "Đang gửi mã OTP…"
                      : otpCooldown > 0
                        ? `Gửi lại mã sau ${otpCooldown}s`
                        : otpSent
                          ? "Gửi lại mã OTP"
                          : "Gửi mã xác thực OTP"}
                  </Button>

                  {otpSent && (
                    <div className="space-y-4 pt-2 border-t border-border animate-in fade-in">
                      <OTPField
                        label="Nhập mã xác thực 6 chữ số"
                        length={6}
                        value={otpCode}
                        onValueChange={(val) => {
                          setOtpCode(val);
                          if (otpError) setOtpError("");
                        }}
                        disabled={otpVerifying}
                        helperText="Mã có hiệu lực trong 10 phút. Kiểm tra cả hộp thư Spam nếu chưa thấy."
                      />

                      <Button
                        type="submit"
                        variant="filled"
                        disabled={otpVerifying || otpCode.trim().length !== 6}
                        className="w-full"
                      >
                        {otpVerifying ? "Đang xác minh OTP…" : "Xác nhận mã OTP & Tiếp tục"}
                      </Button>
                    </div>
                  )}
                </form>

                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-border" />
                  <span className="shrink mx-3 text-xs uppercase font-medium text-muted-foreground">
                    Hoặc
                  </span>
                  <div className="flex-grow border-t border-border" />
                </div>

                <GoogleAuthButton
                  intent="register"
                  text="Xác minh bằng Google"
                  variant="outlined"
                  className="py-3.5 text-sm"
                />

                <div className="text-center pt-4 border-t border-border">
                  <p className="text-sm text-muted-foreground">
                    Đã có tài khoản?{" "}
                    <Link href="/auth/login" className="font-semibold text-primary hover:underline">
                      Đăng nhập tại đây
                    </Link>
                  </p>
                </div>
              </div>
            ) : (
              /* STEP 2: PASSWORD CREATION */
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  form.handleSubmit();
                }}
                className="space-y-5"
              >
                {/* Hidden username field for browser password manager identity association */}
                <input
                  type="email"
                  name="username"
                  value={verifiedEmail}
                  autoComplete="username"
                  readOnly
                  tabIndex={-1}
                  aria-hidden="true"
                  className="sr-only"
                />

                {/* Verified Email Banner */}
                <div className="p-3 rounded-xl bg-success/10 border border-success/20 flex items-center justify-between">
                  <div className="flex items-center gap-2 overflow-hidden pr-2">
                    <CheckCircle2
                      aria-hidden="true"
                      className="w-5 h-5 text-success flex-shrink-0"
                    />
                    <div className="min-w-0 truncate">
                      <span className="text-[10px] uppercase font-bold text-success block tracking-wider">
                        Email đã xác minh Google
                      </span>
                      <span className="text-xs font-semibold text-foreground min-w-0 truncate block">
                        {verifiedEmail}
                      </span>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="text"
                    size="sm"
                    onClick={() => {
                      clearPendingGoogleVerification();
                      setStep(1);
                    }}
                    className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1 font-medium shrink-0"
                  >
                    <ArrowLeft aria-hidden="true" className="w-3.5 h-3.5" />
                    Đổi
                  </Button>
                </div>

                {/* Full Name Field */}
                <form.Field
                  name="fullName"
                  validators={{
                    onChange: ({ value }) => {
                      if (!value.trim()) return "Vui lòng nhập họ và tên.";
                      return undefined;
                    },
                  }}
                >
                  {(field) => {
                    const hasError =
                      field.state.meta.isTouched && field.state.meta.errors.length > 0;
                    return (
                      <Input
                        label="Họ và tên"
                        id={field.name}
                        name={field.name}
                        type="text"
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder="Nguyễn Văn A"
                        error={hasError ? String(field.state.meta.errors[0]) : undefined}
                        className="py-3 rounded-xl bg-muted"
                        required
                        startAdornment={<User aria-hidden="true" className="w-5 h-5" />}
                      />
                    );
                  }}
                </form.Field>

                {/* Password Field */}
                <form.Field
                  name="password"
                  validators={{
                    onChange: ({ value }) => {
                      if (!value) return "Vui lòng nhập mật khẩu dự phòng.";
                      if (value.length < 6) return "Mật khẩu phải chứa ít nhất 6 ký tự.";
                      return undefined;
                    },
                  }}
                >
                  {(field) => {
                    const hasError =
                      field.state.meta.isTouched && field.state.meta.errors.length > 0;
                    return (
                      <Input
                        label="Mật khẩu dự phòng"
                        id={field.name}
                        name={field.name}
                        type={showPassword ? "text" : "password"}
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder="Nhập mật khẩu (tối thiểu 6 ký tự)"
                        autoComplete="new-password"
                        error={hasError ? String(field.state.meta.errors[0]) : undefined}
                        className="py-3 rounded-xl bg-muted"
                        required
                        startAdornment={<Lock aria-hidden="true" className="w-5 h-5" />}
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
                              <EyeOff aria-hidden="true" className="w-5 h-5" />
                            ) : (
                              <Eye aria-hidden="true" className="w-5 h-5" />
                            )}
                          </IconButton>
                        }
                      />
                    );
                  }}
                </form.Field>

                {/* Confirm Password Field */}
                <form.Field
                  name="confirmPassword"
                  validators={{
                    onChange: ({ value }) => {
                      if (!value) return "Vui lòng nhập lại mật khẩu.";
                      return undefined;
                    },
                  }}
                >
                  {(field) => {
                    const hasError =
                      field.state.meta.isTouched && field.state.meta.errors.length > 0;
                    return (
                      <Input
                        label="Xác nhận mật khẩu"
                        id={field.name}
                        name={field.name}
                        type={showPassword ? "text" : "password"}
                        value={field.state.value}
                        onBlur={field.handleBlur}
                        onChange={(e) => field.handleChange(e.target.value)}
                        placeholder="Nhập lại mật khẩu để xác nhận"
                        autoComplete="new-password"
                        error={hasError ? String(field.state.meta.errors[0]) : undefined}
                        className="py-3 rounded-xl bg-muted"
                        required
                        startAdornment={<Lock aria-hidden="true" className="w-5 h-5" />}
                      />
                    );
                  }}
                </form.Field>

                {/* Submit Button */}
                <form.Subscribe selector={(state) => [state.canSubmit, state.isSubmitting]}>
                  {([canSubmit]) => (
                    <Button
                      type="submit"
                      disabled={submitting || !canSubmit}
                      variant="filled"
                      className="w-full py-3.5 rounded-xl font-semibold text-sm shadow-lg mt-2"
                    >
                      Hoàn tất Đăng ký & Đăng nhập
                    </Button>
                  )}
                </form.Subscribe>
              </form>
            )}
          </Surface.Content>
        </Surface>
      </div>
    </main>
  );
}

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <main className="flex-1 flex items-center justify-center px-4 py-12 bg-surface text-on-surface">
          <div className="flex flex-col items-center gap-3 text-muted-foreground">
            <Progress.Circular size="md" ariaLabel="Đang tải trang đăng ký" />
            <p className="text-sm">Đang tải…</p>
          </div>
        </main>
      }
    >
      <RegisterContent />
    </Suspense>
  );
}
