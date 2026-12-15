"use client";

import React from "react";
import { Award } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { Table } from "@/components/ui/Table";
import type { OverviewCertificate } from "../types";

export interface SpecificCompletedStudent {
  userId: string;
  userName: string;
  userEmail: string;
  enrolledAt?: string;
}

export type InstructorCertificatesTabProps =
  | {
      mode: "all";
      certificates: OverviewCertificate[];
      totalCount?: number;
    }
  | {
      mode: "specific";
      completedStudents: SpecificCompletedStudent[];
    };

export function InstructorCertificatesTab(props: InstructorCertificatesTabProps) {
  if (props.mode === "all") {
    const { certificates } = props;
    if (certificates.length === 0) {
      return (
        <div className="py-10">
          <EmptyState
            size="sm"
            icon={<Award className="size-5 text-muted-foreground" aria-hidden="true" />}
            title="Chưa có chứng chỉ nào được cấp"
            description="Học viên hoàn thành 100% khóa học sẽ được ghi nhận tại đây."
          />
        </div>
      );
    }

    return (
      <div className="rounded-xl border border-border/70 overflow-hidden min-h-85 max-h-102.5 overflow-y-auto overscroll-contain">
        <Table>
          <Table.Header className="sticky top-0 z-10 bg-surface-container-low/95 backdrop-blur-xs">
            <Table.Row className="text-xs border-b border-border/70">
              <Table.Head className="py-2.5">Học viên</Table.Head>
              <Table.Head className="py-2.5">Khóa học</Table.Head>
              <Table.Head className="py-2.5">Ngày ghi danh</Table.Head>
              <Table.Head className="text-right py-2.5">Trạng thái</Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {certificates.map((st, idx) => (
              <Table.Row key={`${st.certId}-${idx}`} className="text-xs hover:bg-muted/30">
                <Table.Cell className="py-3">
                  <div className="font-semibold text-foreground">{st.userName}</div>
                  <div className="text-xs text-muted-foreground">{st.userEmail}</div>
                </Table.Cell>
                <Table.Cell className="text-muted-foreground py-3">{st.courseTitle}</Table.Cell>
                <Table.Cell className="tabular-nums text-muted-foreground py-3">
                  {st.issueDate}
                </Table.Cell>
                <Table.Cell className="text-right py-3">
                  <Badge variant="success" size="sm">
                    Hoàn thành 100%
                  </Badge>
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      </div>
    );
  }

  // mode === "specific"
  const { completedStudents } = props;
  if (completedStudents.length === 0) {
    return (
      <div className="py-10">
        <EmptyState
          size="sm"
          icon={<Award className="size-5 text-muted-foreground" aria-hidden="true" />}
          title="Chưa có học viên hoàn thành khóa học"
          description="Danh sách học viên hoàn tất 100% và đủ điều kiện cấp chứng chỉ sẽ hiển thị tại đây."
        />
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border/70 overflow-hidden min-h-85 max-h-102.5 overflow-y-auto overscroll-contain">
      <Table>
        <Table.Header className="sticky top-0 z-10 bg-surface-container-low/95 backdrop-blur-xs">
          <Table.Row className="text-xs border-b border-border/70">
            <Table.Head className="py-2.5">Học viên</Table.Head>
            <Table.Head className="py-2.5">Ngày ghi danh</Table.Head>
            <Table.Head className="text-right py-2.5">Trạng thái</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {completedStudents.map((st, idx) => (
            <Table.Row key={`${st.userId}-${idx}`} className="text-xs hover:bg-muted/30">
              <Table.Cell className="py-3">
                <div className="font-semibold text-foreground">{st.userName}</div>
                <div className="text-xs text-muted-foreground">{st.userEmail}</div>
              </Table.Cell>
              <Table.Cell className="tabular-nums text-muted-foreground py-3">
                {st.enrolledAt ? new Date(st.enrolledAt).toLocaleDateString("vi-VN") : "—"}
              </Table.Cell>
              <Table.Cell className="text-right py-3">
                <Badge variant="success" size="sm">
                  Hoàn thành 100%
                </Badge>
              </Table.Cell>
            </Table.Row>
          ))}
        </Table.Body>
      </Table>
    </div>
  );
}
