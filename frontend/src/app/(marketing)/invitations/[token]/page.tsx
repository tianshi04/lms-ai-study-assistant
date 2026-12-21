"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useGetInvitationByTokenQuery, useRespondToInvitationMutation } from "@/lib/query_hooks";
import { InvitationAction, InvitationStatus, InvitationType } from "@/gen/identity/v1/identity_pb";
import { useAuth } from "@/components/providers/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Surface } from "@/components/ui/Surface";
import { Progress } from "@/components/ui/Progress";
import {
  Mail,
  CheckCircle2,
  XCircle,
  Clock,
  Building2,
  BookOpen,
  Award,
  ArrowRight,
  LogOut,
} from "lucide-react";

function AcceptInvitationContent() {
  const params = useParams();
  const token = (params?.token as string) || "";
  const router = useRouter();
  const { userEmail, isAuthenticated, logout } = useAuth();
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  const { data: invitation, isLoading, isError, error } = useGetInvitationByTokenQuery(token);

  const respondMutation = useRespondToInvitationMutation({
    onSuccess: (data, variables) => {
      if (data.success) {
        const isAccepted = variables.action === InvitationAction.ACCEPT;
        setFeedback({
          type: "success",
          message:
            data.message ||
            (isAccepted ? "Đã chấp nhận lời mời thành công!" : "Đã từ chối lời mời."),
        });
        if (redirectTimerRef.current) {
          clearTimeout(redirectTimerRef.current);
        }
        redirectTimerRef.current = setTimeout(() => {
          if (!isAccepted) {
            router.push("/my-learning");
            return;
          }
          const targetId = invitation?.targetId;
          if (invitation?.type === InvitationType.ORGANIZATION_MEMBER) {
            router.push("/org");
          } else if (invitation?.type === InvitationType.COURSE_CO_INSTRUCTOR && targetId) {
            router.push(`/studio/courses/${targetId}/curriculum`);
          } else {
            router.push("/my-learning");
          }
        }, 1200);
      } else {
        setFeedback({
          type: "error",
          message: data.message || "Không thể xử lý lời mời.",
        });
      }
    },
    onError: (err) => {
      setFeedback({
        type: "error",
        message: err.message || "Đã xảy ra lỗi khi phản hồi lời mời.",
      });
    },
  });

  const handleAction = (action: InvitationAction) => {
    if (!invitation) return;
    setFeedback(null);
    respondMutation.mutate({
      invitationId: invitation.id,
      action,
      token,
    });
  };

  const getTargetIcon = (type: InvitationType) => {
    if (type === InvitationType.ORGANIZATION_MEMBER)
      return <Building2 className="size-8 text-primary" aria-hidden="true" />;
    if (type === InvitationType.COURSE_CO_INSTRUCTOR)
      return <BookOpen className="size-8 text-primary" aria-hidden="true" />;
    return <Award className="size-8 text-primary" aria-hidden="true" />;
  };

  const getVietnameseStatus = (status: InvitationStatus) => {
    switch (status) {
      case InvitationStatus.PENDING:
        return "Đang chờ";
      case InvitationStatus.ACCEPTED:
        return "Đã chấp nhận";
      case InvitationStatus.DECLINED:
        return "Đã từ chối";
      case InvitationStatus.CANCELLED:
        return "Đã hủy";
      case InvitationStatus.EXPIRED:
        return "Đã hết hạn";
      default:
        return "Không xác định";
    }
  };

  const getInactiveStatusMessage = (status: InvitationStatus) => {
    switch (status) {
      case InvitationStatus.ACCEPTED:
        return "Lời mời này đã được chấp nhận trước đó.";
      case InvitationStatus.DECLINED:
        return "Lời mời này đã bị từ chối.";
      case InvitationStatus.CANCELLED:
        return "Lời mời này đã bị quản trị viên hủy.";
      case InvitationStatus.EXPIRED:
        return "Lời mời này đã hết hạn. Vui lòng liên hệ người mời để được gửi lại.";
      default:
        return "Lời mời này không còn khả dụng.";
    }
  };

  const getAcceptedDestination = () => {
    if (!invitation) return "/my-learning";
    if (invitation.type === InvitationType.ORGANIZATION_MEMBER) return "/org";
    if (invitation.type === InvitationType.COURSE_CO_INSTRUCTOR && invitation.targetId) {
      return `/studio/courses/${invitation.targetId}/curriculum`;
    }
    return "/my-learning";
  };

  const invitePath = `/invitations/${token}`;
  const isPending = invitation?.status === InvitationStatus.PENDING;
  const hasExistingAccount = Boolean(invitation?.inviteeId);
  const authHref = invitation
    ? hasExistingAccount
      ? `/auth/login?email=${encodeURIComponent(invitation.inviteeEmail)}&redirect=${encodeURIComponent(invitePath)}`
      : `/auth/register?email=${encodeURIComponent(invitation.inviteeEmail)}&redirect=${encodeURIComponent(invitePath)}`
    : "/auth/login";
  const isEmailMatched = Boolean(
    invitation && userEmail && userEmail.toLowerCase() === invitation.inviteeEmail.toLowerCase(),
  );

  return (
    <div className="min-h-screen bg-background flex flex-col justify-center items-center p-4">
      <Surface variant="low" shape="2xl" className="max-w-md w-full p-6 text-foreground space-y-6">
        <Surface.Header className="flex flex-col items-center text-center space-y-2 p-0">
          <div className="p-3 rounded-full bg-primary/10 mb-2">
            <Mail className="size-8 text-primary" aria-hidden="true" />
          </div>
          <Surface.Title className="text-2xl font-bold tracking-tight text-on-surface">
            Lời mời tham gia
          </Surface.Title>
          <Surface.Description className="text-sm text-on-surface-variant">
            Hệ thống đào tạo trực tuyến LMS
          </Surface.Description>
        </Surface.Header>

        <Surface.Content className="p-0 space-y-6">
          {isLoading && (
            <div className="flex flex-col items-center justify-center py-8 space-y-3">
              <Progress.Circular size="md" />
              <p className="text-sm text-muted-foreground">Đang tải thông tin lời mời…</p>
            </div>
          )}

          {isError && (
            <div className="p-4 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-sm text-center space-y-2">
              <XCircle className="size-6 mx-auto" aria-hidden="true" />
              <p>{error?.message || "Lời mời không hợp lệ hoặc đã hết hạn."}</p>
              <Link href="/" className="inline-block text-xs font-semibold underline mt-2">
                Trở về Trang chủ
              </Link>
            </div>
          )}

          {invitation && !isLoading && (
            <div className="space-y-6">
              <div className="flex items-center space-x-4 p-4 rounded-lg bg-muted/50 border border-border">
                <div className="p-2 rounded-md bg-background shadow-xs">
                  {getTargetIcon(invitation.type)}
                </div>
                <div className="flex-1 min-w-0">
                  <h2 className="text-base font-semibold truncate">
                    {invitation.targetName || "Mục tiêu lời mời"}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Gửi bởi:{" "}
                    <span className="font-medium text-foreground">
                      {invitation.inviterName || invitation.inviterEmail}
                    </span>
                  </p>
                </div>
              </div>

              {invitation.message && (
                <div className="p-3 rounded-md bg-background border border-border text-sm italic text-muted-foreground">
                  &ldquo;{invitation.message}&rdquo;
                </div>
              )}

              <div className="space-y-1 text-xs text-muted-foreground border-t border-border pt-4">
                <div className="flex justify-between">
                  <span>Dành cho Email:</span>
                  <span className="font-medium text-foreground">{invitation.inviteeEmail}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span>Trạng thái:</span>
                  <span className="inline-flex items-center gap-1 font-semibold text-primary">
                    <Clock className="size-3.5" aria-hidden="true" />{" "}
                    {getVietnameseStatus(invitation.status)}
                  </span>
                </div>
              </div>

              {feedback && (
                <div
                  className={`p-3 rounded-md text-sm text-center flex items-center justify-center gap-2 ${
                    feedback.type === "success"
                      ? "bg-success/10 text-success border border-success/20"
                      : "bg-destructive/10 text-destructive border border-destructive/20"
                  }`}
                >
                  {feedback.type === "success" ? (
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                  ) : (
                    <XCircle className="size-4" aria-hidden="true" />
                  )}
                  <span>{feedback.message}</span>
                </div>
              )}

              {feedback?.type === "success" ? null : !isPending ? (
                <div className="space-y-3 pt-2 text-center">
                  <div className="p-3 rounded-md bg-muted/60 border border-border text-xs text-muted-foreground">
                    {getInactiveStatusMessage(invitation.status)}
                  </div>
                  <Button
                    variant="outlined"
                    className="w-full"
                    render={
                      <Link
                        href={
                          invitation.status === InvitationStatus.ACCEPTED &&
                          isAuthenticated &&
                          isEmailMatched
                            ? getAcceptedDestination()
                            : isAuthenticated
                              ? "/my-learning"
                              : "/"
                        }
                      />
                    }
                  >
                    {invitation.status === InvitationStatus.ACCEPTED &&
                    isAuthenticated &&
                    isEmailMatched
                      ? "Đi tới không gian làm việc"
                      : isAuthenticated
                        ? "Về việc học của tôi"
                        : "Trở về trang chủ"}
                  </Button>
                </div>
              ) : !isAuthenticated ? (
                <div className="space-y-3 pt-2">
                  <p className="text-xs text-center text-muted-foreground">
                    {hasExistingAccount ? (
                      <>
                        Email <strong className="text-foreground">{invitation.inviteeEmail}</strong>{" "}
                        đã có tài khoản trên hệ thống. Vui lòng đăng nhập để nhận lời mời này.
                      </>
                    ) : (
                      <>
                        Email <strong className="text-foreground">{invitation.inviteeEmail}</strong>{" "}
                        chưa có tài khoản trên hệ thống. Vui lòng đăng ký tài khoản để nhận lời mời
                        này.
                      </>
                    )}
                  </p>
                  <Button
                    variant="filled"
                    className="w-full"
                    trailingIcon={<ArrowRight className="size-4" aria-hidden="true" />}
                    render={<Link href={authHref} />}
                  >
                    {hasExistingAccount
                      ? "Đăng nhập để nhận lời mời"
                      : "Đăng ký tài khoản để nhận lời mời"}
                  </Button>
                </div>
              ) : !isEmailMatched ? (
                <div className="p-3 rounded-md bg-warning/10 border border-warning/20 text-warning-text text-xs text-center space-y-3">
                  <div className="space-y-1">
                    <p>
                      Bạn đang đăng nhập bằng tài khoản <strong>{userEmail}</strong>. Lời mời này
                      gửi tới <strong>{invitation.inviteeEmail}</strong>.
                    </p>
                    <p className="text-muted-foreground">
                      Vui lòng đăng xuất và {hasExistingAccount ? "đăng nhập" : "đăng ký"} bằng đúng
                      email được mời.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outlined"
                    size="sm"
                    loading={switchingAccount}
                    loadingText="Đang chuyển tài khoản…"
                    leadingIcon={<LogOut className="size-4" aria-hidden="true" />}
                    onClick={() => {
                      setSwitchingAccount(true);
                      void logout(authHref);
                    }}
                    className="w-full"
                  >
                    {hasExistingAccount
                      ? "Đăng xuất & đăng nhập tài khoản khác"
                      : "Đăng xuất & đăng ký bằng email được mời"}
                  </Button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 pt-2">
                  <Button
                    type="button"
                    variant="outlined"
                    disabled={respondMutation.isPending}
                    onClick={() => handleAction(InvitationAction.DECLINE)}
                    className="w-full"
                  >
                    Từ chối
                  </Button>
                  <Button
                    type="button"
                    disabled={respondMutation.isPending}
                    onClick={() => handleAction(InvitationAction.ACCEPT)}
                    className="w-full"
                  >
                    Chấp nhận
                  </Button>
                </div>
              )}
            </div>
          )}
        </Surface.Content>
      </Surface>
    </div>
  );
}

export default function AcceptInvitationPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-background flex flex-col justify-center items-center p-4 text-muted-foreground">
          <Progress.Circular size="md" className="mb-2" />
          <p className="text-sm">Đang tải thông tin lời mời…</p>
        </div>
      }
    >
      <AcceptInvitationContent />
    </Suspense>
  );
}
