import { Page, Locator, expect } from '@playwright/test';

export class TAGradingPage {
  readonly page: Page;
  readonly heading: Locator;
  readonly allSubmissionsTab: Locator;
  readonly pendingTab: Locator;
  readonly appealedTab: Locator;
  readonly gradedTab: Locator;
  readonly firstGradeButton: Locator;
  readonly gradeModalTitle: Locator;
  readonly scoreInput: Locator;
  readonly submitGradeButton: Locator;

  constructor(page: Page) {
    this.page = page;
    this.heading = page.locator('h1:has-text("Trung tâm Chấm bài & Phúc khảo")').first();
    this.allSubmissionsTab = page.locator('button:has-text("Tất cả")').first();
    this.pendingTab = page.locator('button:has-text("Chờ chấm")').first();
    this.appealedTab = page.locator('button:has-text("Khiếu nại")').first();
    this.gradedTab = page.locator('button:has-text("Đã hoàn tất")').first();
    this.firstGradeButton = page.locator('button:has-text("Tiếp nhận & Chấm"), button:has-text("Chấm sớm"), button:has-text("Chấm quá hạn"), button:has-text("Xử lý khiếu nại"), button:has-text("Xử lý lệch điểm"), button:has-text("Chấm lại"), button:has-text("Tiếp tục chấm")').filter({ visible: true }).first();
    this.gradeModalTitle = page.getByRole('heading', { name: /Đề bài|Nội dung bài làm của học viên/i }).first();
    this.scoreInput = page.locator('[role="dialog"] textarea, [role="dialog"] [role="slider"]').first();
    this.submitGradeButton = page.locator('[role="dialog"] button:has-text("Chấm điểm")').last();
  }

  async goto() {
    await this.page.goto('/studio/grading', { waitUntil: 'domcontentloaded' });
  }

  async verifyPageLoaded() {
    await expect(this.heading).toBeVisible({ timeout: 15000 });
    await expect(this.allSubmissionsTab).toBeVisible();
  }

  async openFirstSubmissionGradeModal() {
    await expect(this.firstGradeButton).toBeVisible({ timeout: 10000 });
    await expect(this.firstGradeButton).toBeEnabled({ timeout: 5000 });

    await expect(async () => {
      if (!(await this.gradeModalTitle.isVisible())) {
        await this.firstGradeButton.click();
      }
      await expect(this.gradeModalTitle).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15000 });
  }

  async submitGrade(score: number) {
    await this.scoreInput.fill(String(score));
    await this.submitGradeButton.click();
  }
}
