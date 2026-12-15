import logging
from datetime import UTC, datetime, timedelta

from uuid6 import uuid7

from src.modules.assessment.domain import (
    ELIGIBLE_REVIEW_DUTY_STATUSES,
    ESSAY_GRADING_MODE_PEER_REVIEW,
    MAX_APPEAL_WINDOW_DAYS,
    PEER_SUBMISSION_STATUS_PUBLISHED,
    REVIEW_DUTY_PENDING,
    GradeAppeal,
)
from src.shared.auth import CurrentUser
from src.shared.infrastructure.database import async_session_scope

from .base_usecase import BaseAssessmentUseCase

logger = logging.getLogger(__name__)


class GradeAppealUseCase(BaseAssessmentUseCase):
    """Application Use Case for Grade Appeals handling (BR_PEER_007)."""

    async def submit_grade_appeal(
        self,
        user_id: str,
        submission_id: str,
        appeal_reason: str,
        current_user: CurrentUser | None = None,
    ) -> tuple[bool, str]:
        if not appeal_reason or not appeal_reason.strip():
            raise ValueError("Lý do khiếu nại không được để trống.")

        async with async_session_scope() as session:
            repo = await self._get_repo(session)
            sub = await repo.get_peer_submission(submission_id)
            if not sub:
                raise ValueError(f"Bài nộp {submission_id} không tồn tại.")
            if sub.user_id != user_id:
                logger.warning(
                    "User %s attempted to submit grade appeal for submission %s belonging to another user",
                    user_id,
                    submission_id,
                )
                raise PermissionError(
                    "Bạn chỉ có quyền gửi khiếu nại điểm đối với bài nộp của chính mình."
                )

            await self._verify_learner_item_access(
                session,
                repo,
                user_id,
                sub.item_id,
                require_paid=True,
                require_enrolled=True,
                current_user=current_user,
            )

            # BR_PEER_007: Appeal is only allowed after official grade publication
            if (
                sub.status != PEER_SUBMISSION_STATUS_PUBLISHED
                or sub.final_score is None
            ):
                raise ValueError(
                    "Chỉ có thể gửi khiếu nại sau khi bài nộp đã được công bố điểm chính thức."
                )

            # BR_PEER_010: Dual-Release enforcement — learner must complete peer review duty before appealing
            item_info = await repo.get_learning_item_details(sub.item_id)
            essay_mode = (
                str(
                    item_info.get("essay_grading_mode")
                    or ESSAY_GRADING_MODE_PEER_REVIEW
                )
                if item_info
                else ESSAY_GRADING_MODE_PEER_REVIEW
            )
            if (
                essay_mode == ESSAY_GRADING_MODE_PEER_REVIEW
                and (sub.review_duty_status or REVIEW_DUTY_PENDING)
                not in ELIGIBLE_REVIEW_DUTY_STATUSES
            ):
                raise PermissionError(
                    "Vui lòng hoàn thành chấm bài bạn học trước khi gửi yêu cầu phúc khảo."
                )

            # BR_PEER_007: Check if already appealed for the current attempt (max 1 appeal per attempt)
            existing_appeal = await repo.get_grade_appeal(
                submission_id, attempt_number=sub.attempt_number
            )
            if existing_appeal:
                raise ValueError(
                    "Lần nộp này đã có đơn khiếu nại trước đó (Mỗi lần nộp chỉ được khiếu nại tối đa 1 lần)."
                )

            # BR_PEER_007: Check appeal window (7 days strictly from published_at)
            if sub.published_at:
                ref_dt = None
                try:
                    ref_dt = datetime.fromisoformat(sub.published_at)
                except (ValueError, TypeError):
                    pass
                if ref_dt is not None:
                    if ref_dt.tzinfo is None:
                        ref_dt = ref_dt.replace(tzinfo=UTC)
                    now = datetime.now(UTC)
                    if now > ref_dt + timedelta(days=MAX_APPEAL_WINDOW_DAYS):
                        raise ValueError(
                            f"Đã quá thời hạn khiếu nại {MAX_APPEAL_WINDOW_DAYS} ngày kể từ khi công bố điểm."
                        )

            appeal_id = f"appeal-{uuid7().hex}"
            now_iso = datetime.now(UTC).isoformat()
            appeal = GradeAppeal(
                id=appeal_id,
                user_id=user_id,
                submission_id=submission_id,
                appeal_reason=appeal_reason.strip(),
                status="PENDING",
                created_at=now_iso,
                attempt_number=sub.attempt_number,
            )
            await repo.save_grade_appeal(appeal)

            # BR_PEER_007: Cancel in-flight peer review assignments when transitioning into
            # the instructor appeal resolution queue, releasing lock only if a learner assignment was cancelled
            # (never destroying an active staff grading lock).
            cancelled_assignments = (
                await repo.cancel_pending_peer_review_assignments_for_submission(
                    submission_id
                )
            )
            if isinstance(cancelled_assignments, int) and cancelled_assignments > 0:
                await repo.release_submission_lock(submission_id)

        return True, "PENDING"
