"use client";

import { Suspense, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CircleDollarSign, KeyRound, ShoppingBag } from "lucide-react";
import { Tabs } from "@/components/ui/Tabs";
import { Progress } from "@/components/ui/Progress";
import { usePageAction } from "@/lib/ai_page_actions";
import OrdersAndPlusTab from "./components/OrdersAndPlusTab";
import FinancialAidTab from "./components/FinancialAidTab";
import { EnterpriseRedeemTab } from "./components/EnterpriseRedeemTab";

type BillingTab = "orders" | "financial-aid" | "redeem";

function BillingContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  const activeTab: BillingTab = useMemo(() => {
    const raw = (searchParams.get("tab") || "").toLowerCase();
    if (raw === "financial-aid" || searchParams.get("courseId")) return "financial-aid";
    if (raw === "redeem") return "redeem";
    return "orders";
  }, [searchParams]);

  const handleTabChange = (val: string) => {
    const nextTab = val as BillingTab;
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", nextTab);
    if (nextTab !== "financial-aid") {
      params.delete("courseId");
    }
    router.replace(`/billing?${params.toString()}`, { scroll: false });
  };

  usePageAction({
    id: "switch-billing-tab",
    label: "Chuyển tab trên trang Thanh toán & Hỗ trợ tài chính",
    policy: "auto",
    paramsHint: "orders | financial-aid | redeem",
    run: (value) => {
      const normalized = (value ?? "").trim().toLowerCase();
      if (normalized === "orders" || normalized === "plus" || normalized === "đơn hàng") {
        handleTabChange("orders");
        return "Đã chuyển sang tab Gói Plus & Đơn hàng.";
      }
      if (normalized === "financial-aid" || normalized === "học bổng") {
        handleTabChange("financial-aid");
        return "Đã chuyển sang tab Hỗ trợ Tài chính.";
      }
      if (
        normalized === "redeem" ||
        normalized === "enterprise" ||
        normalized === "mã doanh nghiệp"
      ) {
        handleTabChange("redeem");
        return "Đã chuyển sang tab Mã Doanh nghiệp.";
      }
      return "Tab không hợp lệ. Vui lòng chọn: orders, financial-aid hoặc redeem.";
    },
  });

  return (
    <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-foreground">
          Thanh toán, Gói Plus &amp; Hỗ trợ Tài chính
        </h1>
        <p className="text-sm text-muted-foreground">
          Quản lý đơn hàng khóa học, gói LMS AI Plus, đơn xin học bổng và mã suất học doanh nghiệp.
        </p>
      </div>

      <Tabs.Root value={activeTab} onValueChange={(v) => handleTabChange(String(v))}>
        <Tabs.List className="mb-6 flex-wrap max-w-full">
          <Tabs.Tab value="orders" className="gap-2">
            <ShoppingBag className="size-4" aria-hidden="true" />
            <span>Gói Plus &amp; Đơn hàng</span>
          </Tabs.Tab>
          <Tabs.Tab value="financial-aid" className="gap-2">
            <CircleDollarSign className="size-4" aria-hidden="true" />
            <span>Hỗ trợ Tài chính</span>
          </Tabs.Tab>
          <Tabs.Tab value="redeem" className="gap-2">
            <KeyRound className="size-4" aria-hidden="true" />
            <span>Mã Doanh nghiệp</span>
          </Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="orders">
          <OrdersAndPlusTab />
        </Tabs.Panel>

        <Tabs.Panel value="financial-aid">
          <FinancialAidTab />
        </Tabs.Panel>

        <Tabs.Panel value="redeem">
          <EnterpriseRedeemTab />
        </Tabs.Panel>
      </Tabs.Root>
    </main>
  );
}

export default function BillingPage() {
  return (
    <Suspense
      fallback={
        <div className="flex-1 flex items-center justify-center py-24">
          <Progress.Circular size="md" ariaLabel="Đang tải trang thanh toán" />
        </div>
      }
    >
      <BillingContent />
    </Suspense>
  );
}
