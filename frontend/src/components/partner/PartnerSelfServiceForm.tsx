"use client";

import { useState } from "react";
import Image from "next/image";
import { type Partner } from "@/gen/partner/v1/partner_pb";
import { useUpdatePartnerMutation, useRotatePartnerKeyPairMutation } from "@/lib/query_hooks";
import { mapConnectError } from "@/lib/connect_error_mapper";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { IconButton } from "@/components/ui/IconButton";
import { ImageUploadField } from "@/components/ui/ImageUploadField";
import { Input } from "@/components/ui/Input";
import { SignatureUploadField } from "@/components/ui/SignatureUploadField";
import { Textarea } from "@/components/ui/Textarea";
import { Dialog } from "@/components/ui/Dialog";
import { Check, X, RefreshCw, Download, Copy, KeyRound } from "lucide-react";

/** Converts an RSA public key from PEM to JWK; null when the PEM is not such a key. */
async function publicKeyPemToJwk(pem: string) {
  try {
    const base64 = pem.replace(/-----[^-]+-----|\s/g, "");
    const der = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
    const key = await crypto.subtle.importKey("spki", der, algorithm, true, ["verify"]);
    const { kty, n, e } = await crypto.subtle.exportKey("jwk", key);
    return { kty, n, e };
  } catch {
    return null;
  }
}

export interface PartnerSelfServiceFormProps {
  activePartner: Partner;
  refetchPartners: () => unknown;
  slugReadOnly?: boolean;
}

export function PartnerSelfServiceForm({
  activePartner,
  refetchPartners,
  slugReadOnly = false,
}: PartnerSelfServiceFormProps) {
  const updateMutation = useUpdatePartnerMutation();
  const rotateKeyPairMutation = useRotatePartnerKeyPairMutation();

  const [name, setName] = useState(activePartner.name || "");
  const [slug, setSlug] = useState(activePartner.slug || "");
  const [description, setDescription] = useState(activePartner.description || "");
  const [logoUrl, setLogoUrl] = useState(activePartner.logoUrl || "");
  const [bannerUrl, setBannerUrl] = useState(activePartner.bannerUrl || "");
  const [websiteUrl, setWebsiteUrl] = useState(activePartner.websiteUrl || "");
  const [allowedDomainsStr, setAllowedDomainsStr] = useState(
    (activePartner.allowedDomains || []).join(", "),
  );
  const [signatureImageUrl, setSignatureImageUrl] = useState(activePartner.signatureImageUrl || "");
  const [signerName, setSignerName] = useState(activePartner.signerName || "");
  const [signerTitle, setSignerTitle] = useState(activePartner.signerTitle || "");
  const [publicKeyPem, setPublicKeyPem] = useState(activePartner.publicKeyPem || "");

  const [historicalPublicKeys, setHistoricalPublicKeys] = useState<string[]>(
    activePartner.historicalPublicKeys || [],
  );
  const [showRotateConfirm, setShowRotateConfirm] = useState(false);

  if (
    activePartner.historicalPublicKeys &&
    activePartner.historicalPublicKeys.length > historicalPublicKeys.length
  ) {
    setHistoricalPublicKeys(activePartner.historicalPublicKeys);
  }

  const [statusMessage, setStatusMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);

    const allowedDomains = allowedDomainsStr
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      await updateMutation.mutateAsync({
        id: activePartner.id,
        name: name.trim(),
        slug: slug.trim(),
        description: description.trim(),
        logoUrl: logoUrl.trim(),
        bannerUrl: bannerUrl.trim(),
        websiteUrl: websiteUrl.trim(),
        allowedDomains,
        signatureImageUrl: signatureImageUrl.trim(),
        signerName: signerName.trim(),
        signerTitle: signerTitle.trim(),
        publicKeyPem,
      });
      await refetchPartners();
      setStatusMessage({
        type: "success",
        text: "Cập nhật thông tin cấu hình tổ chức thành công!",
      });
    } catch (err: unknown) {
      setStatusMessage({
        type: "error",
        text: mapConnectError(err, "Cập nhật thất bại"),
      });
    }
  };

  const executeRotateKeyPair = async () => {
    setStatusMessage(null);
    try {
      const oldPem = publicKeyPem;
      const newPem = await rotateKeyPairMutation.mutateAsync({ partnerId: activePartner.id });
      if (oldPem && !historicalPublicKeys.includes(oldPem)) {
        setHistoricalPublicKeys((prev) => [...prev, oldPem]);
      }
      setPublicKeyPem(newPem);
      await refetchPartners();
      setStatusMessage({ type: "success", text: "Đã xoay & tạo cặp khóa ký số mới thành công!" });
    } catch (err: unknown) {
      setStatusMessage({
        type: "error",
        text: mapConnectError(err, "Tạo khóa ký số thất bại"),
      });
    } finally {
      setShowRotateConfirm(false);
    }
  };

  const handleCopyPublicKey = () => {
    if (!publicKeyPem) return;
    navigator.clipboard.writeText(publicKeyPem);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2500);
  };

  const handleDownloadOpenBadgesJson = async () => {
    const issuerId = `${window.location.origin}/partners/${activePartner.slug}`;
    const publicKeys = await Promise.all(
      [publicKeyPem, ...historicalPublicKeys].filter(Boolean).map(publicKeyPemToJwk),
    );
    const verificationMethod = publicKeys
      .filter((jwk) => jwk !== null)
      .map((publicKeyJwk, idx) => ({
        id: `${issuerId}#key-${idx + 1}`,
        type: "JsonWebKey",
        controller: issuerId,
        publicKeyJwk,
      }));
    const issuerSchema = {
      "@context": [
        "https://www.w3.org/ns/cid/v1",
        "https://purl.imsglobal.org/spec/ob/v3p0/context-3.0.3.json",
      ],
      id: issuerId,
      type: ["Profile"],
      name: name || activePartner.name,
      url: websiteUrl || issuerId,
      description: description || "Tổ chức phát hành chứng chỉ số hợp lệ",
      ...(logoUrl && { image: { id: logoUrl, type: "Image" } }),
      verificationMethod,
      assertionMethod: verificationMethod.map((method) => method.id),
    };

    const jsonString = JSON.stringify(issuerSchema, null, 2);
    const blob = new Blob([jsonString], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "openbadges-issuer.json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      {statusMessage && (
        <div
          className={`mt-6 p-4 rounded-xl text-sm font-medium border flex items-center justify-between ${
            statusMessage.type === "success"
              ? "bg-success/10 text-success border-success/30"
              : "bg-destructive/10 text-destructive border-destructive/30"
          }`}
        >
          <div className="flex items-center gap-2">
            {statusMessage.type === "success" ? (
              <Check aria-hidden="true" className="size-5 text-success" />
            ) : (
              <X aria-hidden="true" className="size-5 text-destructive" />
            )}
            <span>{statusMessage.text}</span>
          </div>
          <IconButton
            type="button"
            variant="standard"
            size="xs"
            onClick={() => setStatusMessage(null)}
            className="opacity-70 hover:opacity-100"
            aria-label="Đóng thông báo"
          >
            <X className="size-4" aria-hidden="true" />
          </IconButton>
        </div>
      )}

      <form onSubmit={handleUpdateProfile} className="mt-6 space-y-8">
        {/* 1. Branding Settings */}
        <div className="bg-card rounded-2xl p-6 border border-border shadow-xs space-y-6">
          <h2 className="text-lg font-bold text-foreground flex items-center">
            <span className="size-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center text-sm mr-2.5 font-bold">
              1
            </span>
            Thông tin Nhãn hiệu & Tổ chức
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Input
              label="Tên Tổ chức"
              type="text"
              autoComplete="organization"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
            <Input
              label="Slug URL"
              type="text"
              value={slug}
              disabled={slugReadOnly}
              onChange={(e) => setSlug(e.target.value)}
              className="font-mono"
              required
            />
          </div>

          <Textarea
            label="Mô tả Giới thiệu"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
          />

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <label
                htmlFor="partnerLogoInput"
                className="block text-sm font-medium text-foreground mb-1.5"
              >
                Logo Tổ chức
              </label>
              <ImageUploadField
                id="partnerLogoInput"
                compact
                folder="public/logos"
                itemLabel="logo"
                value={logoUrl}
                onChange={setLogoUrl}
              />
              {logoUrl && (
                <div className="mt-2 p-2.5 bg-muted rounded-xl border border-border flex items-center gap-3">
                  <Image
                    src={logoUrl}
                    alt="Logo Preview"
                    width={140}
                    height={48}
                    className="h-12 w-auto max-w-35 object-contain rounded-lg"
                    unoptimized
                  />
                  <span className="text-xs text-muted-foreground">Xem trước Logo</span>
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="partnerBannerInput"
                className="block text-sm font-medium text-foreground mb-1.5"
              >
                Banner Bìa
              </label>
              <ImageUploadField
                id="partnerBannerInput"
                compact
                folder="public/banners"
                itemLabel="banner"
                value={bannerUrl}
                onChange={setBannerUrl}
              />
              {bannerUrl && (
                <div className="mt-2 p-2 bg-muted rounded-xl border border-border overflow-hidden">
                  <Image
                    src={bannerUrl}
                    alt="Banner Preview"
                    width={480}
                    height={160}
                    className="w-full aspect-[3/1] max-h-36 object-cover rounded-lg"
                    unoptimized
                  />
                </div>
              )}
            </div>

            <div>
              <Input
                label="Website chính thức"
                type="url"
                inputMode="url"
                autoComplete="url"
                value={websiteUrl}
                onChange={(e) => setWebsiteUrl(e.target.value)}
                placeholder="https://hcmut.edu.vn"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Input
              label="Danh sách Tên miền Được phép Cấp chứng chỉ & Tự động gán Seat (Phân cách bởi dấu phẩy)"
              type="text"
              value={allowedDomainsStr}
              onChange={(e) => setAllowedDomainsStr(e.target.value)}
              placeholder="hcmut.edu.vn, vnuhcm.edu.vn"
            />
            <div className="flex flex-wrap gap-2">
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
            <p className="text-xs text-muted-foreground">
              Học viên đăng ký bằng email thuộc tên miền này (qua xác thực OTP hoặc Google) sẽ tự
              động được gán Suất học Doanh nghiệp nếu tổ chức đang hoạt động và còn hạn mức khả
              dụng.
            </p>
          </div>
        </div>

        {/* 2. Default Certificate Signer Management */}
        <div className="bg-card rounded-2xl p-6 border border-border shadow-xs space-y-6">
          <div>
            <h2 className="text-lg font-bold text-foreground flex items-center">
              <span className="size-8 rounded-lg bg-success/10 text-success flex items-center justify-center text-sm mr-2.5 font-bold">
                2
              </span>
              Đại diện Ký Chứng chỉ
            </h2>
            <p className="text-xs text-muted-foreground mt-1">
              Thông tin người đại diện và ảnh chữ ký sẽ hiển thị trên các chứng chỉ OpenBadges do tổ
              chức phát hành.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Input
              label="Họ tên Người ký Mặc định"
              type="text"
              value={signerName}
              onChange={(e) => setSignerName(e.target.value)}
              placeholder="GS.TS. Nguyễn Văn A"
            />
            <Input
              label="Chức danh Người ký Mặc định"
              type="text"
              value={signerTitle}
              onChange={(e) => setSignerTitle(e.target.value)}
              placeholder="Hiệu trưởng"
            />
            <div>
              <label
                htmlFor="defaultSignatureUpload"
                className="block text-sm font-medium text-foreground mb-1.5"
              >
                Ảnh chữ ký Mặc định
              </label>
              <SignatureUploadField
                id="defaultSignatureUpload"
                compact
                value={signatureImageUrl}
                onChange={setSignatureImageUrl}
              />
            </div>
          </div>
        </div>

        {/* 3. Digital Key Pair & OpenBadges Management */}
        <div className="bg-card rounded-2xl p-6 border border-border shadow-xs space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-foreground flex items-center">
                <span className="size-8 rounded-lg bg-warning/10 text-warning-text flex items-center justify-center text-sm mr-2.5 font-bold">
                  3
                </span>
                Quản lý Khóa Ký số & OpenBadges
              </h2>
              <p className="text-xs text-muted-foreground mt-1">
                Tạo cặp khóa ký RSA-2048 cho chứng chỉ số và tải file cấu hình Issuer cho website tổ
                chức ({historicalPublicKeys.length} khóa lịch sử được bảo lưu).
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                onClick={() => setShowRotateConfirm(true)}
                disabled={rotateKeyPairMutation.isPending}
                variant="tonal"
                size="sm"
              >
                <RefreshCw aria-hidden="true" className="size-4 mr-1.5" />
                Tạo Cặp Khóa Ký số Mới (Rotate Key Pair)
              </Button>
              <Button
                type="button"
                onClick={handleDownloadOpenBadgesJson}
                variant="outlined"
                size="sm"
              >
                <Download aria-hidden="true" className="size-4 text-primary mr-1.5" />
                Tải xuống File Xác thực OpenBadges (openbadges-issuer.json)
              </Button>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="publicKeyPem"
                className="block text-xs font-semibold uppercase text-muted-foreground"
              >
                Public Key PEM (Khóa Công khai Ký số Hiện tại)
              </label>
              {publicKeyPem && (
                <Button type="button" variant="text" size="sm" onClick={handleCopyPublicKey}>
                  {copiedKey ? (
                    <>
                      <Check aria-hidden="true" className="size-3.5 text-success mr-1" />
                      <span>Đã sao chép!</span>
                    </>
                  ) : (
                    <>
                      <Copy aria-hidden="true" className="size-3.5 mr-1" />
                      <span>Sao chép Public Key</span>
                    </>
                  )}
                </Button>
              )}
            </div>
            <Textarea
              id="publicKeyPem"
              value={publicKeyPem}
              readOnly
              rows={4}
              placeholder="Chưa có Public Key PEM. Bấm nút 'Rotate Key Pair' để tạo mới."
              className="font-mono text-xs"
            />
          </div>
        </div>

        {/* Submit Actions */}
        <div className="flex items-center justify-end space-x-4 pt-2">
          <Button
            type="submit"
            disabled={updateMutation.isPending}
            className="bg-primary hover:bg-primary-hover text-primary-foreground font-semibold px-6 py-3 text-sm shadow-md flex items-center gap-2"
          >
            <Check aria-hidden="true" className="size-4" />
            Lưu thay đổi Cấu hình Tổ chức
          </Button>
        </div>
      </form>

      <Dialog.Root
        open={showRotateConfirm}
        onOpenChange={(open: boolean) => {
          if (!open) setShowRotateConfirm(false);
        }}
      >
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Icon icon={<KeyRound className="size-6 text-primary" aria-hidden="true" />} />
            <Dialog.Title>Xác nhận tạo cặp khóa ký số mới</Dialog.Title>
            <Dialog.Description>
              Bạn có chắc chắn muốn tạo cặp khóa ký số mới? Khóa cũ sẽ được lưu vào lịch sử
              `historical_public_keys` để các chứng chỉ đã cấp vẫn xác thực hợp lệ 100%.
            </Dialog.Description>
          </Dialog.Header>
          <Dialog.Footer>
            <Button variant="text" onClick={() => setShowRotateConfirm(false)}>
              Hủy
            </Button>
            <Button
              variant="filled"
              className="bg-destructive text-destructive-foreground hover:bg-destructive-hover active:bg-destructive-active"
              onClick={executeRotateKeyPair}
              disabled={rotateKeyPairMutation.isPending}
            >
              Tạo khóa mới
            </Button>
          </Dialog.Footer>
        </Dialog.Content>
      </Dialog.Root>
    </div>
  );
}
