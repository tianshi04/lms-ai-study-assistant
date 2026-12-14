"use client";

import { useState } from "react";
import { Building2, Check, KeyRound, X } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useSaveEnterpriseKeyMutation } from "@/lib/query_hooks";
import { Surface } from "@/components/ui/Surface";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";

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
          text: res.message || "Kích hoạt Suất học Doanh nghiệp thành công!",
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
    <Surface
      variant="low"
      shape="2xl"
      className="p-6 sm:p-8 max-w-2xl space-y-6"
      data-ai-private="true"
    >
      <div className="flex items-start gap-4">
        <div className="size-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
          <Building2 className="size-6" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <h2 className="text-lg font-extrabold text-foreground">
            Kích hoạt Mã Suất học Doanh nghiệp (Enterprise License Key)
          </h2>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Nếu trường đại học hoặc doanh nghiệp của bạn cấp mã tài trợ học tập, hãy nhập mã tại đây
            để mở khóa quyền học đầy đủ và nhận chứng chỉ miễn phí.
          </p>
        </div>
      </div>

      {message && (
        <div
          role="status"
          className={`p-4 rounded-2xl text-sm font-semibold flex items-center gap-2.5 border ${
            message.type === "success"
              ? "bg-success/10 text-success border-success/30"
              : "bg-destructive/10 text-destructive border-destructive/30"
          }`}
        >
          {message.type === "success" ? (
            <Check className="size-4 shrink-0" aria-hidden="true" />
          ) : (
            <X className="size-4 shrink-0" aria-hidden="true" />
          )}
          <span>{message.text}</span>
        </div>
      )}

      <form onSubmit={handleSaveKey} className="space-y-4">
        <Input
          id="enterpriseKey"
          label="Mã Suất học Doanh nghiệp (Enterprise Key)"
          type="text"
          value={enterpriseKey}
          onChange={(e) => setEnterpriseKey(e.target.value)}
          placeholder="Ví dụ: HCMUT-ENTERPRISE-2026"
          className="font-mono"
          required
        />
        <div className="flex justify-end">
          <Button
            type="submit"
            variant="filled"
            disabled={saveKeyMutation.isPending || !enterpriseKey.trim()}
            className="gap-2"
          >
            <KeyRound className="size-4" aria-hidden="true" />
            <span>
              {saveKeyMutation.isPending ? "Đang kích hoạt…" : "Lưu & Kích hoạt Suất học"}
            </span>
          </Button>
        </div>
      </form>
    </Surface>
  );
}
