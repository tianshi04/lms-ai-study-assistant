import { Page, Locator, expect } from '@playwright/test';

export class InstructorAnalyticsPage {
  readonly page: Page;
  readonly totalStudentsCard: Locator;
  readonly completionRateCard: Locator;
  readonly studentTable: Locator;

  constructor(page: Page) {
    this.page = page;
    this.totalStudentsCard = page.locator('text=/Danh sách Học viên|học viên/i').first();
    this.completionRateCard = page.locator('text=/hoàn thành|tiến độ/i').first();
    this.studentTable = page.locator('table');
  }

  async goto(courseId: string) {
    await this.page.goto(`/studio/courses/${courseId}/learners`, { waitUntil: 'domcontentloaded' });
  }

  async verifyPageLoaded() {
    await expect(this.page).toHaveURL(/\/studio\/courses\/.+\/learners/);
    await expect(this.page.locator('body')).toBeVisible();
    await expect(this.totalStudentsCard).toBeVisible({ timeout: 15000 });
  }
}
