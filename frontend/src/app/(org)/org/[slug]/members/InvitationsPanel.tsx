"use client";

import { useState } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  useSentInvitationsQuery,
  useCancelInvitationMutation,
  useResendInvitationMutation,
  useMyOrganizationsQuery,
} from "@/lib/query_hooks";
import { InvitationType, InvitationStatus } from "@/gen/identity/v1/identity_pb";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { Surface } from "@/components/ui/Surface";
import { IconButton } from "@/components/ui/IconButton";
import { Table } from "@/components/ui/Table";
import { Progress } from "@/components/ui/Progress";
import { useToast } from "@/components/ui/Toast";
import {
  Mail,
  Copy,
  Check,
  XCircle,
  Clock,
  CheckCircle2,
  Inbox,
  RefreshCw,
  Trash2,
  ShieldAlert,
} from "lucide-react";

export function InvitationsPanel({ slug }: { slug: string }) {
  const { userRole, isSuperAdmin } = useAuth();
  const toast = useToast();
  const { data: myOrgs = [], isLoading: myOrgsLoading } = useMyOrganizationsQuery();

  const currentOrg = myOrgs.find((o) => o.slug === slug || o.id === slug);
  const roleUpper = (currentOrg?.roleInOrg || "").toUpperCase();
  const isOwnerOrAdmin =
    isSuperAdmin ||
    userRole === "3" ||
    (userRole || "").toUpperCase().includes("ADMIN") ||
    roleUpper.includes("ADMIN") ||
    roleUpper.includes("OWNER");

  const [copiedTokenId, setCopiedTokenId] = useState<string | null>(null);
  const [cancelingInvId, setCancelingInvId] = useState<string | null>(null);

  const {
    data: invitations = [],
    isLoading,
    refetch,
  } = useSentInvitationsQuery(InvitationType.ORGANIZATION_MEMBER, slug, {
    enabled: isOwnerOrAdmin,
  });
  const cancelMutation = useCancelInvitationMutation({
    onSuccess: () => {
      refetch();
      setCancelingInvId(null);
    },
  });
  const resendMutation = useResendInvitationMutation({
    onSuccess: (res) => {
      refetch();
      toast.success(res.message || "Đã xếp hàng gửi lại Email lời mời!");
    },
    onError: (err) => {
      toast.error(err.message || "Không thể gửi lại Email lời mời.");
    },
  });

  if (!isOwnerOrAdmin && myOrgsLoading) {
    return (
      <div className="flex items-center justify-center min-h-[30vh] text-muted-foreground gap-2">
        <Progress.Circular size="sm" />
        <span className="text-sm">Đang kiểm tra quyền truy cập tổ chức…</span>
      </div>
    );
  }

  if (!isOwnerOrAdmin) {
    return (
      <Surface variant="low" shape="2xl" className="p-12 text-center space-y-4 max-w-xl mx-auto">
        <div className="size-14 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto">
          <ShieldAlert className="size-7" aria-hidden="true" />
        </div>
        <h3 className="text-base font-bold text-foreground">Không có quyền quản trị</h3>
        <p className="text-xs text-muted-foreground">
          Bạn đang ở vai trò <strong>{currentOrg?.roleInOrg || "Giảng viên"}</strong>. Bạn không có
          quyền xem hoặc gửi lời mời gia nhập Tổ chức này.
        </p>
      </Surface>
    );
  }

  const handleCopyInviteLink = (invId: string, token: string) => {
    const link = `${window.location.origin}/invitations/${token}`;
    navigator.clipboard.writeText(link);
    setCopiedTokenId(invId);
    setTimeout(() => setCopiedTokenId(null), 2000);
  };

  const getStatusBadge = (status: InvitationStatus) => {
    switch (status) {
      case InvitationStatus.PENDING:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-warning/10 text-warning-text border border-warning/20">
            <Clock className="size-3" aria-hidden="true" />
            Đang chờ
          </span>
        );
      case InvitationStatus.ACCEPTED:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-success/10 text-success border border-success/20">
            <CheckCircle2 className="size-3" aria-hidden="true" />
            Đã chấp nhận
          </span>
        );
      case InvitationStatus.DECLINED:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-destructive/10 text-destructive border border-destructive/20">
            <XCircle className="size-3" aria-hidden="true" />
            Đã từ chối
          </span>
        );
      case InvitationStatus.CANCELLED:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-destructive/10 text-destructive border border-destructive/20">
            <XCircle className="size-3" aria-hidden="true" />
            Đã hủy
          </span>
        );
      case InvitationStatus.EXPIRED:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-muted text-muted-foreground border border-border">
            <Clock className="size-3" aria-hidden="true" />
            Hết hạn
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-bold bg-muted text-muted-foreground border border-border">
            {status || "Không xác định"}
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Invitations Table */}
      <Surface variant="low" shape="2xl" className="p-0 overflow-hidden">
        <div className="p-6 border-b border-border flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
              <Mail className="size-5 text-primary" aria-hidden="true" />
              Lời mời đã gửi ({invitations.length})
            </h2>
            <p className="text-xs text-muted-foreground">
              Theo dõi các lời mời gia nhập Tổ chức và sao chép link token gửi trực tiếp.
            </p>
          </div>
        </div>

        {isLoading ? (
          <div className="p-12 text-center text-muted-foreground flex flex-col items-center justify-center gap-3">
            <Progress.Circular size="md" />
            <p className="text-sm">Đang tải danh sách lời mời…</p>
          </div>
        ) : invitations.length === 0 ? (
          <div className="p-12 text-center text-muted-foreground space-y-2">
            <Inbox className="size-10 mx-auto opacity-40" aria-hidden="true" />
            <p className="text-sm font-medium">Chưa có lời mời nào được gửi.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table borderless>
              <Table.Header>
                <Table.Row>
                  <Table.Head className="px-6 py-3.5">Email Người nhận</Table.Head>
                  <Table.Head className="px-6 py-3.5">Vai trò mời</Table.Head>
                  <Table.Head className="px-6 py-3.5">Trạng thái</Table.Head>
                  <Table.Head className="px-6 py-3.5">Ngày tạo</Table.Head>
                  <Table.Head className="px-6 py-3.5 text-right">Thao tác</Table.Head>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {invitations.map((inv) => (
                  <Table.Row key={inv.id}>
                    <Table.Cell className="px-6 py-4 font-bold text-foreground">
                      {inv.inviteeEmail}
                    </Table.Cell>
                    <Table.Cell className="px-6 py-4 font-mono text-xs text-muted-foreground">
                      {inv.roleId || "INSTRUCTOR"}
                    </Table.Cell>
                    <Table.Cell className="px-6 py-4">{getStatusBadge(inv.status)}</Table.Cell>
                    <Table.Cell className="px-6 py-4 text-xs text-muted-foreground">
                      {inv.createdAt
                        ? new Date(inv.createdAt).toLocaleDateString("vi-VN")
                        : "Gần đây"}
                    </Table.Cell>
                    <Table.Cell className="px-6 py-4 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {(inv.status === InvitationStatus.PENDING ||
                          inv.status === InvitationStatus.EXPIRED) && (
                          <Button
                            type="button"
                            variant="outlined"
                            size="sm"
                            disabled={resendMutation.isPending}
                            onClick={() => resendMutation.mutate({ invitationId: inv.id })}
                            className="text-xs shrink-0"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${
                                resendMutation.isPending &&
                                resendMutation.variables?.invitationId === inv.id
                                  ? "animate-spin"
                                  : ""
                              }`}
                              aria-hidden="true"
                            />
                            Gửi lại Email
                          </Button>
                        )}

                        {inv.status === InvitationStatus.PENDING && inv.token && (
                          <Button
                            type="button"
                            variant="outlined"
                            size="sm"
                            onClick={() => handleCopyInviteLink(inv.id, inv.token)}
                            className="text-xs shrink-0"
                          >
                            {copiedTokenId === inv.id ? (
                              <Check className="size-3.5 text-success" aria-hidden="true" />
                            ) : (
                              <Copy className="size-3.5" aria-hidden="true" />
                            )}
                            {copiedTokenId === inv.id ? "Đã chép link!" : "Copy Link"}
                          </Button>
                        )}

                        {inv.status === InvitationStatus.PENDING && (
                          <IconButton
                            type="button"
                            variant="standard"
                            size="xs"
                            onClick={() => setCancelingInvId(inv.id)}
                            className="text-destructive hover:bg-destructive/10"
                            title="Hủy lời mời"
                            aria-label="Hủy lời mời gia nhập"
                          >
                            <Trash2 className="size-4" aria-hidden="true" />
                          </IconButton>
                        )}
                      </div>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table>
          </div>
        )}
      </Surface>

      {/* Cancel Invitation Confirm Dialog */}
      <Dialog.Root
        open={Boolean(cancelingInvId)}
        onOpenChange={(open: boolean) => {
          if (!open) setCancelingInvId(null);
        }}
      >
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Icon
              icon={<XCircle className="size-6 text-destructive" aria-hidden="true" />}
            />
            <Dialog.Title>Hủy Lời mời Gia nhập</Dialog.Title>
            <Dialog.Description>
              Bạn có chắc chắn muốn hủy lời mời này không? Người được mời sẽ không thể dùng link
              token này nữa.
            </Dialog.Description>
          </Dialog.Header>
          <Dialog.Footer>
            <Button variant="text" onClick={() => setCancelingInvId(null)}>
              Hủy
            </Button>
            <Button
              variant="filled"
              className="bg-destructive text-destructive-foreground hover:bg-destructive-hover active:bg-destructive-active"
              onClick={() => {
                if (cancelingInvId) cancelMutation.mutate({ invitationId: cancelingInvId });
              }}
              disabled={cancelMutation.isPending}
            >
              Hủy Lời Mời
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Root>
    </div>
  );
}
