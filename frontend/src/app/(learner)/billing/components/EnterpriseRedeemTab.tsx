"use client";

import { useState } from "react";
import { Building2, CheckCircle2, KeyRound, X, XCircle } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useSaveEnterpriseKeyMutation } from "@/lib/query_hooks";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";

export function EnterpriseRedeemTab() {
  const { userId } = useAuth();
  const [enterpriseKey, setEnterpriseKey] = useState("");
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const saveKeyMutation = useSaveEnterpriseKeyMutation();

  const handleSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enterpriseKey.trim() || !userId) return;

    setMessage(null);
    try {
      const res = await saveKeyMutation.mutateAsync({
        userId,
        enterpriseSeatKey: enterpriseKey.trim(),
      });
      if (res.success) {
        setMessage({
          type: "success",
          text: res.message || "Kích hoạt suất học doanh nghiệp thành công.",
        });
        setEnterpriseKey("");
      } else {
        setMessage({
          type: "error",
          text: res.message || "Mã suất học không hợp lệ hoặc đã được sử dụng.",
        });
      }
    } catch (err: unknown) {
      setMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Đã xảy ra lỗi khi kích hoạt mã doanh nghiệp.",
      });
    }
  };

  return (
    <section
      className="bg-card rounded-2xl border border-border/80 p-5 sm:p-6 max-w-2xl space-y-5"
      data-ai-private="true"
    >
      <div className="flex items-start gap-3.5">
        <div className="size-9 rounded-xl bg-primary-container text-primary flex items-center justify-center shrink-0 mt-0.5">
          <Building2 className="size-4" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h2 className="text-base font-bold text-foreground">
            Kích hoạt mã suất học doanh nghiệp
          </h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Nếu trường đại học, doanh nghiệp hoặc tổ chức đối tác cấp mã tài trợ học tập, nhập mã
            tại đây để mở khóa quyền học đầy đủ và nhận chứng chỉ miễn phí (mã gắn với Tổ chức sẽ áp
            dụng cho các khóa học do Tổ chức đó phát hành; mã độc lập áp dụng toàn sàn).
          </p>
        </div>
      </div>

      {message && (
        <div
          role={message.type === "error" ? "alert" : "status"}
          className={cn(
            "p-3.5 rounded-xl border border-border bg-surface-container-low border-s-2 flex items-start justify-between gap-3",
            message.type === "success" ? "border-s-success" : "border-s-destructive",
          )}
        >
          <div className="flex items-start gap-2.5">
            {message.type === "success" ? (
              <CheckCircle2 className="size-4 text-success shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <XCircle className="size-4 text-destructive shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <p className="text-xs font-medium text-foreground leading-relaxed">{message.text}</p>
          </div>
          <IconButton
            type="button"
            variant="standard"
            size="xs"
            onClick={() => setMessage(null)}
            aria-label="Đóng thông báo"
          >
            <X className="size-3.5" aria-hidden="true" />
          </IconButton>
        </div>
      )}

      <form onSubmit={handleSaveKey} className="space-y-4">
        <Input
          id="enterpriseKey"
          label="Mã suất học doanh nghiệp"
          type="text"
          value={enterpriseKey}
          onChange={(e) => setEnterpriseKey(e.target.value)}
          placeholder="Ví dụ: HCMUT-ENTERPRISE-2026"
          required
        />
        <div className="flex justify-end">
          <Button
            type="submit"
            variant="filled"
            size="sm"
            disabled={saveKeyMutation.isPending || !enterpriseKey.trim()}
          >
            <KeyRound className="size-4" aria-hidden="true" />
            <span>{saveKeyMutation.isPending ? "Đang kích hoạt…" : "Kích hoạt suất học"}</span>
          </Button>
        </div>
      </form>
    </section>
  );
}
