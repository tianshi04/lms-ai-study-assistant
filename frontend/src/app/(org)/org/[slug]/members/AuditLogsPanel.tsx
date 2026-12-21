"use client";

import {
  History,
  Inbox,
  ShieldAlert,
  UserCheck,
  UserMinus,
  UserPlus,
  RefreshCw,
} from "lucide-react";
import { OrganizationAuditAction } from "@/gen/identity/v1/identity_pb";
import { useAuth } from "@/components/providers/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Progress } from "@/components/ui/Progress";
import { Surface } from "@/components/ui/Surface";
import { Table } from "@/components/ui/Table";
import { formatOrgRoleLabel, isOrgOwner } from "@/lib/org_permissions";
import { useListOrganizationAuditLogsQuery, useMyOrganizationsQuery } from "@/lib/query_hooks";

function formatTimestamp(iso: string): string {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getActionMeta(action: OrganizationAuditAction): {
  label: string;
  variant: "success" | "warning" | "destructive" | "primary" | "muted";
  icon: typeof UserPlus;
} {
  switch (action) {
    case OrganizationAuditAction.MEMBER_JOINED:
      return { label: "Gia nhập", variant: "success", icon: UserPlus };
    case OrganizationAuditAction.MEMBER_LEFT:
      return { label: "Tự rời", variant: "warning", icon: UserMinus };
    case OrganizationAuditAction.MEMBER_KICKED:
      return { label: "Bị loại bỏ", variant: "destructive", icon: UserMinus };
    case OrganizationAuditAction.ROLE_CHANGED:
      return { label: "Đổi vai trò", variant: "primary", icon: RefreshCw };
    default:
      return { label: "Hoạt động", variant: "muted", icon: UserCheck };
  }
}

export function AuditLogsPanel({ slug }: { slug: string }) {
  const { userRole, isSuperAdmin } = useAuth();
  const { data: myOrgs = [], isLoading: myOrgsLoading } = useMyOrganizationsQuery();

  const currentOrg = myOrgs.find((o) => o.slug === slug || o.id === slug);
  const isOwnerOrAdmin =
    isSuperAdmin ||
    userRole === "3" ||
    (userRole || "").toUpperCase().includes("ADMIN") ||
    isOrgOwner(currentOrg);

  const {
    data: logs = [],
    isLoading,
    isError,
    error,
  } = useListOrganizationAuditLogsQuery(slug, { enabled: isOwnerOrAdmin });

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
      <Surface variant="low" shape="2xl" padding="lg" className="max-w-xl mx-auto">
        <div className="py-4 text-center space-y-4">
          <div className="size-14 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto">
            <ShieldAlert className="size-7" aria-hidden="true" />
          </div>
          <h3 className="text-base font-bold text-foreground">Không có quyền quản trị</h3>
          <p className="text-xs text-muted-foreground">
            Bạn đang ở vai trò <strong>{formatOrgRoleLabel(currentOrg?.roleInOrg)}</strong>. Chỉ Chủ
            sở hữu Tổ chức hoặc Quản trị viên hệ thống mới có quyền xem nhật ký biến động nhân sự.
          </p>
        </div>
      </Surface>
    );
  }

  return (
    <Surface variant="low" shape="2xl" padding="none">
      <div className="overflow-hidden rounded-2xl">
        <div className="p-6 border-b border-border flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
              <History className="size-5 text-primary" aria-hidden="true" />
              Nhật ký biến động nhân sự ({logs.length})
            </h2>
            <p className="text-xs text-muted-foreground">
              Lưu vết bất biến toàn bộ lịch sử gia nhập, thay đổi vai trò, tự rời và loại bỏ thành
              viên khỏi tổ chức.
            </p>
          </div>
        </div>

        {isLoading ? (
          <div className="p-12 text-center text-muted-foreground flex flex-col items-center justify-center gap-3">
            <Progress.Circular size="md" />
            <p className="text-sm">Đang tải nhật ký nhân sự…</p>
          </div>
        ) : isError ? (
          <div className="p-8 text-center text-sm text-destructive">
            Không thể tải nhật ký nhân sự: {error?.message || "Đã xảy ra lỗi."}
          </div>
        ) : logs.length === 0 ? (
          <div className="p-12 text-center text-muted-foreground space-y-2">
            <Inbox className="size-10 mx-auto opacity-40" aria-hidden="true" />
            <p className="text-sm font-medium">Chưa có biến động nhân sự nào được ghi nhận.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table borderless>
              <Table.Header>
                <Table.Row>
                  <Table.Head>Thời gian</Table.Head>
                  <Table.Head>Hành động</Table.Head>
                  <Table.Head>Người thực hiện</Table.Head>
                  <Table.Head>Thành viên chịu tác động</Table.Head>
                  <Table.Head>Chi tiết</Table.Head>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {logs.map((entry) => {
                  const meta = getActionMeta(entry.action);
                  const Icon = meta.icon;
                  return (
                    <Table.Row key={entry.id}>
                      <Table.Cell>
                        <span className="text-xs font-mono text-muted-foreground whitespace-nowrap">
                          {formatTimestamp(entry.createdAt)}
                        </span>
                      </Table.Cell>
                      <Table.Cell>
                        <div className="whitespace-nowrap">
                          <Badge size="pill" variant={meta.variant} className="gap-1">
                            <Icon className="size-3" aria-hidden="true" />
                            {meta.label}
                          </Badge>
                        </div>
                      </Table.Cell>
                      <Table.Cell>
                        <span className="font-semibold text-foreground text-sm">
                          {entry.actorName || entry.actorId || "Hệ thống"}
                        </span>
                      </Table.Cell>
                      <Table.Cell>
                        <span className="font-semibold text-foreground text-sm">
                          {entry.targetUserName || entry.targetUserId || "Thành viên"}
                        </span>
                      </Table.Cell>
                      <Table.Cell>
                        <span className="text-xs text-muted-foreground">
                          {entry.details || "—"}
                        </span>
                      </Table.Cell>
                    </Table.Row>
                  );
                })}
              </Table.Body>
            </Table>
          </div>
        )}
      </div>
    </Surface>
  );
}
