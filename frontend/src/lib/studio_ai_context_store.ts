"use client";

import { useSyncExternalStore } from "react";

export type StudioCurriculumWeekSummary = {
  weekNumber: number;
  title: string;
  lessons: {
    title: string;
    items: {
      title: string;
      type: string;
    }[];
  }[];
};

export type StudioCurriculumContext = {
  pageType: "studio_curriculum";
  courseId: string;
  courseTitle: string;
  courseStatus: string;
  weekCount: number;
  lessonCount: number;
  itemCount: number;
  weeks: StudioCurriculumWeekSummary[];
};

export type StudioGradebookContext = {
  pageType: "studio_gradebook";
  courseId: string;
  courseTitle: string;
  totalEnrolled: number;
  completedCount: number;
  completionRate: number;
  classAverageGrade: number;
  columnTitles: string[];
  activeStatusFilter: string;
  activeSearchQuery: string;
  inProgressStudents: {
    userId: string;
    fullName: string;
    finalWeightedGrade: number;
  }[];
};

export type StudioQuestionBankContext = {
  pageType: "studio_question_bank";
  courseId: string;
  bankCount: number;
  selectedBankTitle: string | null;
  selectedBankQuestionCount: number;
  banks: {
    id: string;
    title: string;
    category: string;
    questionCount: number;
  }[];
};

export type StudioGradingActiveSubmission = {
  submissionId: string;
  assignmentTitle: string;
  assignmentPrompt: string;
  studentSubmissionExcerpt: string;
  mode: "view" | "grade";
  rubricCriteria: {
    criteriaId: string;
    title: string;
    description: string;
    maxScore: number;
  }[];
};

export type StudioGradingContext = {
  pageType: "studio_grading";
  courseId: string;
  courseTitle: string;
  totalItems: number;
  overdueCount: number;
  outlierCount: number;
  activeSubmission?: StudioGradingActiveSubmission | null;
};

export type StudioActiveContext =
  | StudioCurriculumContext
  | StudioGradebookContext
  | StudioQuestionBankContext
  | StudioGradingContext
  | null;

let currentStudioContext: StudioActiveContext = null;
const listeners = new Set<() => void>();

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

export function setStudioActiveContext(next: StudioActiveContext): void {
  if (
    next &&
    next.pageType === "studio_grading" &&
    next.activeSubmission === undefined &&
    currentStudioContext?.pageType === "studio_grading" &&
    currentStudioContext.activeSubmission
  ) {
    currentStudioContext = {
      ...next,
      activeSubmission: currentStudioContext.activeSubmission,
    };
  } else {
    currentStudioContext = next;
  }
  emitChange();
}

export function patchStudioGradingActiveSubmission(
  activeSubmission: StudioGradingActiveSubmission | null,
): void {
  if (!currentStudioContext || currentStudioContext.pageType !== "studio_grading") {
    return;
  }
  currentStudioContext = {
    ...currentStudioContext,
    activeSubmission,
  };
  emitChange();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): StudioActiveContext {
  return currentStudioContext;
}

function getServerSnapshot(): StudioActiveContext {
  return null;
}

export function useStudioActiveContext(): StudioActiveContext {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
