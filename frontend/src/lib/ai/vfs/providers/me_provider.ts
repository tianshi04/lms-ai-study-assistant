"use client";

import { getRpcClient } from "@/lib/connect_client";
import { LearningService } from "@/gen/learning/v1/learning_pb";
import { CertificateService } from "@/gen/certificate/v1/certificate_pb";
import type { VfsEntry, VfsMountProvider, VfsSearchFile } from "../types";

const ME_CACHE_TTL_MS = 30_000;

interface CachedMeData {
  learningLines: string[];
  certificateLines: string[];
  expiresAt: number;
}

/**
 * Mounts `/me` for the authenticated user's enrolled courses and certificates
 * (lazy-fetched via ConnectRPC using the user's real JWT cookie).
 */
export function createMeMountProvider(): VfsMountProvider {
  let cache: CachedMeData | null = null;

  async function ensureLoaded(): Promise<CachedMeData> {
    const now = Date.now();
    if (cache && cache.expiresAt > now) {
      return cache;
    }

    const learningClient = getRpcClient(LearningService);
    const certClient = getRpcClient(CertificateService);

    const [enrollRes, certRes] = await Promise.all([
      learningClient.listMyEnrolledCourses({}).catch(() => null),
      certClient.listMyCertificates({}).catch(() => null),
    ]);

    const enrolled = (enrollRes?.courses ?? []).map((item) => {
      const pct = Math.round(item.progressPercent ?? 0);
      const isCompleted = item.status === "COMPLETED" || Boolean(item.completedAt) || pct >= 100;
      const cid = item.courseId || "";
      return {
        courseId: cid,
        title: item.courseTitle || "Khóa học",
        partnerName: item.partnerName || "",
        progressPercent: pct,
        status: isCompleted ? "completed" : "in_progress",
        learnUrl: cid ? `/learn/${encodeURIComponent(cid)}` : "/my-learning",
      };
    });

    const certs = (certRes?.certificates ?? []).map((c) => ({
      certificateId: c.certificateId,
      courseTitle: c.courseTitle,
      issueDate: c.issueDate,
      verifyUrl: `/verify/${encodeURIComponent(c.certificateId)}`,
    }));

    const learningPayload = {
      summary: {
        totalEnrolled: enrolled.length,
        inProgressCount: enrolled.filter((c) => c.status === "in_progress").length,
        completedCount: enrolled.filter((c) => c.status === "completed").length,
        certificatesCount: certs.length,
      },
      courses: enrolled,
    };

    const result: CachedMeData = {
      learningLines: JSON.stringify(learningPayload, null, 2).split(/\r?\n/),
      certificateLines: JSON.stringify({ total: certs.length, certificates: certs }, null, 2).split(
        /\r?\n/,
      ),
      expiresAt: now + ME_CACHE_TTL_MS,
    };
    if (enrollRes !== null && certRes !== null) {
      cache = result;
    }
    return result;
  }

  return {
    mountPoint: "/me",
    tier: "remote",
    description:
      "Authenticated user's enrolled courses (`/me/learning.json`) & certificates (`/me/certificates.json`)",
    listEntries(relativePath: string): VfsEntry[] | null {
      if (relativePath) return null;
      return [
        {
          path: "learning.json",
          kind: "file",
          description: "Enrolled courses, completion progress, and /learn/[courseId] links",
        },
        {
          path: "certificates.json",
          kind: "file",
          description: "Earned certificates and /verify/[certId] links",
        },
      ];
    },
    async readLines(relativePath: string): Promise<string[] | null> {
      if (relativePath !== "learning.json" && relativePath !== "certificates.json") {
        return null;
      }
      const data = await ensureLoaded();
      return relativePath === "learning.json" ? data.learningLines : data.certificateLines;
    },
    async getSearchableFiles(relativeScope: string): Promise<VfsSearchFile[]> {
      const data = await ensureLoaded();
      const files: VfsSearchFile[] = [];
      if (!relativeScope || relativeScope === "learning.json") {
        files.push({ path: "/me/learning.json", lines: data.learningLines });
      }
      if (!relativeScope || relativeScope === "certificates.json") {
        files.push({ path: "/me/certificates.json", lines: data.certificateLines });
      }
      return files;
    },
  };
}
