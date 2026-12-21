"use client";

import { usePageAction } from "@/lib/ai_page_actions";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import {
  Ban,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  LayoutDashboard,
  Mail,
  Pencil,
  PenTool,
  Plus,
  RotateCw,
  Send,
  Trash2,
  Users,
  X,
} from "lucide-react";

import { useAuth } from "@/components/providers/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Breadcrumb } from "@/components/ui/Breadcrumb";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Dialog } from "@/components/ui/Dialog";
import { IconButton } from "@/components/ui/IconButton";
import { ImageUploadField } from "@/components/ui/ImageUploadField";
import { Input } from "@/components/ui/Input";
import { Progress } from "@/components/ui/Progress";
import { SignatureUploadField } from "@/components/ui/SignatureUploadField";
import { Surface } from "@/components/ui/Surface";
import { Table } from "@/components/ui/Table";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { InvitationStatus, InvitationType } from "@/gen/identity/v1/identity_pb";
import { type Partner } from "@/gen/partner/v1/partner_pb";
import { mapConnectError } from "@/lib/connect_error_mapper";
import { useIsMobile } from "@/lib/hooks/useIsMobile";
import { cn } from "@/lib/utils";
import {
  useCancelInvitationMutation,
  useCreateInvitationMutation,
  useCreatePartnerMutation,
  useDeletePartnerMutation,
  useOrganizationMembersQuery,
  usePartnersQuery,
  useRemoveOrganizationMemberMutation,
  useResendInvitationMutation,
  useSentInvitationsQuery,
  useSetPartnerStatusMutation,
  useUpdatePartnerMutation,
} from "@/lib/query_hooks";

interface StagedPartnerAdmin {
  id: string;
  email: string;
}

function PartnerLogo({ logoUrl, name }: { logoUrl?: string; name: string }) {
  const [hasError, setHasError] = useState(false);

  if (logoUrl && !hasError) {
    return (
      <Image
        src={logoUrl}
        alt={name}
        width={36}
        height={36}
        className="object-contain max-h-full"
        unoptimized
        onError={() => setHasError(true)}
      />
    );
  }

  return (
    <span className="font-bold text-primary text-sm">{name.substring(0, 2).toUpperCase()}</span>
  );
}

export default function AdminPartnersPage() {
  const router = useRouter();
  const isMobile = useIsMobile();
  const toast = useToast();
  const { isSuperAdmin } = useAuth();
  const isAdmin = isSuperAdmin;

  const {
    data: partners = [],
    isLoading: partnersLoading,
    refetch: refetchPartners,
  } = usePartnersQuery();

  usePageAction({
    id: "refresh-admin-partners",
    label: "Làm mới danh sách đối tác đào tạo",
    policy: "auto",
    enabled: isAdmin,
    run: () => {
      void refetchPartners();
      return "Đã làm mới danh sách đối tác.";
    },
  });
  const createMutation = useCreatePartnerMutation();
  const updateMutation = useUpdatePartnerMutation();
  const deleteMutation = useDeletePartnerMutation();
  const setStatusMutation = useSetPartnerStatusMutation();
  const createInviteMutation = useCreateInvitationMutation();
  const resendInviteMutation = useResendInvitationMutation();
  const cancelInviteMutation = useCancelInvitationMutation();
  const removeMemberMutation = useRemoveOrganizationMemberMutation();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPartner, setEditingPartner] = useState<Partner | null>(null);
  const [deletingPartnerId, setDeletingPartnerId] = useState<string | null>(null);
  const [statusTargetPartner, setStatusTargetPartner] = useState<Partner | null>(null);

  const { data: orgMembers = [] } = useOrganizationMembersQuery(editingPartner?.id || "", {
    enabled: isModalOpen && Boolean(editingPartner?.id),
  });
  const { data: sentInvitations = [] } = useSentInvitationsQuery(
    InvitationType.ORGANIZATION_MEMBER,
    editingPartner?.id || "",
    {
      enabled: isModalOpen && Boolean(editingPartner?.id),
    },
  );

  // Form State
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [bannerUrl, setBannerUrl] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [allowedDomainsStr, setAllowedDomainsStr] = useState("");
  const [signatureImageUrl, setSignatureImageUrl] = useState("");
  const [signerName, setSignerName] = useState("");
  const [signerTitle, setSignerTitle] = useState("");
  const [publicKeyPem, setPublicKeyPem] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  // Staged Organization Owners to invite via email while creating a brand-new Partner
  const [stagedAdmins, setStagedAdmins] = useState<StagedPartnerAdmin[]>([]);
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [adminErrorMsg, setAdminErrorMsg] = useState("");
  const [resendingInviteId, setResendingInviteId] = useState<string | null>(null);
  const [cancellingInviteId, setCancellingInviteId] = useState<string | null>(null);

  if (partnersLoading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="flex items-center space-x-3 text-muted-foreground">
          <Progress.Circular size="sm" />
          <span aria-live="polite">Đang tải danh sách đối tác…</span>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <Surface
        variant="low"
        shape="2xl"
        className="max-w-md mx-auto my-16 p-8 text-center bg-destructive/10 border-destructive/30"
      >
        <h2 className="text-xl font-bold text-destructive mb-2">Từ chối truy cập</h2>
        <p className="text-muted-foreground text-sm">
          Bạn cần quyền Quản trị viên hệ thống để truy cập trang quản trị đối tác.
        </p>
        <Button onClick={() => router.push("/")} className="mt-4" variant="outlined">
          Về trang chủ
        </Button>
      </Surface>
    );
  }

  const resetForm = () => {
    setName("");
    setSlug("");
    setDescription("");
    setLogoUrl("");
    setBannerUrl("");
    setWebsiteUrl("");
    setAllowedDomainsStr("");
    setSignatureImageUrl("");
    setSignerName("");
    setSignerTitle("");
    setPublicKeyPem("");
    setErrorMsg("");
    setStagedAdmins([]);
    setNewAdminEmail("");
    setAdminErrorMsg("");
  };

  const handleOpenCreate = () => {
    setEditingPartner(null);
    resetForm();
    setIsModalOpen(true);
  };

  const handleOpenEdit = (partner: Partner) => {
    setEditingPartner(partner);
    setName(partner.name || "");
    setSlug(partner.slug || "");
    setDescription(partner.description || "");
    setLogoUrl(partner.logoUrl || "");
    setBannerUrl(partner.bannerUrl || "");
    setWebsiteUrl(partner.websiteUrl || "");
    setAllowedDomainsStr((partner.allowedDomains || []).join(", "));
    setSignatureImageUrl(partner.signatureImageUrl || "");
    setSignerName(partner.signerName || "");
    setSignerTitle(partner.signerTitle || "");
    setPublicKeyPem(partner.publicKeyPem || "");
    setErrorMsg("");
    setStagedAdmins([]);
    setNewAdminEmail("");
    setAdminErrorMsg("");
    setIsModalOpen(true);
  };

  const persistedOrgAdmins = orgMembers
    .filter((m) => {
      const roleVal = `${m.roleId} ${m.roleName}`.toUpperCase();
      return roleVal.includes("OWNER") || roleVal.includes("ADMIN");
    })
    .map((m) => ({
      id: m.userId,
      name: m.fullName || m.email,
      email: m.email,
    }));

  const pendingOwnerInvitations = editingPartner
    ? sentInvitations.filter((inv) => {
        const roleVal = (inv.roleId || "").toUpperCase();
        return (
          (roleVal === "OWNER" || roleVal === "ORG_OWNER") &&
          (inv.status === InvitationStatus.PENDING || inv.status === InvitationStatus.EXPIRED)
        );
      })
    : [];

  const handleInvitePartnerAdmin = async () => {
    setAdminErrorMsg("");
    const cleanEmail = newAdminEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setAdminErrorMsg("Vui lòng nhập địa chỉ email hợp lệ.");
      return;
    }

    if (editingPartner) {
      if (persistedOrgAdmins.some((a) => a.email.toLowerCase() === cleanEmail)) {
        setAdminErrorMsg("Email này đã là Chủ sở hữu của đối tác.");
        return;
      }
      if (
        pendingOwnerInvitations.some(
          (inv) =>
            inv.inviteeEmail.toLowerCase() === cleanEmail &&
            inv.status === InvitationStatus.PENDING,
        )
      ) {
        setAdminErrorMsg("Đã có lời mời đang chờ xác nhận cho email này.");
        return;
      }
      try {
        await createInviteMutation.mutateAsync({
          type: InvitationType.ORGANIZATION_MEMBER,
          inviteeEmail: cleanEmail,
          targetId: editingPartner.id,
          targetName: editingPartner.name,
          roleId: "OWNER",
        });
        toast.success(`Đã gửi email lời mời Chủ sở hữu tới ${cleanEmail}.`);
        setNewAdminEmail("");
      } catch (err) {
        setAdminErrorMsg(
          mapConnectError(err, "Không thể gửi lời mời Chủ sở hữu tổ chức qua email."),
        );
      }
      return;
    }

    if (stagedAdmins.some((a) => a.email === cleanEmail)) {
      setAdminErrorMsg("Email này đã có trong danh sách mời.");
      return;
    }
    setStagedAdmins((prev) => [
      ...prev,
      {
        id: `staged-${Date.now()}`,
        email: cleanEmail,
      },
    ]);
    setNewAdminEmail("");
  };

  const handleResendOwnerInvite = async (invitationId: string) => {
    setAdminErrorMsg("");
    setResendingInviteId(invitationId);
    try {
      const res = await resendInviteMutation.mutateAsync({ invitationId });
      toast.success(res.message || "Đã gửi lại email lời mời.");
    } catch (err) {
      setAdminErrorMsg(mapConnectError(err, "Không thể gửi lại email lời mời."));
    } finally {
      setResendingInviteId(null);
    }
  };

  const handleCancelOwnerInvite = async (invitationId: string) => {
    setAdminErrorMsg("");
    setCancellingInviteId(invitationId);
    try {
      await cancelInviteMutation.mutateAsync({ invitationId });
      toast.success("Đã hủy lời mời Chủ sở hữu.");
    } catch (err) {
      setAdminErrorMsg(mapConnectError(err, "Không thể hủy lời mời."));
    } finally {
      setCancellingInviteId(null);
    }
  };

  const handleRemovePartnerAdmin = async (adminId: string) => {
    setAdminErrorMsg("");
    if (editingPartner) {
      try {
        await removeMemberMutation.mutateAsync({
          userId: adminId,
          organizationId: editingPartner.id,
        });
        toast.success("Đã gỡ quyền Quản trị viên Tổ chức.");
      } catch (err) {
        setAdminErrorMsg(mapConnectError(err, "Không thể gỡ Quản trị viên Tổ chức."));
      }
      return;
    }
    setStagedAdmins((prev) => prev.filter((a) => a.id !== adminId));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    const allowedDomains = allowedDomainsStr
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      if (editingPartner) {
        await updateMutation.mutateAsync({
          id: editingPartner.id,
          name,
          slug,
          description,
          logoUrl,
          bannerUrl,
          websiteUrl,
          allowedDomains,
          signatureImageUrl,
          signerName,
          signerTitle,
          publicKeyPem,
        });
        toast.success("Đã cập nhật thông tin đối tác.");
      } else {
        const res = await createMutation.mutateAsync({
          name,
          slug,
          description,
          logoUrl,
          bannerUrl,
          websiteUrl,
          allowedDomains,
          signatureImageUrl,
          signerName,
          signerTitle,
          publicKeyPem,
        });
        if (res?.id && stagedAdmins.length > 0) {
          let sentCount = 0;
          const failedEmails: string[] = [];
          for (const admin of stagedAdmins) {
            try {
              await createInviteMutation.mutateAsync({
                type: InvitationType.ORGANIZATION_MEMBER,
                inviteeEmail: admin.email,
                targetId: res.id,
                targetName: res.name || name,
                roleId: "OWNER",
              });
              sentCount += 1;
            } catch {
              failedEmails.push(admin.email);
            }
          }
          if (failedEmails.length === 0) {
            toast.success(`Đã tạo đối tác và gửi ${sentCount} email mời Chủ sở hữu!`);
          } else if (sentCount > 0) {
            toast.warning(
              `Đã tạo đối tác và gửi ${sentCount} lời mời, nhưng chưa thể gửi tới: ${failedEmails.join(", ")}.`,
            );
          } else {
            toast.error(
              `Đã tạo đối tác nhưng chưa thể gửi lời mời tới: ${failedEmails.join(", ")}.`,
            );
          }
        } else {
          toast.success("Đã tạo đối tác thành công!");
        }
      }
      await refetchPartners();
      setIsModalOpen(false);
      resetForm();
    } catch (err: unknown) {
      setErrorMsg(mapConnectError(err, "Đã xảy ra lỗi khi lưu thông tin đối tác"));
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deletingPartnerId) return;
    try {
      await deleteMutation.mutateAsync({ id: deletingPartnerId });
      await refetchPartners();
      setDeletingPartnerId(null);
      toast.success("Xóa đối tác thành công!");
    } catch (err: unknown) {
      toast.error(mapConnectError(err, "Không thể xóa đối tác."));
    }
  };

  return (
    <main className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 min-w-0 overflow-x-hidden">
      {/* Header section */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between pb-6 border-b border-border gap-4">
        <div>
          <Breadcrumb className="mb-1">
            <Breadcrumb.List>
              <Breadcrumb.Item>
                <Breadcrumb.Link className="cursor-pointer" onClick={() => router.push("/admin")}>
                  Trang quản trị
                </Breadcrumb.Link>
              </Breadcrumb.Item>
              <Breadcrumb.Separator />
              <Breadcrumb.Item>
                <Breadcrumb.Page>Đối tác phát hành</Breadcrumb.Page>
              </Breadcrumb.Item>
            </Breadcrumb.List>
          </Breadcrumb>
          <h1 className="text-3xl font-extrabold text-foreground tracking-tight text-balance">
            Quản lý Đối tác Phát hành
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            Quản lý danh sách các trường đại học, viện nghiên cứu và doanh nghiệp phát hành chứng
            chỉ số.
          </p>
        </div>
        <Button
          onClick={handleOpenCreate}
          className="bg-primary hover:bg-primary-hover text-primary-foreground font-semibold px-5 py-2.5 shadow-sm"
        >
          <Plus className="size-5 mr-2 -ml-1" aria-hidden="true" />
          Thêm đối tác mới
        </Button>
      </div>

      {/* Partners List Table */}
      <Surface variant="low" shape="2xl" className="mt-8 p-0 overflow-hidden">
        {partners.length === 0 ? (
          <div className="p-12 text-center text-muted-foreground">
            <Building2
              className="size-12 mx-auto text-muted-foreground mb-4 opacity-50"
              aria-hidden="true"
            />
            <p className="text-lg font-medium text-foreground">Chưa có đối tác nào được tạo</p>
            <p className="text-sm text-muted-foreground mt-1">
              Bấm nút &quot;Thêm đối tác mới&quot; để thiết lập đối tác phát hành chứng chỉ đầu
              tiên.
            </p>
          </div>
        ) : isMobile ? (
          <div className="divide-y divide-border">
            {partners.map((partner) => (
              <div key={partner.id} className="p-4 space-y-3">
                <div className="flex items-start gap-3">
                  <div className="size-10 rounded-xl bg-muted p-1 border border-border flex items-center justify-center overflow-hidden shrink-0">
                    <PartnerLogo logoUrl={partner.logoUrl} name={partner.name} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-foreground">{partner.name}</p>
                    <p className="text-xs font-mono text-muted-foreground">
                      /partners/{partner.slug}
                    </p>
                    {partner.websiteUrl && (
                      <a
                        href={partner.websiteUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-primary hover:underline break-all"
                      >
                        {partner.websiteUrl}
                      </a>
                    )}
                  </div>
                </div>
                <div className="space-y-1 text-xs">
                  <p className="text-muted-foreground">
                    <span className="font-semibold text-foreground">Người ký:</span>{" "}
                    {partner.signerName || "—"}
                    {partner.signerTitle ? ` — ${partner.signerTitle}` : ""}
                  </p>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {partner.allowedDomains && partner.allowedDomains.length > 0 ? (
                      partner.allowedDomains.map((domain, i) => (
                        <span
                          key={i}
                          className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-info/10 text-info border border-info/20"
                        >
                          {domain}
                        </span>
                      ))
                    ) : (
                      <span className="text-muted-foreground italic">Chưa giới hạn tên miền</span>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Badge
                    variant={
                      (partner.status || "ACTIVE").toUpperCase() === "SUSPENDED"
                        ? "error"
                        : "success"
                    }
                  >
                    {(partner.status || "ACTIVE").toUpperCase() === "SUSPENDED"
                      ? "Tạm khóa"
                      : "Đang hoạt động"}
                  </Badge>
                  <Button
                    variant="outlined"
                    size="sm"
                    onClick={() => setStatusTargetPartner(partner)}
                  >
                    {(partner.status || "ACTIVE").toUpperCase() === "SUSPENDED" ? (
                      <>
                        <CheckCircle2 className="size-3.5 mr-1 text-success" aria-hidden="true" />
                        Kích hoạt
                      </>
                    ) : (
                      <>
                        <Ban className="size-3.5 mr-1 text-warning-text" aria-hidden="true" />
                        Tạm khóa
                      </>
                    )}
                  </Button>
                  <Button
                    variant="tonal"
                    size="sm"
                    onClick={() => router.push(`/org/${partner.slug || partner.id}`)}
                    title="Mở Bảng điều khiển Tổ chức"
                  >
                    <LayoutDashboard className="size-3.5 mr-1" aria-hidden="true" />
                    Bảng điều khiển
                  </Button>
                  <Button
                    variant="outlined"
                    size="sm"
                    onClick={() => router.push(`/partners/${partner.slug}`)}
                  >
                    <Eye className="size-3.5 mr-1" aria-hidden="true" />
                    Xem
                  </Button>
                  <Button variant="outlined" size="sm" onClick={() => handleOpenEdit(partner)}>
                    <Pencil className="size-3.5 mr-1" aria-hidden="true" />
                    Sửa
                  </Button>
                  <Button
                    variant="outlined"
                    className="bg-error/10 text-destructive border-destructive/30 hover:bg-destructive/20"
                    size="sm"
                    onClick={() => setDeletingPartnerId(partner.id)}
                  >
                    <Trash2 className="size-3.5 mr-1" aria-hidden="true" />
                    Xoá
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <Table.Header>
                <Table.Row>
                  <Table.Head>Đối tác &amp; Trạng thái</Table.Head>
                  <Table.Head>Tên miền xác thực</Table.Head>
                  <Table.Head>Người ký đại diện</Table.Head>
                  <Table.Head className="text-right">Thao tác</Table.Head>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {partners.map((partner) => {
                  const isSuspended = (partner.status || "ACTIVE").toUpperCase() === "SUSPENDED";
                  return (
                    <Table.Row key={partner.id}>
                      <Table.Cell>
                        <div className="flex items-start space-x-3">
                          <div className="size-10 rounded-xl bg-muted p-1 border border-border flex items-center justify-center overflow-hidden shrink-0 mt-0.5">
                            <PartnerLogo logoUrl={partner.logoUrl} name={partner.name} />
                          </div>
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-semibold text-foreground">{partner.name}</p>
                              <Badge variant={isSuspended ? "error" : "success"}>
                                {isSuspended ? "Tạm khóa" : "Đang hoạt động"}
                              </Badge>
                            </div>
                            <p className="text-muted-foreground font-mono text-xs">
                              /partners/{partner.slug}
                            </p>
                          </div>
                        </div>
                      </Table.Cell>
                      <Table.Cell>
                        {partner.allowedDomains && partner.allowedDomains.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {partner.allowedDomains.map((domain, i) => (
                              <span
                                key={i}
                                className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-info/10 text-info border border-info/20"
                              >
                                {domain}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-muted-foreground text-xs italic">
                            Chưa giới hạn
                          </span>
                        )}
                      </Table.Cell>
                      <Table.Cell>
                        <p className="font-medium text-foreground">{partner.signerName || "—"}</p>
                        <p className="text-xs text-muted-foreground">{partner.signerTitle}</p>
                      </Table.Cell>
                      <Table.Cell className="text-right">
                        <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                          <Button
                            variant="tonal"
                            size="sm"
                            onClick={() => router.push(`/org/${partner.slug || partner.id}`)}
                            title="Mở Bảng điều khiển Tổ chức"
                          >
                            <LayoutDashboard className="size-3.5 mr-1" aria-hidden="true" />
                            Bảng điều khiển
                          </Button>
                          <Button
                            variant="outlined"
                            size="sm"
                            onClick={() => router.push(`/partners/${partner.slug}`)}
                            title="Xem trang công khai"
                          >
                            <Eye className="size-3.5 mr-1" aria-hidden="true" />
                            Xem
                          </Button>
                          <Button
                            variant="outlined"
                            size="sm"
                            onClick={() => setStatusTargetPartner(partner)}
                            title={
                              isSuspended
                                ? "Kích hoạt lại đối tác và các suất học"
                                : "Tạm khóa đối tác (chặn quyền Paid Mode & kích hoạt suất học mới)"
                            }
                          >
                            {isSuspended ? (
                              <>
                                <CheckCircle2
                                  className="size-3.5 mr-1 text-success"
                                  aria-hidden="true"
                                />
                                Kích hoạt
                              </>
                            ) : (
                              <>
                                <Ban
                                  className="size-3.5 mr-1 text-warning-text"
                                  aria-hidden="true"
                                />
                                Tạm khóa
                              </>
                            )}
                          </Button>
                          <Button
                            variant="outlined"
                            size="sm"
                            onClick={() => handleOpenEdit(partner)}
                          >
                            <Pencil className="size-3.5 mr-1" aria-hidden="true" />
                            Sửa
                          </Button>
                          <Button
                            variant="outlined"
                            className="bg-error/10 text-destructive border-destructive/30 hover:bg-destructive/20"
                            size="sm"
                            onClick={() => setDeletingPartnerId(partner.id)}
                          >
                            <Trash2 className="size-3.5 mr-1" aria-hidden="true" />
                            Xoá
                          </Button>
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

      {/* Modal Thêm/Sửa Đối tác */}
      <Dialog open={isModalOpen} onOpenChange={(open) => setIsModalOpen(open)}>
        <Dialog.Content size="2xl" className="max-w-3xl p-0 overflow-hidden">
          <Dialog.Header className="px-6 pt-6 pb-4 pr-14 border-b border-border/70 shrink-0">
            <Dialog.Title className="text-xl font-bold">
              {editingPartner ? "Chỉnh sửa Đối tác Phát hành" : "Thêm Đối tác Phát hành Mới"}
            </Dialog.Title>
            <Dialog.Description className="mt-1 text-xs">
              {"Cấu hình hồ sơ thương hiệu, người ký chứng chỉ mặc định và quản trị viên tổ chức."}
            </Dialog.Description>
          </Dialog.Header>

          <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
            <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-6">
              {errorMsg && (
                <div className="p-3 bg-destructive/10 border border-destructive/30 text-destructive text-sm rounded-xl">
                  {errorMsg}
                </div>
              )}

              {/* Nhóm 1: Thông tin định danh & Thương hiệu */}
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="sm:col-span-2">
                    <Input
                      id="partnerName"
                      label="Tên đối tác / Trường học *"
                      type="text"
                      autoComplete="organization"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="VD: Đại học Bách Khoa TP.HCM"
                      required
                    />
                  </div>
                  <div>
                    <Input
                      id="partnerSlug"
                      label="Slug định danh *"
                      type="text"
                      value={slug}
                      onChange={(e) => setSlug(e.target.value)}
                      placeholder="VD: hcmut"
                      className="font-mono"
                      required
                    />
                  </div>
                </div>

                <Textarea
                  id="partnerDesc"
                  label="Mô tả giới thiệu"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Giới thiệu sơ lược về tổ chức đối tác…"
                  rows={2}
                />

                <Input
                  id="partnerWebsite"
                  label="Website chính thức"
                  type="url"
                  inputMode="url"
                  autoComplete="url"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  placeholder="https://hcmut.edu.vn"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="partnerLogo"
                      className="block text-sm font-medium text-foreground mb-1.5"
                    >
                      Logo đối tác
                    </label>
                    <ImageUploadField
                      id="partnerLogo"
                      compact
                      folder="public/logos"
                      itemLabel="logo"
                      value={logoUrl}
                      onChange={setLogoUrl}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="partnerBanner"
                      className="block text-sm font-medium text-foreground mb-1.5"
                    >
                      Banner bìa
                    </label>
                    <ImageUploadField
                      id="partnerBanner"
                      compact
                      folder="public/banners"
                      itemLabel="banner"
                      value={bannerUrl}
                      onChange={setBannerUrl}
                    />
                  </div>
                </div>

                <div>
                  <Input
                    id="partnerDomains"
                    label="Tên miền được phép cấp chứng chỉ"
                    helperText="Nhập nhiều tên miền phân cách bởi dấu phẩy."
                    type="text"
                    value={allowedDomainsStr}
                    onChange={(e) => setAllowedDomainsStr(e.target.value)}
                    placeholder="hcmut.edu.vn, vnuhcm.edu.vn"
                  />
                  {allowedDomainsStr.trim() && (
                    <div className="flex flex-wrap gap-2 pt-2.5">
                      {allowedDomainsStr
                        .split(",")
                        .map((s) => s.trim())
                        .filter(Boolean)
                        .map((domain) => (
                          <Chip
                            key={domain}
                            variant="input"
                            onRemove={() => {
                              const updated = allowedDomainsStr
                                .split(",")
                                .map((s) => s.trim())
                                .filter((s) => s && s !== domain)
                                .join(", ");
                              setAllowedDomainsStr(updated);
                            }}
                          >
                            {domain}
                          </Chip>
                        ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Nhóm 2: Thông tin Người ký mặc định */}
              <div className="rounded-2xl bg-background/60 border border-border/80 p-4 space-y-4">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-foreground flex items-center gap-2">
                    <PenTool className="size-4 text-primary shrink-0" aria-hidden="true" />
                    Thông tin người ký đại diện mặc định
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Hiển thị mặc định trên các chứng chỉ số do tổ chức phát hành.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    id="signerName"
                    label="Họ tên người ký"
                    type="text"
                    value={signerName}
                    onChange={(e) => setSignerName(e.target.value)}
                    placeholder="VD: GS.TS. Nguyễn Văn A"
                  />
                  <Input
                    id="signerTitle"
                    label="Chức danh"
                    type="text"
                    value={signerTitle}
                    onChange={(e) => setSignerTitle(e.target.value)}
                    placeholder="VD: Hiệu trưởng"
                  />
                </div>

                <div>
                  <label
                    htmlFor="signatureImg"
                    className="block text-sm font-medium text-foreground mb-1.5"
                  >
                    Ảnh chữ ký
                  </label>
                  <SignatureUploadField
                    id="signatureImg"
                    compact
                    value={signatureImageUrl}
                    onChange={setSignatureImageUrl}
                  />
                </div>
              </div>

              {/* Nhóm 3: Quản lý Quản trị viên Tổ chức (Chủ sở hữu) qua lời mời email */}
              <div className="rounded-2xl bg-background/60 border border-border/80 p-4 space-y-3.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-foreground flex items-center gap-2">
                      <Users className="size-4 text-primary shrink-0" aria-hidden="true" />
                      Quản trị viên tổ chức (Chủ sở hữu)
                    </h3>
                    <span className="px-2.5 py-0.5 rounded-full bg-primary/10 text-primary text-xs font-bold">
                      {editingPartner
                        ? `${persistedOrgAdmins.length} tài khoản`
                        : `${stagedAdmins.length} lời mời`}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Hệ thống sẽ gửi email kèm đường dẫn để người nhận đăng ký (nếu chưa có tài
                    khoản) hoặc đăng nhập và xác nhận quyền Chủ sở hữu.
                  </p>
                </div>

                {adminErrorMsg && (
                  <div className="p-2.5 bg-destructive/10 border border-destructive/30 text-destructive text-xs rounded-xl">
                    {adminErrorMsg}
                  </div>
                )}

                {editingPartner ? (
                  <>
                    <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                      {persistedOrgAdmins.length === 0 ? (
                        <p className="text-xs text-muted-foreground italic py-1">
                          Chưa có Chủ sở hữu nào xác nhận lời mời.
                        </p>
                      ) : (
                        persistedOrgAdmins.map((admin) => (
                          <div
                            key={admin.id}
                            className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-surface-container-low rounded-xl border border-border text-xs"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="size-7 rounded-full bg-primary/15 text-primary font-bold flex items-center justify-center text-xs shrink-0">
                                {admin.name.charAt(0).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold text-foreground truncate">
                                  {admin.name}
                                </p>
                                <p className="text-muted-foreground font-mono text-xs truncate">
                                  {admin.email}
                                </p>
                              </div>
                            </div>
                            <IconButton
                              variant="standard"
                              size="xs"
                              type="button"
                              disabled={removeMemberMutation.isPending}
                              onClick={() => handleRemovePartnerAdmin(admin.id)}
                              className="text-destructive hover:bg-destructive/10 shrink-0"
                              aria-label="Gỡ Quản trị viên"
                            >
                              <X className="size-4" aria-hidden="true" />
                            </IconButton>
                          </div>
                        ))
                      )}
                    </div>

                    {pendingOwnerInvitations.length > 0 && (
                      <div className="space-y-2 pt-2 border-t border-border/60">
                        <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                          <Clock className="size-3.5" aria-hidden="true" />
                          Lời mời đang chờ xác nhận ({pendingOwnerInvitations.length})
                        </p>
                        <div className="space-y-2 max-h-36 overflow-y-auto pr-1">
                          {pendingOwnerInvitations.map((inv) => {
                            const isExpired = inv.status === InvitationStatus.EXPIRED;
                            const isUnregistered = !inv.inviteeId;
                            return (
                              <div
                                key={inv.id}
                                className="flex items-center justify-between gap-2 px-3.5 py-2 bg-muted/40 rounded-xl border border-dashed border-border text-xs"
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <Mail
                                    className="size-4 text-primary shrink-0"
                                    aria-hidden="true"
                                  />
                                  <div className="min-w-0">
                                    <p className="font-mono text-foreground truncate">
                                      {inv.inviteeEmail}
                                    </p>
                                    <div className="mt-0.5">
                                      <Badge
                                        variant={
                                          isExpired
                                            ? "error"
                                            : isUnregistered
                                              ? "warning"
                                              : "primary"
                                        }
                                        size="sm"
                                      >
                                        {isExpired
                                          ? "Hết hạn"
                                          : isUnregistered
                                            ? "Chờ đăng ký & xác nhận"
                                            : "Chờ xác nhận"}
                                      </Badge>
                                    </div>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <IconButton
                                    variant="standard"
                                    size="xs"
                                    type="button"
                                    disabled={
                                      resendingInviteId === inv.id || cancellingInviteId === inv.id
                                    }
                                    onClick={() => handleResendOwnerInvite(inv.id)}
                                    aria-label="Gửi lại email lời mời"
                                    title="Gửi lại email lời mời"
                                  >
                                    <RotateCw
                                      className={cn(
                                        "size-3.5",
                                        resendingInviteId === inv.id && "animate-spin",
                                      )}
                                      aria-hidden="true"
                                    />
                                  </IconButton>
                                  <IconButton
                                    variant="standard"
                                    size="xs"
                                    type="button"
                                    disabled={
                                      cancellingInviteId === inv.id || resendingInviteId === inv.id
                                    }
                                    onClick={() => handleCancelOwnerInvite(inv.id)}
                                    className="shrink-0"
                                    aria-label="Hủy lời mời"
                                    title="Hủy lời mời"
                                  >
                                    <X className="size-4 text-destructive" aria-hidden="true" />
                                  </IconButton>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                    {stagedAdmins.length === 0 ? (
                      <p className="text-xs text-muted-foreground italic py-1">
                        Chưa có email Chủ sở hữu nào trong danh sách mời.
                      </p>
                    ) : (
                      stagedAdmins.map((admin) => (
                        <div
                          key={admin.id}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-surface-container-low rounded-xl border border-border text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Mail className="size-4 text-primary shrink-0" aria-hidden="true" />
                            <div className="min-w-0 flex flex-wrap items-center gap-2">
                              <span className="font-mono font-medium text-foreground truncate">
                                {admin.email}
                              </span>
                              <Badge variant="primary" size="sm">
                                Sẽ gửi email mời
                              </Badge>
                            </div>
                          </div>
                          <IconButton
                            variant="standard"
                            size="xs"
                            type="button"
                            onClick={() => handleRemovePartnerAdmin(admin.id)}
                            className="shrink-0"
                            aria-label="Bỏ khỏi danh sách mời"
                          >
                            <X className="size-4 text-destructive" aria-hidden="true" />
                          </IconButton>
                        </div>
                      ))
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] items-end gap-3 pt-1">
                  <Input
                    id="newAdminEmail"
                    label="Email Chủ sở hữu"
                    type="email"
                    value={newAdminEmail}
                    onChange={(e) => {
                      setNewAdminEmail(e.target.value);
                      if (adminErrorMsg) setAdminErrorMsg("");
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleInvitePartnerAdmin();
                      }
                    }}
                    placeholder="partner@domain.edu.vn"
                    className="font-mono"
                  />
                  <Button
                    type="button"
                    variant="tonal"
                    size="md"
                    loading={createInviteMutation.isPending}
                    leadingIcon={
                      editingPartner ? (
                        <Send className="size-4" aria-hidden="true" />
                      ) : (
                        <Plus className="size-4" aria-hidden="true" />
                      )
                    }
                    onClick={handleInvitePartnerAdmin}
                    className="shrink-0"
                  >
                    {editingPartner ? "Gửi lời mời" : "Thêm email mời"}
                  </Button>
                </div>
              </div>

              {/* Nhóm 4: Public Key PEM */}
              <Textarea
                id="publicKeyPem"
                label="Khóa công khai ký số (Public Key PEM)"
                helperText="Dùng để xác thực chữ ký số chuẩn OpenBadges v2.0 trên chứng chỉ."
                value={publicKeyPem}
                onChange={(e) => setPublicKeyPem(e.target.value)}
                placeholder="-----BEGIN PUBLIC KEY-----…"
                spellCheck={false}
                rows={3}
                className="font-mono text-xs leading-relaxed"
              />
            </div>

            <Dialog.Footer className="px-6 py-4 mt-0 border-t border-border/70 bg-surface-container/50 shrink-0">
              <Button type="button" variant="text" onClick={() => setIsModalOpen(false)}>
                {"Hủy"}
              </Button>
              <Button
                type="submit"
                variant="filled"
                disabled={createMutation.isPending || updateMutation.isPending}
              >
                {editingPartner ? "Cập nhật đối tác" : "Thêm đối tác"}
              </Button>
            </Dialog.Footer>
          </form>
        </Dialog.Content>
      </Dialog>

      <Dialog
        open={!!statusTargetPartner}
        onOpenChange={(open) => {
          if (!open) setStatusTargetPartner(null);
        }}
      >
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Icon
              icon={
                (statusTargetPartner?.status || "ACTIVE").toUpperCase() === "SUSPENDED" ? (
                  <CheckCircle2 className="size-6 text-success" aria-hidden="true" />
                ) : (
                  <Ban className="size-6 text-warning-text" aria-hidden="true" />
                )
              }
            />
            <Dialog.Title>
              {(statusTargetPartner?.status || "ACTIVE").toUpperCase() === "SUSPENDED"
                ? "Kích hoạt lại đối tác"
                : "Tạm khóa đối tác"}
            </Dialog.Title>
            <Dialog.Description>
              {(statusTargetPartner?.status || "ACTIVE").toUpperCase() === "SUSPENDED"
                ? `Bạn có chắc muốn kích hoạt lại đối tác "${statusTargetPartner?.name}"? Các suất học Enterprise Seat còn hiệu lực sẽ được khôi phục quyền truy cập.`
                : `Bạn có chắc muốn tạm khóa đối tác "${statusTargetPartner?.name}"? Toàn bộ suất học Enterprise Seat thuộc đối tác này sẽ tạm thời bị chặn quyền Paid Mode, chặn kích hoạt mới và chặn chấp nhận lời mời.`}
            </Dialog.Description>
          </Dialog.Header>
          <Dialog.Footer>
            <Button variant="text" onClick={() => setStatusTargetPartner(null)}>
              Hủy
            </Button>
            <Button
              variant="filled"
              onClick={async () => {
                if (!statusTargetPartner) return;
                const nextStatus =
                  (statusTargetPartner.status || "ACTIVE").toUpperCase() === "SUSPENDED"
                    ? "ACTIVE"
                    : "SUSPENDED";
                try {
                  await setStatusMutation.mutateAsync({
                    id: statusTargetPartner.id,
                    status: nextStatus,
                  });
                  toast.success(
                    nextStatus === "SUSPENDED"
                      ? `Đã tạm khóa đối tác "${statusTargetPartner.name}".`
                      : `Đã kích hoạt lại đối tác "${statusTargetPartner.name}".`,
                  );
                  setStatusTargetPartner(null);
                } catch (err) {
                  toast.error(mapConnectError(err, "Không thể cập nhật trạng thái đối tác."));
                }
              }}
              disabled={setStatusMutation.isPending}
            >
              {(statusTargetPartner?.status || "ACTIVE").toUpperCase() === "SUSPENDED"
                ? "Xác nhận kích hoạt"
                : "Xác nhận tạm khóa"}
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog>

      <Dialog
        open={!!deletingPartnerId}
        onOpenChange={(open) => {
          if (!open) setDeletingPartnerId(null);
        }}
      >
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Icon icon={<Trash2 className="size-6 text-error" aria-hidden="true" />} />
            <Dialog.Title>Xác nhận xoá đối tác</Dialog.Title>
            <Dialog.Description>
              Bạn có chắc chắn muốn xoá đối tác này khỏi hệ thống? Thao tác này không thể hoàn tác.
            </Dialog.Description>
          </Dialog.Header>
          <Dialog.Footer>
            <Button variant="text" onClick={() => setDeletingPartnerId(null)}>
              Hủy
            </Button>
            <Button
              variant="filled"
              className="bg-error text-on-error hover:bg-destructive-hover active:bg-destructive-active"
              onClick={handleDeleteConfirm}
              disabled={deleteMutation.isPending}
            >
              Xoá đối tác
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog>
    </main>
  );
}
