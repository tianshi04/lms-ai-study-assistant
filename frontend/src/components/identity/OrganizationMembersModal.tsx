"use client";

import React, { useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";
import { Input } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import {
  useOrganizationMembersQuery,
  useAddOrganizationMemberMutation,
  useRemoveOrganizationMemberMutation,
} from "@/lib/query_hooks";
import { mapConnectError } from "@/lib/connect_error_mapper";
import { UserPlus, Trash2, Shield, UserCheck } from "lucide-react";
import { Progress } from "@/components/ui/Progress";

interface OrganizationMembersModalProps {
  isOpen: boolean;
  onClose: () => void;
  organizationId?: string;
}

export const OrganizationMembersModal: React.FC<OrganizationMembersModalProps> = ({
  isOpen,
  onClose,
  organizationId = "partner_community",
}) => {
  const [email, setEmail] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [removingMember, setRemovingMember] = useState<{
    userId: string;
    memberName: string;
  } | null>(null);

  const {
    data: members = [],
    isLoading,
    isError,
    refetch,
  } = useOrganizationMembersQuery(organizationId, {
    enabled: isOpen,
  });

  const addMemberMutation = useAddOrganizationMemberMutation({
    onSuccess: (data) => {
      setSuccessMsg(`Đã thêm ${data.email || "thành viên"} vào tổ chức thành công!`);
      setErrorMsg("");
      setEmail("");
      refetch();
    },
    onError: (err) => {
      setErrorMsg(mapConnectError(err, "Không thể thêm thành viên vào tổ chức."));
      setSuccessMsg("");
    },
  });

  const removeMemberMutation = useRemoveOrganizationMemberMutation({
    onSuccess: () => {
      setSuccessMsg("Đã xóa thành viên khỏi tổ chức thành công!");
      setErrorMsg("");
      refetch();
    },
    onError: (err) => {
      setErrorMsg(mapConnectError(err, "Không thể xóa thành viên."));
      setSuccessMsg("");
    },
  });

  const handleAddMember = (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setErrorMsg("Vui lòng nhập email người dùng.");
      return;
    }
    setErrorMsg("");
    setSuccessMsg("");
    addMemberMutation.mutate({
      organizationId,
      email: email.trim(),
      roleId: "INSTRUCTOR",
    });
  };

  const handleRemoveMember = (userId: string, memberName: string) => {
    setRemovingMember({ userId, memberName });
  };

  const executeRemoveMember = () => {
    if (!removingMember) return;
    setErrorMsg("");
    setSuccessMsg("");
    removeMemberMutation.mutate(
      { organizationId, userId: removingMember.userId },
      {
        onSettled: () => setRemovingMember(null),
      },
    );
  };

  const getRoleBadge = (roleName?: string) => {
    const lowerRole = roleName?.toLowerCase() || "";
    if (lowerRole.includes("owner") || lowerRole.includes("admin")) {
      return (
        <Badge variant="primary" className="gap-1">
          <Shield className="size-3.5" aria-hidden="true" /> Chủ sở hữu
        </Badge>
      );
    }
    return (
      <Badge variant="secondary" className="gap-1">
        <UserCheck className="size-3.5" aria-hidden="true" /> Giảng viên
      </Badge>
    );
  };

  return (
    <>
      <Dialog
        open={isOpen}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <Dialog.Content size="lg">
          <Dialog.Header>
            <Dialog.Icon icon={<UserPlus className="size-6 text-primary" aria-hidden="true" />} />
            <Dialog.Title>Mời Giảng viên vào Tổ chức</Dialog.Title>
            <Dialog.Description>
              Chỉ Owner/Admin của Tổ chức mới có quyền mời thành viên mới vào làm Giảng viên
              (Instructor) cho Organization.
            </Dialog.Description>
          </Dialog.Header>

          <div className="space-y-6 my-4">
            {/* Form thêm giảng viên */}
            <form
              onSubmit={handleAddMember}
              className="bg-muted/40 p-4 rounded-xl border border-border space-y-4"
            >
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <UserPlus className="size-4 text-primary" aria-hidden="true" />
                Mời Giảng viên mới qua Email
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-9">
                  <Input
                    type="email"
                    placeholder="nhap.email@domain.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>
                <div className="sm:col-span-3">
                  <Button
                    type="submit"
                    variant="filled"
                    className="w-full"
                    disabled={addMemberMutation.isPending}
                  >
                    Mời Giảng viên
                  </Button>
                </div>
              </div>

              {errorMsg && (
                <p className="text-xs text-destructive bg-destructive/10 p-2.5 rounded-lg border border-destructive/20">
                  {errorMsg}
                </p>
              )}

              {successMsg && (
                <p className="text-xs text-success bg-success/10 p-2.5 rounded-lg border border-success/20">
                  {successMsg}
                </p>
              )}
            </form>

            {/* Danh sách thành viên */}
            <div className="space-y-3">
              <h3 className="text-sm font-semibold text-foreground flex items-center justify-between">
                <span>Danh sách thành viên hiện tại ({members.length})</span>
                {isLoading && (
                  <Progress.Circular
                    size="sm"
                    className="size-4"
                    ariaLabel="Đang tải danh sách thành viên"
                  />
                )}
              </h3>

              {isError && (
                <div className="p-4 text-center text-xs text-destructive bg-destructive/10 rounded-xl">
                  Không thể tải danh sách thành viên tổ chức.
                </div>
              )}

              {!isLoading && members.length === 0 && (
                <div className="p-8 text-center text-sm text-muted-foreground border border-dashed border-border rounded-xl">
                  Chưa có thành viên nào trong Organization này.
                </div>
              )}

              {members.length > 0 && (
                <div className="divide-y divide-border rounded-xl border border-border overflow-hidden bg-card">
                  {members.map((member) => (
                    <div
                      key={member.memberId || member.userId}
                      className="p-3.5 flex items-center justify-between hover:bg-muted/30 transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <div className="size-9 rounded-full bg-primary/10 text-primary font-bold flex items-center justify-center text-sm uppercase shrink-0">
                          {member.fullName ? member.fullName.charAt(0) : "U"}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-foreground">
                              {member.fullName || "Người dùng"}
                            </span>
                            {getRoleBadge(member.roleName || member.roleId)}
                          </div>
                          <span className="text-xs text-muted-foreground">{member.email}</span>
                        </div>
                      </div>

                      <IconButton
                        variant="standard"
                        size="sm"
                        onClick={() =>
                          handleRemoveMember(member.userId, member.fullName || member.email)
                        }
                        disabled={removeMemberMutation.isPending}
                        aria-label={`Xóa thành viên ${member.fullName || member.email}`}
                        className="text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </IconButton>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog>

      <Dialog
        open={Boolean(removingMember)}
        onOpenChange={(open) => {
          if (!open) setRemovingMember(null);
        }}
      >
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Icon
              className="bg-destructive/10 text-destructive"
              icon={<Trash2 className="size-6 text-destructive" aria-hidden="true" />}
            />
            <Dialog.Title>Xác nhận xóa thành viên</Dialog.Title>
            <Dialog.Description>
              {removingMember
                ? `Bạn có chắc chắn muốn xóa "${removingMember.memberName}" khỏi tổ chức?`
                : ""}
            </Dialog.Description>
          </Dialog.Header>
          <Dialog.Footer>
            <Button variant="text" onClick={() => setRemovingMember(null)}>
              Hủy
            </Button>
            <Button
              variant="filled"
              className="bg-destructive text-destructive-foreground hover:bg-destructive-hover active:bg-destructive-active"
              onClick={executeRemoveMember}
              disabled={removeMemberMutation.isPending}
            >
              Xóa thành viên
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog>
    </>
  );
};
