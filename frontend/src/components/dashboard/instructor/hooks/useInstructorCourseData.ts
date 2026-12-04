"use client";

import { useMemo, useState } from "react";
import type { Course, InstructorAnalytics, EnrolledStudent } from "@/gen/catalog/v1/catalog_pb";
import type { SpecificCompletedStudent } from "../components/InstructorCertificatesTab";
import type { CalculatedWeek, StudentWithPacing } from "../types";
import { classifyStudentPacing } from "../utils/pacing";

export interface UseInstructorCourseDataProps {
  activeCourse: Course | null;
  analytics: InstructorAnalytics | null | undefined;
  currentTimeMs: number;
}

export function useInstructorCourseData({
  activeCourse,
  analytics,
  currentTimeMs,
}: UseInstructorCourseDataProps) {
  const rawStudents = useMemo<EnrolledStudent[]>(() => {
    return analytics?.students || [];
  }, [analytics]);

  const completedStudents = useMemo<SpecificCompletedStudent[]>(() => {
    return rawStudents
      .filter((s) => s.progressPercent >= 100)
      .map((s) => ({
        userId: s.userId,
        userName: s.userName,
        userEmail: s.userEmail,
        enrolledAt: s.enrolledAt,
      }));
  }, [rawStudents]);

  const totalItemsInActiveCourse = useMemo(() => {
    if (!activeCourse?.weekModules) return 0;
    return activeCourse.weekModules.reduce((acc, wm) => {
      const items = wm.lessons
        ? wm.lessons.reduce((lAcc, l) => lAcc + (l.items?.length || 0), 0)
        : 0;
      return acc + items;
    }, 0);
  }, [activeCourse]);

  const [weeklyCohortFilter, setWeeklyCohortFilter] = useState<"ALL" | "PAID" | "AUDIT">("PAID");

  const paidStudentsCount = useMemo(() => {
    return rawStudents.filter((s) => s.enrollmentType !== "AUDIT").length;
  }, [rawStudents]);

  const auditStudentsCount = useMemo(() => {
    return rawStudents.filter((s) => s.enrollmentType === "AUDIT").length;
  }, [rawStudents]);

  const totalLearningHours = useMemo(() => {
    if (analytics?.totalLearningHours !== undefined && analytics.totalLearningHours > 0) {
      return analytics.totalLearningHours;
    }
    const totalSeconds = rawStudents.reduce((acc, s) => acc + (s.totalTimeSpentSeconds || 0), 0);
    return Math.round((totalSeconds / 3600) * 10) / 10;
  }, [analytics, rawStudents]);

  const paidLearningHours = useMemo(() => {
    if (analytics?.paidLearningHours !== undefined && analytics.paidLearningHours > 0) {
      return analytics.paidLearningHours;
    }
    const paidSeconds = rawStudents
      .filter((s) => s.enrollmentType !== "AUDIT")
      .reduce((acc, s) => acc + (s.totalTimeSpentSeconds || 0), 0);
    return Math.round((paidSeconds / 3600) * 10) / 10;
  }, [analytics, rawStudents]);

  const auditLearningHours = useMemo(() => {
    if (analytics?.auditLearningHours !== undefined && analytics.auditLearningHours > 0) {
      return analytics.auditLearningHours;
    }
    const auditSeconds = rawStudents
      .filter((s) => s.enrollmentType === "AUDIT")
      .reduce((acc, s) => acc + (s.totalTimeSpentSeconds || 0), 0);
    return Math.round((auditSeconds / 3600) * 10) / 10;
  }, [analytics, rawStudents]);

  const filteredStudentsForWeeks = useMemo(() => {
    if (weeklyCohortFilter === "PAID") {
      return rawStudents.filter((s) => s.enrollmentType !== "AUDIT");
    }
    if (weeklyCohortFilter === "AUDIT") {
      return rawStudents.filter((s) => s.enrollmentType === "AUDIT");
    }
    return rawStudents;
  }, [rawStudents, weeklyCohortFilter]);

  const calculatedWeeks = useMemo<CalculatedWeek[]>(() => {
    const weeks = activeCourse?.weekModules || [];
    if (weeks.length === 0) return [];
    const total = filteredStudentsForWeeks.length;

    return weeks.map((w, idx) => {
      const weekCount = weeks.length;
      const startPct = (idx / weekCount) * 100;
      const endPct = ((idx + 1) / weekCount) * 100;

      const reached = filteredStudentsForWeeks.filter(
        (s) => s.progressPercent >= startPct - 0.01,
      ).length;
      const completed = filteredStudentsForWeeks.filter(
        (s) => s.progressPercent >= endPct - 0.01,
      ).length;

      const passRate = total > 0 ? Math.round((completed / total) * 100) : 0;
      const dropRate = reached > 0 ? Math.round(((reached - completed) / reached) * 100) : 0;

      return {
        id: w.id || `w-${w.weekNumber}`,
        weekNumber: w.weekNumber,
        title: w.title,
        summary: w.summary || "",
        reachedCount: reached,
        completedCount: completed,
        passRate,
        dropRate,
      };
    });
  }, [activeCourse, filteredStudentsForWeeks]);

  const bottleneckWeek = useMemo(() => {
    if (calculatedWeeks.length === 0 || filteredStudentsForWeeks.length === 0) return null;
    const withDrop = [...calculatedWeeks].filter((w) => w.dropRate > 0);
    if (withDrop.length === 0) return null;
    withDrop.sort(
      (a, b) =>
        b.dropRate - a.dropRate ||
        b.reachedCount - b.completedCount - (a.reachedCount - a.completedCount),
    );
    return withDrop[0];
  }, [calculatedWeeks, filteredStudentsForWeeks.length]);

  const rawStudentsWithPacing = useMemo<StudentWithPacing[]>(() => {
    const totalWeeks = calculatedWeeks.length || 2;
    const nowMs = currentTimeMs > 0 ? currentTimeMs : 0;

    return rawStudents.map((st) => {
      const result = classifyStudentPacing({
        progressPercent: st.progressPercent,
        enrollmentType: st.enrollmentType,
        enrolledAt: st.enrolledAt,
        lastAccessedAt: st.lastAccessedAt,
        isInCooldown: st.isInCooldown,
        isPeerReviewOverdue: st.isPeerReviewOverdue,
        totalWeeks,
        bottleneckWeekNumber: bottleneckWeek?.weekNumber ?? null,
        nowMs,
      });

      const currentWeekNumber = Math.max(
        1,
        Math.min(totalWeeks, Math.ceil((st.progressPercent / 100) * totalWeeks)),
      );

      return {
        ...st,
        pace: result.pace,
        paceLabel: result.paceLabel,
        paceDesc: result.paceDesc,
        currentWeekNumber,
      };
    });
  }, [rawStudents, calculatedWeeks.length, currentTimeMs, bottleneckWeek]);

  const coursePacingCounts = useMemo(() => {
    return {
      all: rawStudentsWithPacing.length,
      ahead: rawStudentsWithPacing.filter((s) => s.pace === "AHEAD").length,
      onTrack: rawStudentsWithPacing.filter((s) => s.pace === "ON_TRACK").length,
      behind: rawStudentsWithPacing.filter((s) => s.pace === "BEHIND").length,
    };
  }, [rawStudentsWithPacing]);

  return {
    rawStudents,
    completedStudents,
    totalItemsInActiveCourse,
    calculatedWeeks,
    bottleneckWeek,
    weeklyCohortFilter,
    setWeeklyCohortFilter,
    paidStudentsCount,
    auditStudentsCount,
    totalLearningHours,
    paidLearningHours,
    auditLearningHours,
    rawStudentsWithPacing,
    coursePacingCounts,
  };
}
