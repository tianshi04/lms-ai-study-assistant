"use client";

import React, { useId, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Dialog } from "@/components/ui/Dialog";
import { RadioGroup } from "@/components/ui/RadioGroup";
import { Button } from "@/components/ui/Button";
import { useCreateVNPayPaymentUrlMutation } from "@/lib/query_hooks";
import { PaymentTargetType, PlanType } from "@/gen/payment/v1/payment_pb";
import { ConnectError } from "@connectrpc/connect";
import { Check, AlertCircle } from "lucide-react";
import { Progress } from "@/components/ui/Progress";
import { cn } from "@/lib/utils";

const PLUS_MONTHLY_PRICE_VND = 790_000;
const PLUS_YEARLY_PRICE_VND = 5_900_000;
const YEARLY_SAVING_PERCENT = Math.round(
  (1 - PLUS_YEARLY_PRICE_VND / (PLUS_MONTHLY_PRICE_VND * 12)) * 100,
);

type PlanOption = "SINGLE" | "PLUS_MONTHLY" | "PLUS_YEARLY";

const formatVnd = (amount: number) => `${amount.toLocaleString("vi-VN")}\u00a0VNĐ`;

interface PaymentCheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  courseId: string;
  courseTitle?: string;
  priceVnd?: number;
}

export function PaymentCheckoutModal({
  isOpen,
  onClose,
  courseId,
  courseTitle = "Khóa học",
  priceVnd = 1190000,
}: PaymentCheckoutModalProps) {
  const fieldId = useId();
  const [selectedOption, setSelectedOption] = useState<PlanOption>("SINGLE");
  const [feedbackMsg, setFeedbackMsg] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const vnpayMutation = useCreateVNPayPaymentUrlMutation({
    onSuccess: (data) => {
      if (data.success && data.paymentUrl) {
        setFeedbackMsg({
          type: "success",
          text: "Đang chuyển sang cổng thanh toán VNPay…",
        });
        window.location.href = data.paymentUrl;
      } else {
        setFeedbackMsg({
          type: "error",
          text: data.message || "Không thể tạo liên kết thanh toán VNPay.",
        });
      }
    },
    onError: (err) => {
      setFeedbackMsg({
        type: "error",
        text: ConnectError.from(err).rawMessage || "Lỗi kết nối tới cổng thanh toán VNPay.",
      });
    },
  });

  const isLoading = vnpayMutation.isPending;

  const handleCheckout = () => {
    setFeedbackMsg(null);
    if (selectedOption === "SINGLE") {
      vnpayMutation.mutate({
        targetType: PaymentTargetType.COURSE,
        targetId: courseId,
      });
    } else if (selectedOption === "PLUS_MONTHLY") {
      vnpayMutation.mutate({
        targetType: PaymentTargetType.SYSTEM_SUBSCRIPTION,
        targetId: "coursera_plus",
        planType: PlanType.MONTHLY,
      });
    } else if (selectedOption === "PLUS_YEARLY") {
      vnpayMutation.mutate({
        targetType: PaymentTargetType.SYSTEM_SUBSCRIPTION,
        targetId: "coursera_plus",
        planType: PlanType.YEARLY,
      });
    }
  };

  const options: {
    value: PlanOption;
    title: string;
    description: string;
    price: number;
    priceNote: string;
    badge?: string;
  }[] = [
    {
      value: "SINGLE",
      title: "Mua lẻ khóa học này",
      description: courseTitle,
      price: priceVnd,
      priceNote: "Học vĩnh viễn",
    },
    {
      value: "PLUS_MONTHLY",
      title: "LMS AI Plus theo tháng",
      description: "Học mọi khóa trên nền tảng",
      price: PLUS_MONTHLY_PRICE_VND,
      priceNote: "cho 30 ngày",
    },
    {
      value: "PLUS_YEARLY",
      title: "LMS AI Plus theo năm",
      description: "Học mọi khóa trên nền tảng",
      price: PLUS_YEARLY_PRICE_VND,
      priceNote: "cho 365 ngày",
      badge: `Tiết kiệm ${YEARLY_SAVING_PERCENT}%`,
    },
  ];
  const selectedPrice = options.find((option) => option.value === selectedOption)?.price ?? 0;

  return (
    <Dialog.Root open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <Dialog.Content size="lg">
        <Dialog.Header>
          <Dialog.Title>Nâng cấp quyền truy cập đầy đủ</Dialog.Title>
          <Dialog.Description className="mt-2">
            Làm bài kiểm tra tính điểm, bài thực hành, chấm chéo và nhận chứng chỉ xác thực.
          </Dialog.Description>
        </Dialog.Header>

        {feedbackMsg && (
          <div
            role={feedbackMsg.type === "error" ? "alert" : "status"}
            className={cn(
              "p-3 rounded-lg text-sm font-medium mt-4 flex items-center gap-2 border",
              feedbackMsg.type === "success"
                ? "bg-success/10 text-success border-success/30"
                : "bg-destructive/10 text-destructive border-destructive/30",
            )}
          >
            {feedbackMsg.type === "success" ? (
              <Check className="size-5 shrink-0 text-success" aria-hidden="true" />
            ) : (
              <AlertCircle className="size-5 shrink-0 text-destructive" aria-hidden="true" />
            )}
            <span>{feedbackMsg.text}</span>
          </div>
        )}

        <RadioGroup
          aria-label="Chọn gói thanh toán"
          value={selectedOption}
          onValueChange={(value) => setSelectedOption(value as PlanOption)}
          disabled={isLoading}
          className="mt-5 gap-3"
        >
          {options.map((option) => {
            const id = `${fieldId}-${option.value}`;
            return (
              <label
                key={option.value}
                htmlFor={id}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors duration-[var(--duration-fast)]",
                  "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2",
                  selectedOption === option.value
                    ? "border-primary bg-primary/5 ring-1 ring-primary"
                    : "border-input hover:border-border-strong hover:bg-muted/50",
                  isLoading && "cursor-not-allowed",
                )}
              >
                <RadioGroup.Item
                  id={id}
                  value={option.value}
                  aria-labelledby={`${id}-title`}
                  aria-describedby={`${id}-description ${id}-price`}
                  className="focus-visible:ring-0 focus-visible:ring-offset-0"
                />
                <span className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:justify-between sm:gap-4">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span
                        id={`${id}-title`}
                        className="text-base leading-normal font-semibold text-foreground"
                      >
                        {option.title}
                      </span>
                      {option.badge && (
                        <Badge variant="success" size="sm">
                          {option.badge}
                        </Badge>
                      )}
                    </span>
                    <span
                      id={`${id}-description`}
                      className="mt-1 block text-sm leading-normal wrap-break-word text-muted-foreground"
                    >
                      {option.description}
                    </span>
                  </span>
                  <span
                    id={`${id}-price`}
                    className="flex shrink-0 flex-wrap items-baseline gap-x-2 sm:block sm:text-right"
                  >
                    <span className="block text-base leading-normal font-semibold whitespace-nowrap text-foreground tabular-nums">
                      {formatVnd(option.price)}
                    </span>
                    <span className="block text-xs text-muted-foreground sm:mt-1">
                      {option.priceNote}
                    </span>
                  </span>
                </span>
              </label>
            );
          })}
        </RadioGroup>

        <div className="mt-6 flex items-baseline justify-between gap-4 border-t border-border pt-4">
          <span className="text-sm text-muted-foreground">Tổng thanh toán</span>
          <span
            aria-live="polite"
            className="text-xl font-bold whitespace-nowrap text-foreground tabular-nums"
          >
            {formatVnd(selectedPrice)}
          </span>
        </div>

        <Dialog.Footer className="flex-row">
          <Button variant="text" size="lg" onClick={onClose} disabled={isLoading}>
            <span className="whitespace-nowrap">Hủy bỏ</span>
          </Button>
          <Button
            onClick={handleCheckout}
            disabled={isLoading}
            variant="filled"
            size="lg"
            className="flex-1 sm:min-w-48 sm:flex-none"
          >
            {isLoading ? (
              <span aria-live="polite" className="flex items-center gap-2">
                <Progress.Circular size="sm" className="size-4" ariaLabel="Đang kết nối VNPay" />
                Đang kết nối VNPay…
              </span>
            ) : (
              <span className="whitespace-nowrap">Thanh toán qua VNPay</span>
            )}
          </Button>
        </Dialog.Footer>
      </Dialog.Content>
    </Dialog.Root>
  );
}
