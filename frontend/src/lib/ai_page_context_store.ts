"use client";

import { useSyncExternalStore } from "react";

export type CourseDetailPageContext = {
  pageType: "course_detail";
  courseId: string;
  slug: string;
  title: string;
  partnerName: string;
  instructorNames: string[];
  subject: string;
  level: string;
  price: number;
  financialAidEnabled: boolean;
  averageRating: number;
  reviewCount: number;
  moduleCount: number;
  specializationTitle: string | null;
  isEnrolled: boolean;
  progressPercent: number;
  hasPaidAccess: boolean;
  hasCertificate: boolean;
};

export type ActivePageContext = CourseDetailPageContext | null;

let currentPageContext: ActivePageContext = null;
const listeners = new Set<() => void>();

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

export function setActivePageContext(next: ActivePageContext): void {
  currentPageContext = next;
  emitChange();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): ActivePageContext {
  return currentPageContext;
}

function getServerSnapshot(): ActivePageContext {
  return null;
}

export function useActivePageContext(): ActivePageContext {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
