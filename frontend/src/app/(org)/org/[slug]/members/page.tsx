"use client";

import { use, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/components/providers/AuthProvider";
import { useIsMobile } from "@/lib/hooks/useIsMobile";
import {
  useOrganizationMembersQuery,
  useAddOrganizationMemberMutation,
  useRemoveOrganizationMemberMutation,
  useCreateInvitationMutation,
  usePartnersQuery,
  useMyOrganizationsQuery,
} from "@/lib/query_hooks";
import { InvitationType } from "@/gen/identity/v1/identity_pb";
import { mapConnectError } from "@/lib/connect_error_mapper";
import { formatOrgRoleLabel, isOrgOwner } from "@/lib/org_permissions";
import { OrgHeaderNav } from "../components/OrgHeaderNav";
import { usePageAction } from "@/lib/ai_page_actions";
import { Button } from "@/components/ui/Button";
import { Surface } from "@/components/ui/Surface";
import { IconButton } from "@/components/ui/IconButton";
import { Table } from "@/components/ui/Table";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Select } from "@/components/ui/Select";
import { Dialog } from "@/components/ui/Dialog";
import { Tooltip } from "@/components/ui/Tooltip";
import { useToast } from "@/components/ui/Toast";

import { Progress } from "@/components/ui/Progress";
import { Avatar } from "@/components/ui/Avatar";
import { Tabs } from "@/components/ui/Tabs";
import { AuditLogsPanel } from "./AuditLogsPanel";
import { InvitationsPanel } from "./InvitationsPanel";
import {
  Users,
  UserPlus,
  Trash2,
  Shield,
  CheckCircle2,
  Search,
  Copy,
  Check,
  Mail,
  History,
  LogOut,
} from "lucide-react";

type MembersTab = "members" | "invitations" | "audit";

function normalizeOrgRoleCode(roleStr?: string): "OWNER" | "INSTRUCTOR" | "TA" | "MEMBER" {
  const upper = (roleStr || "").trim().toUpperCase();
  if (upper.includes("OWNER") || upper.includes("ADMIN")) return "OWNER";
  if (upper.includes("INSTRUCTOR")) return "INSTRUCTOR";
  if (upper === "TA" || upper.split("_").includes("TA")) return "TA";
  return "MEMBER";
}

function OrgMembersContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const router = useRouter();
  const searchParams = useSearchParams();
  const toast = useToast();
  const { userId: currentUserId, userRole, isSuperAdmin } = useAuth();
  const { data: myOrgs = [] } = useMyOrganizationsQuery();

  const currentOrg = myOrgs.find((o) => o.slug === slug || o.id === slug);
  const isOwnerOrAdmin =
    isSuperAdmin ||
    userRole === "3" ||
    (userRole || "").toUpperCase().includes("ADMIN") ||
    isOrgOwner(currentOrg);

  const rawTab = (searchParams.get("tab") || "").toLowerCase();
  const initialTab: MembersTab =
    rawTab === "invitations" && isOwnerOrAdmin
      ? "invitations"
      : rawTab === "audit" && isOwnerOrAdmin
        ? "audit"
        : "members";

  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState<MembersTab>(initialTab);
  const isMobile = useIsMobile();
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("INSTRUCTOR");
  const [inviteMsg, setInviteMsg] = useState("");
  const [inviteFeedback, setInviteFeedback] = useState<{
    type: "success" | "error";
    text: string;
    token?: string;
  } | null>(null);

  const [copiedToken, setCopiedToken] = useState(false);
  const [removingMember, setRemovingMember] = useState<{
    userId: string;
    memberName: string;
  } | null>(null);
  const [isLeaveConfirmOpen, setIsLeaveConfirmOpen] = useState(false);
  const [updatingRoleUserId, setUpdatingRoleUserId] = useState<string | null>(null);

  const { data: members = [], isLoading, refetch } = useOrganizationMembersQuery(slug);

  const myMemberRecord = members.find((m) => m.userId === currentUserId);
  const activeOwnerCount = members.filter(
    (m) =>
      normalizeOrgRoleCode(m.roleId || m.roleName) === "OWNER" &&
      (m.status || "ACTIVE").toUpperCase() === "ACTIVE",
  ).length;
  const isSoleOwner =
    Boolean(myMemberRecord) &&
    normalizeOrgRoleCode(myMemberRecord?.roleId || myMemberRecord?.roleName) === "OWNER" &&
    activeOwnerCount <= 1 &&
    !isSuperAdmin;

  const handleTabChange = (nextTab: MembersTab) => {
    setActiveTab(nextTab);
    const nextUrl =
      nextTab === "members" ? `/org/${slug}/members` : `/org/${slug}/members?tab=${nextTab}`;
    router.replace(nextUrl, { scroll: false });
  };

  usePageAction({
    id: "search-org-members",
    label: "Tìm kiếm thành viên tổ chức theo tên hoặc email",
    policy: "auto",
    paramsHint: "Tên hoặc email thành viên",
    run: (value) => {
      setSearch(value ?? "");
      return value
        ? `Đã lọc danh sách thành viên với từ khóa "${value}".`
        : "Đã xóa từ khóa tìm kiếm.";
    },
  });

  usePageAction({
    id: "switch-org-members-tab",
    label: "Chuyển tab quản lý thành viên (members / invitations / audit)",
    policy: "auto",
    paramsHint: "members | invitations | audit",
    run: (value) => {
      const next = (value || "").trim().toLowerCase();
      if (next === "members") {
        handleTabChange("members");
        return "Đã chuyển sang tab Thành viên.";
      }
      if (next === "invitations" && isOwnerOrAdmin) {
        handleTabChange("invitations");
        return "Đã chuyển sang tab Lời mời đã gửi.";
      }
      if (next === "audit" && isOwnerOrAdmin) {
        handleTabChange("audit");
        return "Đã chuyển sang tab Nhật ký nhân sự.";
      }
      throw new Error("Tab không hợp lệ hoặc bạn không có quyền truy cập.");
    },
  });

  usePageAction({
    id: "open-org-member-invite-modal",
    label: "Mở hộp thoại mời thành viên mới vào tổ chức",
    policy: "auto",
    enabled: isOwnerOrAdmin,
    run: () => {
      setInviteFeedback(null);
      setIsInviteModalOpen(true);
      return "Đã mở hộp thoại mời thành viên mới.";
    },
  });

  usePageAction({
    id: "refresh-org-members",
    label: "Tải lại danh sách thành viên tổ chức",
    policy: "auto",
    run: () => {
      void refetch();
      return "Đã làm mới danh sách thành viên tổ chức.";
    },
  });

  const { data: partners = [] } = usePartnersQuery();
  const partner = partners.find((p) => p.slug === slug || p.id === slug);
  const orgName =
    partner?.name ||
    (slug === "partner_community" || slug === "lms-ai-platform" ? "LMS AI Platform" : slug);

  const createInviteMutation = useCreateInvitationMutation({
    onSuccess: (inv) => {
      setInviteFeedback({
        type: "success",
        text: `Đã gửi lời mời thành công tới ${inv.inviteeEmail}!`,
        token: inv.token,
      });
      setInviteEmail("");
      setInviteMsg("");
    },
    onError: (err) => {
      setInviteFeedback({
        type: "error",
        text: mapConnectError(err, "Không thể gửi lời mời."),
      });
    },
  });

  const updateRoleMutation = useAddOrganizationMemberMutation({
    onSuccess: (updated) => {
      setUpdatingRoleUserId(null);
      toast.success(
        `Đã cập nhật vai trò của ${updated.fullName || updated.email} thành ${formatOrgRoleLabel(updated.roleId)}.`,
      );
    },
    onError: (err: unknown) => {
      setUpdatingRoleUserId(null);
      toast.error(mapConnectError(err, "Không thể cập nhật vai trò thành viên."));
    },
  });

  const removeMemberMutation = useRemoveOrganizationMemberMutation({
    onSuccess: (_ok, vars) => {
      const isSelfLeave = vars.userId === currentUserId;
      setRemovingMember(null);
      setIsLeaveConfirmOpen(false);
      if (isSelfLeave) {
        toast.success(`Bạn đã rời khỏi tổ chức ${orgName}.`);
        router.push("/org");
        return;
      }
      refetch();
      toast.success("Đã xóa thành viên khỏi tổ chức.");
    },
    onError: (err: unknown) => {
      setRemovingMember(null);
      setIsLeaveConfirmOpen(false);
      toast.error(mapConnectError(err, "Không thể xóa thành viên này."));
    },
  });

  const handleSendInvite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) return;
    setInviteFeedback(null);
    createInviteMutation.mutate({
      type: InvitationType.ORGANIZATION_MEMBER,
      inviteeEmail: inviteEmail.trim(),
      targetId: slug,
      targetName: orgName,
      roleId: inviteRole,
      message: inviteMsg.trim(),
    });
  };

  const handleRoleChange = (userId: string, email: string, nextRole: string) => {
    setUpdatingRoleUserId(userId);
    updateRoleMutation.mutate({
      email,
      roleId: nextRole,
      organizationId: slug,
    });
  };

  const handleCopyLink = (token: string) => {
    const link = `${window.location.origin}/invitations/${token}`;
    navigator.clipboard.writeText(link);
    setCopiedToken(true);
    setTimeout(() => setCopiedToken(false), 2000);
  };

  const filteredMembers = members.filter(
    (m) =>
      m.fullName?.toLowerCase().includes(search.toLowerCase()) ||
      m.email?.toLowerCase().includes(search.toLowerCase()),
  );

  const effectiveTab: MembersTab =
    !isOwnerOrAdmin && activeTab !== "members" ? "members" : activeTab;

  return (
    <div className="w-full flex-1 bg-background min-h-dvh">
      <main className="relative max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        <OrgHeaderNav
          slug={slug}
          orgName={orgName}
          avatarUrl={partner?.logoUrl}
          activeTab="members"
          isOwnerOrAdmin={isOwnerOrAdmin}
        />

        <Tabs.Root
          value={effectiveTab}
          onValueChange={(val) => {
            if (val === "members" || val === "invitations" || val === "audit") {
              handleTabChange(val);
            }
          }}
          className="space-y-6"
        >
          <Tabs.List className="w-fit flex-wrap">
            <Tabs.Tab value="members" className="gap-2">
              <Users className="size-4" aria-hidden="true" />
              Thành viên ({members.length})
            </Tabs.Tab>
            {isOwnerOrAdmin && (
              <>
                <Tabs.Tab value="invitations" className="gap-2">
                  <Mail className="size-4" aria-hidden="true" />
                  Lời mời đã gửi
                </Tabs.Tab>
                <Tabs.Tab value="audit" className="gap-2">
                  <History className="size-4" aria-hidden="true" />
                  Nhật ký nhân sự
                </Tabs.Tab>
              </>
            )}
          </Tabs.List>

          <Tabs.Panel value="members" className="space-y-6">
            {/* Action Header */}
            <Surface
              variant="low"
              shape="2xl"
              padding="md"
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex-1 max-w-md">
                <Input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Tìm kiếm thành viên theo tên hoặc email…"
                  startAdornment={
                    <Search className="size-4 text-muted-foreground" aria-hidden="true" />
                  }
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {myMemberRecord &&
                  (isSoleOwner ? (
                    <Tooltip content="Chủ sở hữu duy nhất không thể tự rời tổ chức. Hãy liên hệ Quản trị viên bổ nhiệm Chủ sở hữu khác trước.">
                      <span className="inline-flex cursor-not-allowed">
                        <Button type="button" variant="outlined" size="sm" disabled>
                          <LogOut className="size-4" aria-hidden="true" />
                          Rời tổ chức
                        </Button>
                      </span>
                    </Tooltip>
                  ) : (
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={() => setIsLeaveConfirmOpen(true)}
                    >
                      <LogOut className="size-4" aria-hidden="true" />
                      Rời tổ chức
                    </Button>
                  ))}

                {isOwnerOrAdmin && (
                  <Button
                    type="button"
                    onClick={() => {
                      setInviteFeedback(null);
                      setIsInviteModalOpen(true);
                    }}
                  >
                    <UserPlus className="size-4.5" aria-hidden="true" />
                    Gửi Lời mời Thành viên Mới
                  </Button>
                )}
              </div>
            </Surface>

            {/* Members Table */}
            <Surface variant="low" shape="2xl" padding="none">
              <div className="overflow-hidden rounded-2xl">
                <div className="p-6 border-b border-border flex items-center justify-between">
                  <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
                    <Users className="size-5 text-primary" aria-hidden="true" />
                    Danh sách Thành viên ({filteredMembers.length})
                  </h2>
                </div>

                {isLoading ? (
                  <div className="p-12 text-center text-muted-foreground flex flex-col items-center justify-center gap-3">
                    <Progress.Circular size="md" />
                    <p className="text-sm">Đang tải danh sách thành viên…</p>
                  </div>
                ) : filteredMembers.length === 0 ? (
                  <div className="p-12 text-center text-muted-foreground space-y-2">
                    <Users className="size-10 mx-auto opacity-40" aria-hidden="true" />
                    <p className="text-sm font-medium">Không tìm thấy thành viên nào.</p>
                  </div>
                ) : isMobile ? (
                  <div className="divide-y divide-border">
                    {filteredMembers.map((m) => {
                      const roleCode = normalizeOrgRoleCode(m.roleId || m.roleName);
                      const roleLabel = formatOrgRoleLabel(m.roleId || m.roleName);
                      const isSelfRow = m.userId === currentUserId;
                      const isTargetOwner = roleCode === "OWNER";
                      const canKickRow =
                        isOwnerOrAdmin && !isSelfRow && (!isTargetOwner || isSuperAdmin);
                      const canEditRole =
                        isOwnerOrAdmin && !isSelfRow && (!isTargetOwner || isSuperAdmin);

                      const st = (m.status || "ACTIVE").toUpperCase();
                      const statusLabel =
                        st === "ACTIVE"
                          ? "Hoạt động"
                          : st === "PENDING"
                            ? "Chờ duyệt"
                            : st === "SUSPENDED"
                              ? "Tạm khóa"
                              : m.status || "Hoạt động";

                      return (
                        <div key={m.memberId || m.userId} className="p-4 space-y-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <Avatar
                                name={m.fullName || "Thành viên"}
                                src={m.avatarUrl}
                                size="md"
                              />
                              <div className="min-w-0">
                                <p className="font-bold text-foreground truncate">
                                  {m.fullName || "Thành viên"}
                                  {isSelfRow && (
                                    <span className="ml-1.5 text-xs font-medium text-muted-foreground">
                                      (Bạn)
                                    </span>
                                  )}
                                </p>
                                <p className="text-xs font-mono text-muted-foreground truncate">
                                  {m.email}
                                </p>
                              </div>
                            </div>
                            {canKickRow && (
                              <IconButton
                                type="button"
                                variant="standard"
                                size="xs"
                                onClick={() =>
                                  setRemovingMember({
                                    userId: m.userId,
                                    memberName: m.fullName || m.email,
                                  })
                                }
                                className="shrink-0"
                                aria-label={`Xóa thành viên ${m.fullName || m.email}`}
                              >
                                <Trash2 className="size-4 text-destructive" aria-hidden="true" />
                              </IconButton>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {canEditRole ? (
                              <Select
                                value={roleCode}
                                disabled={updatingRoleUserId === m.userId}
                                onValueChange={(val) => {
                                  if (val && val !== roleCode) {
                                    handleRoleChange(m.userId, m.email, String(val));
                                  }
                                }}
                              >
                                <Select.Trigger className="h-8 w-40">
                                  <Select.Value>{roleLabel}</Select.Value>
                                </Select.Trigger>
                                <Select.Content>
                                  {isSuperAdmin && (
                                    <Select.Item value="OWNER">Chủ sở hữu</Select.Item>
                                  )}
                                  <Select.Item value="INSTRUCTOR">Giảng viên</Select.Item>
                                  <Select.Item value="MEMBER">Thành viên</Select.Item>
                                </Select.Content>
                              </Select>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-primary/10 text-primary border border-primary/20">
                                <Shield className="size-3" aria-hidden="true" />
                                {roleLabel}
                              </span>
                            )}
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-success/10 text-success">
                              <CheckCircle2 className="size-3" aria-hidden="true" />
                              {statusLabel}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <Table borderless>
                      <Table.Header>
                        <Table.Row>
                          <Table.Head>Thành viên</Table.Head>
                          <Table.Head>Email</Table.Head>
                          <Table.Head>Vai trò trong Tổ chức</Table.Head>
                          <Table.Head>Trạng thái</Table.Head>
                          {isOwnerOrAdmin && (
                            <Table.Head>
                              <span className="block text-right">Hành động</span>
                            </Table.Head>
                          )}
                        </Table.Row>
                      </Table.Header>
                      <Table.Body>
                        {filteredMembers.map((m) => {
                          const roleCode = normalizeOrgRoleCode(m.roleId || m.roleName);
                          const roleLabel = formatOrgRoleLabel(m.roleId || m.roleName);
                          const isSelfRow = m.userId === currentUserId;
                          const isTargetOwner = roleCode === "OWNER";
                          const canKickRow =
                            isOwnerOrAdmin && !isSelfRow && (!isTargetOwner || isSuperAdmin);
                          const canEditRole =
                            isOwnerOrAdmin && !isSelfRow && (!isTargetOwner || isSuperAdmin);

                          return (
                            <Table.Row key={m.memberId || m.userId}>
                              <Table.Cell>
                                <div className="flex items-center space-x-3">
                                  <Avatar
                                    name={m.fullName || "Thành viên"}
                                    src={m.avatarUrl}
                                    size="md"
                                  />
                                  <span className="font-bold text-foreground">
                                    {m.fullName || "Thành viên"}
                                    {isSelfRow && (
                                      <span className="ml-1.5 text-xs font-medium text-muted-foreground">
                                        (Bạn)
                                      </span>
                                    )}
                                  </span>
                                </div>
                              </Table.Cell>
                              <Table.Cell>
                                <span className="text-muted-foreground font-mono text-xs">
                                  {m.email}
                                </span>
                              </Table.Cell>
                              <Table.Cell>
                                {canEditRole ? (
                                  <Select
                                    value={roleCode}
                                    disabled={updatingRoleUserId === m.userId}
                                    onValueChange={(val) => {
                                      if (val && val !== roleCode) {
                                        handleRoleChange(m.userId, m.email, String(val));
                                      }
                                    }}
                                  >
                                    <Select.Trigger
                                      aria-label={`Đổi vai trò cho ${m.fullName || m.email}`}
                                      className="h-8 w-40"
                                    >
                                      <Select.Value>{roleLabel}</Select.Value>
                                    </Select.Trigger>
                                    <Select.Content>
                                      {isSuperAdmin && (
                                        <Select.Item value="OWNER">Chủ sở hữu</Select.Item>
                                      )}
                                      <Select.Item value="INSTRUCTOR">Giảng viên</Select.Item>
                                      <Select.Item value="MEMBER">Thành viên</Select.Item>
                                    </Select.Content>
                                  </Select>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-primary/10 text-primary border border-primary/20">
                                    <Shield className="size-3" aria-hidden="true" />
                                    {roleLabel}
                                  </span>
                                )}
                              </Table.Cell>
                              <Table.Cell>
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-success/10 text-success">
                                  <CheckCircle2 className="size-3" aria-hidden="true" />
                                  {(() => {
                                    const st = (m.status || "ACTIVE").toUpperCase();
                                    if (st === "ACTIVE") return "Hoạt động";
                                    if (st === "PENDING") return "Chờ duyệt";
                                    if (st === "SUSPENDED") return "Tạm khóa";
                                    return m.status || "Hoạt động";
                                  })()}
                                </span>
                              </Table.Cell>
                              {isOwnerOrAdmin && (
                                <Table.Cell>
                                  <div className="flex justify-end">
                                    {canKickRow ? (
                                      <IconButton
                                        type="button"
                                        variant="standard"
                                        size="xs"
                                        onClick={() =>
                                          setRemovingMember({
                                            userId: m.userId,
                                            memberName: m.fullName || m.email,
                                          })
                                        }
                                        aria-label={`Xóa thành viên ${m.fullName || m.email}`}
                                      >
                                        <Trash2
                                          className="size-4 text-destructive"
                                          aria-hidden="true"
                                        />
                                      </IconButton>
                                    ) : (
                                      <span className="text-xs text-muted-foreground">—</span>
                                    )}
                                  </div>
                                </Table.Cell>
                              )}
                            </Table.Row>
                          );
                        })}
                      </Table.Body>
                    </Table>
                  </div>
                )}
              </div>
            </Surface>
          </Tabs.Panel>

          {isOwnerOrAdmin && (
            <>
              <Tabs.Panel value="invitations">
                <InvitationsPanel slug={slug} />
              </Tabs.Panel>
              <Tabs.Panel value="audit">
                <AuditLogsPanel slug={slug} />
              </Tabs.Panel>
            </>
          )}
        </Tabs.Root>

        {/* Invite Member Modal */}
        <Dialog.Root open={isInviteModalOpen} onOpenChange={(open) => setIsInviteModalOpen(open)}>
          <Dialog.Content size="md">
            <Dialog.Header>
              <Dialog.Title>{"Gửi Lời mời Thành viên Mới"}</Dialog.Title>
            </Dialog.Header>
            <form onSubmit={handleSendInvite} className="space-y-5 pt-2">
              <p className="text-xs text-muted-foreground">
                Nhập email người dùng. Lời mời ở trạng thái <strong>PENDING</strong> sẽ được gửi tới
                người nhận. Người được mời phải bấm <strong>Chấp nhận</strong> thì mới gia nhập Tổ
                chức.
              </p>

              {inviteFeedback && (
                <div
                  className={`p-4 rounded-2xl text-xs space-y-2 ${
                    inviteFeedback.type === "success"
                      ? "bg-success/10 text-success border border-success/20"
                      : "bg-destructive/10 text-destructive border border-destructive/20"
                  }`}
                >
                  <p className="font-bold">{inviteFeedback.text}</p>
                  {inviteFeedback.token && (
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-success/20">
                      <span className="font-mono truncate">Token: {inviteFeedback.token}</span>
                      <Button
                        type="button"
                        variant="outlined"
                        size="xs"
                        onClick={() => handleCopyLink(inviteFeedback.token!)}
                        className="shrink-0"
                      >
                        {copiedToken ? (
                          <Check className="size-3" aria-hidden="true" />
                        ) : (
                          <Copy className="size-3" aria-hidden="true" />
                        )}
                        {copiedToken ? "Đã chép link!" : "Copy Link"}
                      </Button>
                    </div>
                  )}
                </div>
              )}

              <Input
                label="Email Người Dùng *"
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="user@organization.org"
              />

              <div className="space-y-1.5">
                <label htmlFor="inviteRoleSelect" className="text-xs font-bold text-foreground">
                  Vai trò trong Tổ chức
                </label>
                <Select
                  value={inviteRole}
                  onValueChange={(val) => {
                    if (val) setInviteRole(val as string);
                  }}
                >
                  <Select.Trigger id="inviteRoleSelect" className="w-full">
                    <Select.Value placeholder="Chọn vai trò">
                      {inviteRole === "INSTRUCTOR"
                        ? "Giảng viên (INSTRUCTOR)"
                        : "Thành viên / Học viên (MEMBER)"}
                    </Select.Value>
                  </Select.Trigger>
                  <Select.Content>
                    <Select.Item value="INSTRUCTOR">Giảng viên (INSTRUCTOR)</Select.Item>
                    <Select.Item value="MEMBER">Thành viên / Học viên (MEMBER)</Select.Item>
                  </Select.Content>
                </Select>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {inviteRole === "INSTRUCTOR"
                    ? "Tạo và biên tập khóa học thuộc tổ chức trên Studio Giảng dạy, đồng thời xem thống kê của tổ chức."
                    : "Mở khóa quyền học đầy đủ (Paid Mode, làm bài tính điểm và nhận chứng chỉ) cho toàn bộ khóa học do tổ chức phát hành."}
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="inviteMsg" className="text-xs font-bold text-foreground">
                  Lời nhắn (không bắt buộc)
                </label>
                <Textarea
                  id="inviteMsg"
                  rows={2}
                  value={inviteMsg}
                  onChange={(e) => setInviteMsg(e.target.value)}
                  placeholder="Chào mừng bạn đến với tổ chức của chúng tôi…"
                />
              </div>

              <div className="pt-4 border-t border-border">
                <Dialog.Footer>
                  <Button type="button" variant="text" onClick={() => setIsInviteModalOpen(false)}>
                    Hủy
                  </Button>
                  <Button type="submit" variant="filled" disabled={createInviteMutation.isPending}>
                    Gửi Lời Mời (PENDING)
                  </Button>
                </Dialog.Footer>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Root>

        {/* Remove Member Confirm Dialog */}
        <Dialog.Root
          open={Boolean(removingMember)}
          onOpenChange={(open: boolean) => {
            if (!open) setRemovingMember(null);
          }}
        >
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Icon
                icon={<Trash2 className="size-6 text-destructive" aria-hidden="true" />}
              />
              <Dialog.Title>Xóa thành viên khỏi Tổ chức</Dialog.Title>
              <Dialog.Description>
                {removingMember
                  ? `Bạn có chắc chắn muốn xóa thành viên "${removingMember.memberName}" khỏi tổ chức không? Thao tác này không thể hoàn tác.`
                  : ""}
              </Dialog.Description>
            </Dialog.Header>
            <Dialog.Footer>
              <Button variant="text" onClick={() => setRemovingMember(null)}>
                Hủy
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  if (removingMember) {
                    removeMemberMutation.mutate({
                      userId: removingMember.userId,
                      organizationId: slug,
                    });
                  }
                }}
                disabled={removeMemberMutation.isPending}
              >
                Xóa Thành Viên
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Root>

        {/* Voluntary Self-Leave Confirm Dialog */}
        <Dialog.Root open={isLeaveConfirmOpen} onOpenChange={setIsLeaveConfirmOpen}>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Icon
                icon={<LogOut className="size-6 text-destructive" aria-hidden="true" />}
              />
              <Dialog.Title>Rời khỏi Tổ chức {orgName}</Dialog.Title>
              <Dialog.Description>
                Bạn có chắc chắn muốn tự nguyện rời khỏi tổ chức <strong>{orgName}</strong> không?
                Sau khi rời đi, bạn sẽ mất các quyền gắn với tổ chức này và cần lời mời mới nếu muốn
                gia nhập lại.
              </Dialog.Description>
            </Dialog.Header>
            <Dialog.Footer>
              <Button variant="text" onClick={() => setIsLeaveConfirmOpen(false)}>
                Hủy
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  if (currentUserId) {
                    removeMemberMutation.mutate({
                      userId: currentUserId,
                      organizationId: slug,
                    });
                  }
                }}
                disabled={removeMemberMutation.isPending}
              >
                Xác nhận rời tổ chức
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Root>
      </main>
    </div>
  );
}

export default function OrgMembersPage({ params }: { params: Promise<{ slug: string }> }) {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-[50vh] text-muted-foreground gap-2">
          <Progress.Circular size="sm" />
          <span className="text-sm">Đang tải danh sách thành viên…</span>
        </div>
      }
    >
      <OrgMembersContent params={params} />
    </Suspense>
  );
}
