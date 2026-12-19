from connectrpc.code import Code
from connectrpc.errors import ConnectError
from connectrpc.request import RequestContext

from src.gen.learning.v1 import learning_pb as pb
from src.gen.learning.v1.learning_connect import LearningService
from src.modules.learning.application import LearningUseCase
from src.modules.learning.domain import (
    DeadlineStatus,
    EnrolledCourseSummary,
    LearningItemProgress,
    LearningProgress,
    PersonalNote,
    WeeklyDeadline,
)
from src.shared.auth import require_current_user


def _to_pb_enrolled_course_summary(
    s: EnrolledCourseSummary,
) -> pb.EnrolledCourseSummary:
    return pb.EnrolledCourseSummary(
        course_id=s.course_id,
        course_title=s.course_title,
        partner_name=s.partner_name,
        partner_logo_url=s.partner_logo_url,
        progress_percent=s.progress_percent,
        status=s.status,
        last_accessed_at=s.last_accessed_at,
        last_accessed_item_id=s.last_accessed_item_id,
        enrolled_at=s.enrolled_at,
        completed_at=s.completed_at,
    )


def _to_pb_deadline_status(status: DeadlineStatus) -> pb.DeadlineStatus:
    mapping = {
        DeadlineStatus.UNSPECIFIED: pb.DeadlineStatus.UNSPECIFIED,
        DeadlineStatus.ON_TRACK: pb.DeadlineStatus.ON_TRACK,
        DeadlineStatus.OVERDUE: pb.DeadlineStatus.OVERDUE,
        DeadlineStatus.COMPLETED: pb.DeadlineStatus.COMPLETED,
    }
    return mapping.get(status, pb.DeadlineStatus.UNSPECIFIED)


def _to_pb_weekly_deadline(d: WeeklyDeadline) -> pb.WeeklyDeadline:
    return pb.WeeklyDeadline(
        week_number=d.week_number,
        due_date=d.due_date,
        status=_to_pb_deadline_status(d.status),
    )


def _to_pb_progress(p: LearningProgress) -> pb.LearningProgress:
    return pb.LearningProgress(
        user_id=p.user_id,
        course_id=p.course_id,
        overall_progress_percent=p.overall_progress_percent,
        completed_item_ids=p.completed_item_ids,
        weekly_deadlines=[_to_pb_weekly_deadline(d) for d in p.weekly_deadlines],
        last_accessed_at=p.last_accessed_at or "",
        last_accessed_item_id=p.last_accessed_item_id or "",
        enrolled_at=p.enrolled_at or "",
        completed_at=p.completed_at or "",
    )


def _to_pb_note(note: PersonalNote) -> pb.PersonalNote:
    return pb.PersonalNote(
        id=note.id,
        user_id=note.user_id,
        course_id=note.course_id,
        item_id=note.item_id,
        highlighted_text=note.highlighted_text,
        note_comment=note.note_comment,
        created_at=note.created_at,
        timestamp_seconds=note.timestamp_seconds,
        updated_at=note.updated_at,
    )


def _to_pb_video_position(item: LearningItemProgress) -> pb.VideoPositionRecord:
    return pb.VideoPositionRecord(
        item_id=item.item_id,
        position_seconds=item.last_position_seconds,
        duration_seconds=item.video_duration_seconds,
        updated_at=item.position_updated_at,
        max_watched_seconds=item.max_watched_seconds,
    )


class LearningHandler(LearningService):
    def __init__(self, use_case: LearningUseCase) -> None:
        self.use_case = use_case

    async def get_progress(
        self,
        request: pb.GetProgressRequest,
        ctx: RequestContext[pb.GetProgressRequest, pb.GetProgressResponse],
    ) -> pb.GetProgressResponse:
        current_user = require_current_user()
        current_item_id = request.current_item_id or None
        try:
            (
                progress,
                video_positions,
            ) = await self.use_case.get_progress_with_video_positions(
                user_id=current_user.id,
                course_id=request.course_id,
                current_item_id=current_item_id,
                current_user=current_user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            code = (
                Code.NOT_FOUND
                if "không tồn tại" in str(e).lower()
                else Code.INVALID_ARGUMENT
            )
            raise ConnectError(code, str(e)) from e
        return pb.GetProgressResponse(
            progress=_to_pb_progress(progress),
            video_positions=[_to_pb_video_position(vp) for vp in video_positions],
        )

    async def reset_deadlines(
        self,
        request: pb.ResetDeadlinesRequest,
        ctx: RequestContext[pb.ResetDeadlinesRequest, pb.ResetDeadlinesResponse],
    ) -> pb.ResetDeadlinesResponse:
        current_user = require_current_user()
        try:
            success, progress = await self.use_case.reset_deadlines(
                user_id=current_user.id,
                course_id=request.course_id,
                current_user=current_user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        return pb.ResetDeadlinesResponse(
            success=success, updated_progress=_to_pb_progress(progress)
        )

    async def save_personal_note(
        self,
        request: pb.SavePersonalNoteRequest,
        ctx: RequestContext[pb.SavePersonalNoteRequest, pb.SavePersonalNoteResponse],
    ) -> pb.SavePersonalNoteResponse:
        current_user = require_current_user()
        try:
            note = await self.use_case.save_personal_note(
                user_id=current_user.id,
                course_id=request.course_id,
                item_id=request.item_id,
                highlighted_text=request.highlighted_text,
                note_comment=request.note_comment,
                timestamp_seconds=request.timestamp_seconds,
                current_user=current_user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            code = (
                Code.NOT_FOUND
                if "không tồn tại" in str(e).lower()
                else Code.INVALID_ARGUMENT
            )
            raise ConnectError(code, str(e)) from e
        return pb.SavePersonalNoteResponse(note=_to_pb_note(note))

    async def list_personal_notes(
        self,
        request: pb.ListPersonalNotesRequest,
        ctx: RequestContext[pb.ListPersonalNotesRequest, pb.ListPersonalNotesResponse],
    ) -> pb.ListPersonalNotesResponse:
        current_user = require_current_user()
        notes = await self.use_case.list_personal_notes(
            user_id=current_user.id, course_id=request.course_id
        )
        return pb.ListPersonalNotesResponse(notes=[_to_pb_note(n) for n in notes])

    async def delete_personal_note(
        self,
        request: pb.DeletePersonalNoteRequest,
        ctx: RequestContext[
            pb.DeletePersonalNoteRequest, pb.DeletePersonalNoteResponse
        ],
    ) -> pb.DeletePersonalNoteResponse:
        current_user = require_current_user()
        success = await self.use_case.delete_personal_note(
            note_id=request.note_id, user_id=current_user.id
        )
        return pb.DeletePersonalNoteResponse(success=success)

    async def mark_item_complete(
        self,
        request: pb.MarkItemCompleteRequest,
        ctx: RequestContext[pb.MarkItemCompleteRequest, pb.MarkItemCompleteResponse],
    ) -> pb.MarkItemCompleteResponse:
        current_user = require_current_user()
        try:
            success, progress = await self.use_case.mark_item_complete(
                user_id=current_user.id,
                course_id=request.course_id,
                item_id=request.item_id,
                from_learner_rpc=True,
                current_user=current_user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        return pb.MarkItemCompleteResponse(
            success=success, updated_progress=_to_pb_progress(progress)
        )

    async def list_my_enrolled_courses(
        self,
        request: pb.ListMyEnrolledCoursesRequest,
        ctx: RequestContext[
            pb.ListMyEnrolledCoursesRequest, pb.ListMyEnrolledCoursesResponse
        ],
    ) -> pb.ListMyEnrolledCoursesResponse:
        current_user = require_current_user()
        summaries = await self.use_case.list_enrolled_courses(
            user_id=current_user.id, current_user=current_user
        )
        return pb.ListMyEnrolledCoursesResponse(
            courses=[_to_pb_enrolled_course_summary(s) for s in summaries]
        )

    async def record_learning_time(
        self,
        request: pb.RecordLearningTimeRequest,
        ctx: RequestContext[
            pb.RecordLearningTimeRequest, pb.RecordLearningTimeResponse
        ],
    ) -> pb.RecordLearningTimeResponse:
        current_user = require_current_user()
        try:
            (
                item_total,
                today_total,
                streak,
                is_extended,
            ) = await self.use_case.record_learning_time(
                user_id=current_user.id,
                course_id=request.course_id,
                item_id=request.item_id,
                delta_seconds=request.delta_seconds,
                client_timezone=request.client_timezone,
                current_user=current_user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        return pb.RecordLearningTimeResponse(
            item_total_seconds=item_total,
            today_total_seconds=today_total,
            current_streak=streak,
            is_streak_extended_today=is_extended,
        )

    async def save_video_position(
        self,
        request: pb.SaveVideoPositionRequest,
        ctx: RequestContext[pb.SaveVideoPositionRequest, pb.SaveVideoPositionResponse],
    ) -> pb.SaveVideoPositionResponse:
        current_user = require_current_user()
        try:
            (
                saved_pos,
                saved_max_watched,
                updated_at,
            ) = await self.use_case.save_video_position(
                user_id=current_user.id,
                course_id=request.course_id,
                item_id=request.item_id,
                position_seconds=request.position_seconds,
                duration_seconds=request.duration_seconds,
                max_watched_seconds=request.max_watched_seconds,
                current_user=current_user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        return pb.SaveVideoPositionResponse(
            success=True,
            saved_position_seconds=saved_pos,
            saved_max_watched_seconds=saved_max_watched,
            updated_at=updated_at,
        )

    async def get_learning_streak(
        self,
        request: pb.GetLearningStreakRequest,
        ctx: RequestContext[pb.GetLearningStreakRequest, pb.GetLearningStreakResponse],
    ) -> pb.GetLearningStreakResponse:
        current_user = require_current_user()
        (
            current_streak,
            longest_streak,
            today_seconds,
            total_seconds,
            last_active,
            recent_days,
        ) = await self.use_case.get_learning_streak(
            user_id=current_user.id,
            client_timezone=request.client_timezone,
        )
        return pb.GetLearningStreakResponse(
            current_streak=current_streak,
            longest_streak=longest_streak,
            today_study_seconds=today_seconds,
            total_study_seconds=total_seconds,
            last_active_date=last_active,
            recent_days=[
                pb.DailyStudyRecord(
                    date=r.date,
                    total_seconds=r.total_seconds,
                    is_streak_qualified=r.is_streak_qualified,
                )
                for r in recent_days
            ],
        )

    async def get_admin_learning_stats(
        self,
        request: pb.GetAdminLearningStatsRequest,
        ctx: RequestContext[
            pb.GetAdminLearningStatsRequest, pb.GetAdminLearningStatsResponse
        ],
    ) -> pb.GetAdminLearningStatsResponse:
        current_user = require_current_user()
        try:
            stats = await self.use_case.get_admin_learning_stats(current_user)
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        return pb.GetAdminLearningStatsResponse(
            total_enrollments=stats.total_enrollments,
            completed_enrollments=stats.completed_enrollments,
        )

    async def get_admin_learning_trend(
        self,
        request: pb.GetAdminLearningTrendRequest,
        ctx: RequestContext[
            pb.GetAdminLearningTrendRequest, pb.GetAdminLearningTrendResponse
        ],
    ) -> pb.GetAdminLearningTrendResponse:
        current_user = require_current_user()
        try:
            points = await self.use_case.get_admin_learning_trend(
                current_user, request.days
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        return pb.GetAdminLearningTrendResponse(
            points=[
                pb.AdminLearningTrendPoint(
                    date=p.date,
                    enrollments=p.enrollments,
                    completions=p.completions,
                )
                for p in points
            ]
        )
