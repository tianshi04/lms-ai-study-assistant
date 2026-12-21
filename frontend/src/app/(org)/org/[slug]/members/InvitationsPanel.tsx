"use client";

import { useMemo, useState } from "react";
import { useAuth } from "@/components/providers/AuthProvider";
import {
  useSentInvitationsQuery,
  useCancelInvitationMutation,
  useResendInvitationMutation,
  useMyOrganizationsQuery,
} from "@/lib/query_hooks";
import { InvitationType, InvitationStatus } from "@/gen/identity/v1/identity_pb";
import { formatOrgRoleLabel, isOrgOwner } from "@/lib/org_permissions";
import { Badge } from "@/components/ui/Badge";
import { Chip } from "@/components/ui/Chip";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { Surface } from "@/components/ui/Surface";
import { IconButton } from "@/components/ui/IconButton";
import { Table } from "@/components/ui/Table";
import { Progress } from "@/components/ui/Progress";
import { useToast } from "@/components/ui/Toast";
import {
  Mail,
  XCircle,
  Clock,
  CheckCircle2,
  Inbox,
  RefreshCw,
  Trash2,
  ShieldAlert,
  KeyRound,
  Users,
} from "lucide-react";

type InvitationTypeFilter = "all" | "member" | "seat";

export function InvitationsPanel({ slug }: { slug: string }) {
  const { userRole, isSuperAdmin } = useAuth();
  const toast = useToast();
  const { data: myOrgs = [], isLoading: myOrgsLoading } = useMyOrganizationsQuery();

  const currentOrg = myOrgs.find((o) => o.slug === slug || o.id === slug);
  const isOwnerOrAdmin =
    isSuperAdmin ||
    userRole === "3" ||
    (userRole || "").toUpperCase().includes("ADMIN") ||
    isOrgOwner(currentOrg);

  const [typeFilter, setTypeFilter] = useState<InvitationTypeFilter>("all");
  const [cancelingInvId, setCancelingInvId] = useState<string | null>(null);

  const {
    data: invitations = [],
    isLoading,
    refetch,
  } = useSentInvitationsQuery(InvitationType.UNSPECIFIED, slug, {
    enabled: isOwnerOrAdmin,
  });

  const filteredInvitations = useMemo(() => {
    if (typeFilter === "member") {
      return invitations.filter((i) => i.type === InvitationType.ORGANIZATION_MEMBER);
    }
    if (typeFilter === "seat") {
      return invitations.filter((i) => i.type === InvitationType.ENTERPRISE_SEAT);
    }
    return invitations;
  }, [invitations, typeFilter]);

  const memberCount = useMemo(
    () => invitations.filter((i) => i.type === InvitationType.ORGANIZATION_MEMBER).length,
    [invitations],
  );
  const seatCount = useMemo(
    () => invitations.filter((i) => i.type === InvitationType.ENTERPRISE_SEAT).length,
    [invitations],
  );

  const cancelMutation = useCancelInvitationMutation({
    onSuccess: () => {
      refetch();
      setCancelingInvId(null);
      toast.success("Đã hủy lời mời thành công.");
    },
    onError: (err) => {
      toast.error(err.message || "Không thể hủy lời mời.");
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
          Bạn đang ở vai trò <strong>{formatOrgRoleLabel(currentOrg?.roleInOrg)}</strong>. Bạn không
          có quyền xem hoặc quản lý lời mời của Tổ chức này.
        </p>
      </Surface>
    );
  }

  const getStatusBadge = (status: InvitationStatus) => {
    switch (status) {
      case InvitationStatus.PENDING:
        return (
          <Badge size="pill" variant="warning" className="gap-1">
            <Clock className="size-3" aria-hidden="true" />
            Đang chờ
          </Badge>
        );
      case InvitationStatus.ACCEPTED:
        return (
          <Badge size="pill" variant="success" className="gap-1">
            <CheckCircle2 className="size-3" aria-hidden="true" />
            Đã chấp nhận
          </Badge>
        );
      case InvitationStatus.DECLINED:
        return (
          <Badge size="pill" variant="destructive" className="gap-1">
            <XCircle className="size-3" aria-hidden="true" />
            Đã từ chối
          </Badge>
        );
      case InvitationStatus.CANCELLED:
        return (
          <Badge size="pill" variant="destructive" className="gap-1">
            <XCircle className="size-3" aria-hidden="true" />
            Đã hủy
          </Badge>
        );
      case InvitationStatus.EXPIRED:
        return (
          <Badge size="pill" variant="muted" className="gap-1">
            <Clock className="size-3" aria-hidden="true" />
            Hết hạn
          </Badge>
        );
      default:
        return (
          <Badge size="pill" variant="muted">
            {status || "Không xác định"}
          </Badge>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Invitations Table */}
      <Surface variant="low" shape="2xl" className="p-0 overflow-hidden">
        <div className="p-6 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
              <Mail className="size-5 text-primary" aria-hidden="true" />
              Lời mời đã gửi ({filteredInvitations.length})
            </h2>
            <p className="text-xs text-muted-foreground">
              Theo dõi toàn bộ lời mời gia nhập Tổ chức và cấp Suất học Doanh nghiệp, gửi lại email
              hoặc hủy lời mời đang chờ.
            </p>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <Chip
              variant="filter"
              selected={typeFilter === "all"}
              onClick={() => setTypeFilter("all")}
            >
              Tất cả ({invitations.length})
            </Chip>
            <Chip
              variant="filter"
              selected={typeFilter === "member"}
              onClick={() => setTypeFilter("member")}
            >
              Thành viên ({memberCount})
            </Chip>
            <Chip
              variant="filter"
              selected={typeFilter === "seat"}
              onClick={() => setTypeFilter("seat")}
            >
              Suất học ({seatCount})
            </Chip>
          </div>
        </div>

        {isLoading ? (
          <div className="p-12 text-center text-muted-foreground flex flex-col items-center justify-center gap-3">
            <Progress.Circular size="md" />
            <p className="text-sm">Đang tải danh sách lời mời…</p>
          </div>
        ) : filteredInvitations.length === 0 ? (
          <div className="p-12 text-center text-muted-foreground space-y-2">
            <Inbox className="size-10 mx-auto opacity-40" aria-hidden="true" />
            <p className="text-sm font-medium">Chưa có lời mời nào trong mục này.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table borderless>
              <Table.Header>
                <Table.Row>
                  <Table.Head className="px-6 py-3.5">Email Người nhận</Table.Head>
                  <Table.Head className="px-6 py-3.5">Loại &amp; Vai trò</Table.Head>
                  <Table.Head className="px-6 py-3.5">Trạng thái</Table.Head>
                  <Table.Head className="px-6 py-3.5">Ngày tạo</Table.Head>
                  <Table.Head className="px-6 py-3.5 text-right">Thao tác</Table.Head>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {filteredInvitations.map((inv) => {
                  const isSeatInvite = inv.type === InvitationType.ENTERPRISE_SEAT;
                  return (
                    <Table.Row key={inv.id}>
                      <Table.Cell className="px-6 py-4">
                        <p className="font-bold text-foreground">{inv.inviteeEmail}</p>
                        {inv.inviterName && (
                          <p className="text-xs text-muted-foreground">
                            Người gửi: {inv.inviterName}
                          </p>
                        )}
                      </Table.Cell>
                      <Table.Cell className="px-6 py-4">
                        {isSeatInvite ? (
                          <Badge size="pill" variant="warning" className="gap-1 font-mono">
                            <KeyRound className="size-3" aria-hidden="true" />
                            Seat: {inv.targetId}
                          </Badge>
                        ) : (
                          <Badge size="pill" variant="primary" className="gap-1">
                            <Users className="size-3" aria-hidden="true" />
                            {formatOrgRoleLabel(inv.roleId || "INSTRUCTOR")}
                          </Badge>
                        )}
                      </Table.Cell>
                      <Table.Cell className="px-6 py-4">{getStatusBadge(inv.status)}</Table.Cell>
                      <Table.Cell className="px-6 py-4 text-xs text-muted-foreground whitespace-nowrap">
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
                                className={`size-3.5 ${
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

                          {inv.status === InvitationStatus.PENDING && (
                            <IconButton
                              type="button"
                              variant="standard"
                              size="xs"
                              onClick={() => setCancelingInvId(inv.id)}
                              className="text-destructive hover:bg-destructive/10"
                              title="Hủy lời mời"
                              aria-label="Hủy lời mời"
                            >
                              <Trash2 className="size-4" aria-hidden="true" />
                            </IconButton>
                          )}
                        </div>
                      </Table.Cell>
                    </Table.Row>
                  );
                })}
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
            <Dialog.Title>Hủy Lời mời</Dialog.Title>
            <Dialog.Description>
              Bạn có chắc chắn muốn hủy lời mời này không? Người được mời sẽ không thể sử dụng liên
              kết trong email nữa.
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
