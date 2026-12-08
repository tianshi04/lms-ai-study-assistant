import { test, expect } from '@playwright/test';
import { TAGradingPage } from '../pages';

// ─── Shared: Public Landing @ / ───────────────────────────────────────────────
test.describe('Public Landing @ / (Guest)', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('guest: should render public landing at / without redirect', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/$/);
    await expect(page).not.toHaveTitle(/Error|500/);
  });
});

test.describe('Root Redirect @ / (Authenticated)', () => {
  test('authenticated user: / should redirect to role workspace home', async ({ page }, testInfo) => {
    await page.goto('/');
    if (testInfo.project.name.includes('admin')) {
      await expect(page).toHaveURL(/\/admin/);
    } else if (testInfo.project.name.includes('instructor')) {
      await expect(page).toHaveURL(/\/studio/);
    } else {
      await expect(page).toHaveURL(/\/my-learning/);
    }
    await expect(page).not.toHaveTitle(/Error|500/);
  });
});

// ─── Learner Dashboard (chromium-learner project) ─────────────────────────────
test.describe('Learner Hub @ /my-learning', () => {
  test.beforeEach(async ({}, testInfo) => {
    if (!testInfo.project.name.includes('learner')) {
      test.skip();
    }
  });

  test('learner: /my-learning should render the learning hub', async ({ page }) => {
    await page.goto('/my-learning');
    // Learner hub must NOT show other role-specific KPI headers
    await expect(page.locator('text=Thầy/Cô')).not.toBeVisible({ timeout: 10000 });
    await expect(page).not.toHaveTitle(/Error|500/);
  });
});

// ─── Instructor Studio Dashboard (chromium-instructor project) ────────────────
test.describe('Instructor Dashboard', () => {
  test.beforeEach(async ({}, testInfo) => {
    if (!testInfo.project.name.includes('instructor')) {
      test.skip();
    }
  });

  test('instructor: /studio should render the instructor dashboard', async ({ page }) => {
    await page.goto('/studio');
    await expect(page.getByText(/Thầy\/Cô/i).first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/Tổng học viên/i).first()).toBeVisible();
    await expect(page.getByText(/Tiến độ & Thời lượng học/i).first()).toBeVisible();
  });

  test('instructor: should open pacing modal and render pacing metrics without NaN', async ({ page }) => {
    await page.goto('/studio', { waitUntil: 'domcontentloaded' });
    const pacingCard = page.locator('text=Kiểm Soát Nhịp Độ').or(page.locator('text=Nhịp Độ Học Tập')).first();
    if (await pacingCard.isVisible()) {
      await pacingCard.click();
      await expect(page.locator('text=Vượt tiến độ').first()).toBeVisible({ timeout: 10000 });
      await expect(page.locator('text=NaN%')).toHaveCount(0);
    }
  });

  test('instructor: quick action - create course link should be visible', async ({ page }) => {
    await page.goto('/studio');
    await expect(page.getByRole('link', { name: /Tạo khóa học mới/i }).first()).toBeVisible({ timeout: 15000 });
  });

  test('instructor: should switch to 24h heatmap tab and open student detail modal', async ({ page }) => {
    await page.goto('/studio', { waitUntil: 'domcontentloaded' });
    const heatmapTab = page.getByRole('tab', { name: /Khung giờ học/i }).first();
    await expect(heatmapTab).toBeVisible({ timeout: 15000 });
    await heatmapTab.click();
    await expect(page.getByText(/Sơ đồ Mật độ Khung giờ Học tập/i).first()).toBeVisible({ timeout: 10000 });

    const specificModeBtn = page.getByRole('button', { name: /Chi tiết từng lớp/i }).first();
    if (await specificModeBtn.isVisible()) {
      await specificModeBtn.click();
      const studentRow = page.locator('tbody tr').first();
      if (await studentRow.isVisible({ timeout: 8000 }).catch(() => false)) {
        await studentRow.click();
        await expect(page.getByText(/Tiến độ khóa học/i).first()).toBeVisible({ timeout: 10000 });
      }
    }
  });
});

// ─── TA Grading Queue (chromium-instructor project has TA auth too in this setup)
// TAGradingPage tests are run under chromium-instructor since there is no chromium-ta project
test.describe('TA Grading Queue', () => {
  test.beforeEach(async ({}, testInfo) => {
    if (!testInfo.project.name.includes('instructor')) {
      test.skip();
    }
  });

  test('ta: /studio/grading should render the grading queue page', async ({ page }) => {
    const taGradingPage = new TAGradingPage(page);
    await taGradingPage.goto();
    await taGradingPage.verifyPageLoaded();
  });

  test('ta: grading queue should show filter tabs', async ({ page }) => {
    const taGradingPage = new TAGradingPage(page);
    await taGradingPage.goto();
    await taGradingPage.verifyPageLoaded();

    await expect(taGradingPage.pendingTab).toBeVisible();
    await expect(taGradingPage.appealedTab).toBeVisible();
    await expect(taGradingPage.gradedTab).toBeVisible();
  });

  test('ta: clicking grade button should open evaluation modal', async ({ page }) => {
    const taGradingPage = new TAGradingPage(page);
    await taGradingPage.goto();
    await taGradingPage.verifyPageLoaded();

    await taGradingPage.openFirstSubmissionGradeModal();
    await expect(taGradingPage.scoreInput).toBeVisible();
  });
});

// ─── Admin Console (chromium-admin project) ───────────────────────────────────
test.describe('Admin Dashboard @ /admin', () => {
  test.beforeEach(async ({}, testInfo) => {
    if (!testInfo.project.name.includes('admin')) {
      test.skip();
    }
  });

  test('admin: /admin should render the admin dashboard with quick-ops navigation', async ({ page }) => {
    await page.goto('/admin');
    // Admin dashboard embeds quick-ops nav links
    await expect(page.locator('text=Duyệt Đơn Giảng Viên').first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('text=Duyệt Khóa Học').first()).toBeVisible();
    await expect(page.locator('text=Quản Lý Danh Mục').first()).toBeVisible();
    await expect(page.locator('text=Quản Trị Đối Tác').first()).toBeVisible();
  });

  test('admin: quick-ops links should navigate to correct routes', async ({ page }) => {
    await page.goto('/admin');
    await expect(page.locator('a[href="/admin/reviews/instructors"]').first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('a[href="/admin/reviews/courses"]').first()).toBeVisible();
    await expect(page.locator('a[href="/admin/courses"]').first()).toBeVisible();
    await expect(page.locator('a[href="/admin/taxonomy"]').first()).toBeVisible();
  });
});
