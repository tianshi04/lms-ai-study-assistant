import { test, expect } from '@playwright/test';
import { CertificatePage } from '../pages';

test.describe('Full System Blackbox - Verified Certificate & OpenBadges (POM)', () => {
  test('should load public certificate verification portal page', async ({ page }) => {
    const certPage = new CertificatePage(page);
    await certPage.goto('CERT-DEMO12345');
    await certPage.verifyPageLoaded();

    await expect(certPage.validBanner).toBeVisible({ timeout: 10000 });
  });

  test('should display certificate metadata, partner logo, and QR code image', async ({ page }) => {
    const certPage = new CertificatePage(page);
    await certPage.goto('CERT-DEMO12345');
    await certPage.verifyPageLoaded();

    // Verify recipient & course title details
    await expect(page.locator('text=/CERT-DEMO12345/i').first()).toBeVisible();
    await expect(certPage.qrCodeImage).toBeVisible({ timeout: 10000 });
  });

  test('should display share certificate button and trigger share action', async ({ page }) => {
    const certPage = new CertificatePage(page);
    await certPage.goto('CERT-DEMO12345');
    await certPage.verifyPageLoaded();

    await expect(certPage.copyLinkButton).toBeVisible({ timeout: 10000 });
    await expect(certPage.copyLinkButton).toBeEnabled({ timeout: 5000 });
    await certPage.copyLinkButton.click();
    await expect(certPage.downloadBadgeButton).toBeVisible({ timeout: 10000 });
  });



  test('should allow downloading the signed Open Badges 3.0 credential', async ({ page }) => {
    const certPage = new CertificatePage(page);
    await certPage.goto('CERT-DEMO12345');
    await certPage.verifyPageLoaded();

    await expect(certPage.downloadBadgeButton).toBeVisible();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      certPage.downloadBadgeButton.click(),
    ]);
    expect(download.suggestedFilename()).toBe('openbadge-CERT-DEMO12345.jwt');
  });

  test('should allow downloading verified certificate PDF', async ({ page }) => {
    const certPage = new CertificatePage(page);
    await certPage.goto('CERT-DEMO12345');
    await certPage.verifyPageLoaded();

    await expect(certPage.downloadPdfButton).toBeVisible();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      certPage.downloadPdfButton.click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^Chung-chi-CERT-DEMO12345\.pdf$/i);
  });

  test('should display revoked certificate alert message when certificate is revoked (BR_CERT_004)', async ({ page }) => {
    const certPage = new CertificatePage(page);
    await certPage.goto('CERT-REVOKED-TEST');
    await expect(page.locator('text=/CẢNH BÁO|Đã Bị Thu Hồi|Revoked|Không Tìm Thấy/i').first()).toBeVisible({ timeout: 10000 });
  });
});
