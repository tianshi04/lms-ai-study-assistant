import { test, expect } from '@playwright/test';
import { TAGradingPage } from '../pages';

// ─── Shared: Redirect /dashboard → / ──────────────────────────────────────────
// Runs in every project (works regardless of role since redirect happens server-side)
test.describe('Dashboard Redirect', () => {
  test('should redirect /dashboard to root /', async ({ page }) => {
    await page.goto('/dashboard');
    // toHaveURL matches full URL — check pathname is root or role-specific dashboard
    const url = new URL(page.url());
    expect(url.pathname).toMatch(/\/(instructor\/dashboard|admin\/dashboard|learner\/dashboard)?$/);
  });
});

// ─── Learner Dashboard (chromium-learner project) ─────────────────────────────
test.describe('Learner Dashboard @ /', () => {
  test.beforeEach(async ({}, testInfo) => {
    if (!testInfo.project.name.includes('learner')) {
      test.skip();
    }
  });

  test('learner: / should render the learning dashboard', async ({ page }) => {
    await page.goto('/');
    // Learner dashboard must NOT show other role-specific KPI headers
    await expect(page.locator('text=Thầy/Cô')).not.toBeVisible({ timeout: 10000 });
    await expect(page.locator('text=BẢNG ĐIỀU KHIỂN TRỢ GIẢNG (TA)')).not.toBeVisible();
    // Page loads successfully (no error boundary)
    await expect(page).not.toHaveTitle(/Error|500/);
  });
});

// ─── Instructor Dashboard (chromium-instructor project) ───────────────────────
test.describe('Instructor Dashboard', () => {
  test.beforeEach(async ({}, testInfo) => {
    if (!testInfo.project.name.includes('instructor')) {
      test.skip();
    }
  });

  test('instructor: / should render the instructor dashboard', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText(/Thầy\/Cô/i).first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/Tổng học viên/i).first()).toBeVisible();
    await expect(page.getByText(/Tiến độ & Thời lượng học/i).first()).toBeVisible();
  });

  test('instructor: /instructor/dashboard should render the instructor dashboard', async ({ page }) => {
    await page.goto('/instructor/dashboard', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText(/Thầy\/Cô/i).first()).toBeVisible({ timeout: 15000 });
  });

  test('instructor: should open pacing modal and render pacing metrics without NaN', async ({ page }) => {
    await page.goto('/instructor/dashboard', { waitUntil: 'domcontentloaded' });
    const pacingCard = page.locator('text=Kiểm Soát Nhịp Độ').or(page.locator('text=Nhịp Độ Học Tập')).first();
    if (await pacingCard.isVisible()) {
      await pacingCard.click();
      await expect(page.locator('text=Vượt tiến độ').first()).toBeVisible({ timeout: 10000 });
      await expect(page.locator('text=NaN%')).toHaveCount(0);
    }
  });

  test('instructor: quick action - create course link should be visible', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: /Tạo khóa học mới/i }).first()).toBeVisible({ timeout: 15000 });
  });

  test('instructor: should switch to 24h heatmap tab and open student detail modal', async ({ page }) => {
    await page.goto('/instructor/dashboard', { waitUntil: 'domcontentloaded' });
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

  test('ta: /ta/grading should render the grading queue page', async ({ page }) => {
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

// ─── Admin Dashboard (chromium-admin project) ─────────────────────────────────
test.describe('Admin Dashboard @ /', () => {
  test.beforeEach(async ({}, testInfo) => {
    if (!testInfo.project.name.includes('admin')) {
      test.skip();
    }
  });

  test('admin: / should render the standalone overview dashboard and CTA to workspace', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText(/Bảng Điều Khiển Quản Trị Hệ Thống/i).first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByText(/Tổng quan toàn sàn/i).first()).toBeVisible();
    await expect(page.locator('a[href="/admin/enterprise"]').first()).toBeVisible();
  });

  test('admin: workspace portal should expose all operational navigation tabs', async ({ page }) => {
    await page.goto('/admin/enterprise', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('a[href="/admin/applications"]').first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('a[href="/admin/courses/review"]').first()).toBeVisible();
    await expect(page.locator('a[href="/admin/categories"]').first()).toBeVisible();
    await expect(page.locator('a[href="/admin/partners"]').first()).toBeVisible();
    await expect(page.locator('a[href="/admin/financial-aid"]').first()).toBeVisible();
    await expect(page.locator('a[href="/admin/moderation"]').first()).toBeVisible();
    await expect(page.locator('a[href="/admin/courses"]').first()).toBeVisible();
  });
});
