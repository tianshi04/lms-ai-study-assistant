import json
import logging
from typing import Any

from connectrpc.code import Code
from connectrpc.errors import ConnectError
from connectrpc.request import RequestContext

from src.gen.catalog.v1 import catalog_pb as pb
from src.gen.catalog.v1.catalog_connect import CatalogService
from src.modules.catalog.application import CatalogUseCase
from src.modules.catalog.domain import (
    Category,
    Course,
    CourseReview,
    CourseStatus,
    InteractiveTranscript,
    InVideoQuiz,
    ItemType,
    LearningItem,
    LearningItemRevision,
    LearningItemRevisionStatus,
    Lesson,
    Specialization,
    SubtitleJobStatus,
    SubtitleSource,
    SubtitleTrack,
    SubtitleVerificationStatus,
    TranscriptSegment,
    WeekModule,
)
from src.modules.catalog.domain.constants import DEFAULT_RECOMMENDED_COURSES_COUNT
from src.shared.auth import (
    CurrentUser,
    CurrentUserContext,
    get_current_user,
    require_current_user,
)
from src.shared.permissions import CoursePermission, enforce_course_ownership

logger = logging.getLogger(__name__)


def _to_pb_subtitle_source(source: SubtitleSource | str) -> pb.SubtitleSource:
    val = source.value if isinstance(source, SubtitleSource) else str(source)
    return {
        "MANUAL": pb.SubtitleSource.MANUAL,
        "AUTO_YOUTUBE": pb.SubtitleSource.AUTO_YOUTUBE,
        "AUTO_ASR": pb.SubtitleSource.AUTO_ASR,
        "AUTO_TRANSLATED": pb.SubtitleSource.AUTO_TRANSLATED,
    }.get(val, pb.SubtitleSource.UNSPECIFIED)


def _from_pb_subtitle_source(source: pb.SubtitleSource) -> SubtitleSource:
    return {
        pb.SubtitleSource.MANUAL: SubtitleSource.MANUAL,
        pb.SubtitleSource.AUTO_YOUTUBE: SubtitleSource.AUTO_YOUTUBE,
        pb.SubtitleSource.AUTO_ASR: SubtitleSource.AUTO_ASR,
        pb.SubtitleSource.AUTO_TRANSLATED: SubtitleSource.AUTO_TRANSLATED,
    }.get(source, SubtitleSource.MANUAL)


def _to_pb_subtitle_verification_status(
    status: SubtitleVerificationStatus | str,
) -> pb.SubtitleVerificationStatus:
    val = (
        status.value if isinstance(status, SubtitleVerificationStatus) else str(status)
    )
    return {
        "UNVERIFIED": pb.SubtitleVerificationStatus.UNVERIFIED,
        "VERIFIED": pb.SubtitleVerificationStatus.VERIFIED,
        "OUTDATED": pb.SubtitleVerificationStatus.OUTDATED,
    }.get(val, pb.SubtitleVerificationStatus.UNSPECIFIED)


def _from_pb_subtitle_verification_status(
    status: pb.SubtitleVerificationStatus,
) -> SubtitleVerificationStatus:
    return {
        pb.SubtitleVerificationStatus.UNVERIFIED: SubtitleVerificationStatus.UNVERIFIED,
        pb.SubtitleVerificationStatus.VERIFIED: SubtitleVerificationStatus.VERIFIED,
        pb.SubtitleVerificationStatus.OUTDATED: SubtitleVerificationStatus.OUTDATED,
    }.get(status, SubtitleVerificationStatus.UNVERIFIED)


def _to_pb_subtitle_job_status(status: SubtitleJobStatus | str) -> pb.SubtitleJobStatus:
    val = status.value if isinstance(status, SubtitleJobStatus) else str(status)
    return {
        "QUEUED": pb.SubtitleJobStatus.QUEUED,
        "DOWNLOADING_AUDIO": pb.SubtitleJobStatus.DOWNLOADING_AUDIO,
        "EXTRACTING_AUDIO": pb.SubtitleJobStatus.EXTRACTING_AUDIO,
        "TRANSCRIBING": pb.SubtitleJobStatus.TRANSCRIBING,
        "TRANSLATING": pb.SubtitleJobStatus.TRANSLATING,
        "FORMATTING": pb.SubtitleJobStatus.FORMATTING,
        "COMPLETED": pb.SubtitleJobStatus.COMPLETED,
        "FAILED": pb.SubtitleJobStatus.FAILED,
    }.get(val, pb.SubtitleJobStatus.UNSPECIFIED)


def _to_pb_subtitle_track(track: SubtitleTrack) -> pb.SubtitleTrack:
    return pb.SubtitleTrack(
        id=track.id or "",
        language=track.language or "",
        label=track.label or "",
        vtt_url=track.vtt_url or "",
        source=_to_pb_subtitle_source(track.source),
        verification_status=_to_pb_subtitle_verification_status(
            track.verification_status
        ),
        is_default=bool(track.is_default),
        is_visible=bool(track.is_visible),
        cue_count=int(track.cue_count or 0),
        content_version=int(track.content_version or 1),
        source_version=int(track.source_version or 0),
        verified_by=track.verified_by or "",
        verified_at=track.verified_at or "",
    )


def _from_pb_subtitle_track(track: pb.SubtitleTrack) -> SubtitleTrack:
    return SubtitleTrack(
        id=track.id or "",
        language=track.language or "vi",
        label=track.label or "",
        vtt_url=track.vtt_url or "",
        source=_from_pb_subtitle_source(track.source),
        verification_status=_from_pb_subtitle_verification_status(
            track.verification_status
        ),
        is_default=bool(track.is_default),
        is_visible=bool(track.is_visible),
        cue_count=int(track.cue_count or 0),
        content_version=max(1, int(track.content_version or 1)),
        source_version=int(track.source_version) if track.source_version > 0 else None,
        verified_by=track.verified_by or "",
        verified_at=track.verified_at or "",
    )


def _to_pb_revision_status(
    status: LearningItemRevisionStatus | str,
) -> pb.LearningItemRevisionStatus:
    val = (
        status.value if isinstance(status, LearningItemRevisionStatus) else str(status)
    )
    mapping = {
        "PENDING_REVIEW": pb.LearningItemRevisionStatus.PENDING_REVIEW,
        "APPROVED": pb.LearningItemRevisionStatus.APPROVED,
        "REJECTED": pb.LearningItemRevisionStatus.REJECTED,
        "CANCELLED": pb.LearningItemRevisionStatus.CANCELLED,
    }
    return mapping.get(val, pb.LearningItemRevisionStatus.UNSPECIFIED)


def _to_pb_item_revision(rev: LearningItemRevision) -> pb.LearningItemRevision:
    item_type_map = {
        ItemType.VIDEO: pb.ItemType.VIDEO,
        ItemType.READING: pb.ItemType.READING,
        ItemType.PRACTICE_QUIZ: pb.ItemType.PRACTICE_QUIZ,
        ItemType.GRADED_QUIZ: pb.ItemType.GRADED_QUIZ,
        ItemType.AUTO_GRADED_LAB: pb.ItemType.AUTO_GRADED_LAB,
        ItemType.PEER_REVIEW: pb.ItemType.PEER_REVIEW,
    }
    return pb.LearningItemRevision(
        id=rev.id,
        course_id=rev.course_id,
        course_title=rev.course_title,
        lesson_id=rev.lesson_id,
        lesson_title=rev.lesson_title,
        item_id=rev.item_id,
        item_type=item_type_map.get(rev.item_type, pb.ItemType.UNSPECIFIED),
        status=_to_pb_revision_status(rev.status),
        proposed_title=rev.proposed_title,
        proposed_estimated_minutes=rev.proposed_estimated_minutes,
        proposed_video_url=rev.proposed_video_url,
        proposed_subtitle_tracks=[
            _to_pb_subtitle_track(t) for t in (rev.proposed_subtitle_tracks or [])
        ],
        proposed_reading_markdown=rev.proposed_reading_markdown,
        proposed_starter_code=rev.proposed_starter_code,
        proposed_in_video_quizzes=[
            pb.InVideoQuiz(
                timestamp_seconds=q.timestamp_seconds,
                question=q.question,
                options=list(q.options),
                correct_option_index=q.correct_option_index,
                explanation=q.explanation,
            )
            for q in rev.proposed_in_video_quizzes
        ],
        current_item=_to_pb_learning_item(
            rev.current_item, include_sensitive_answers=True
        )
        if rev.current_item is not None
        else None,
        submitted_by=rev.submitted_by,
        submitted_by_name=rev.submitted_by_name,
        submitted_at=rev.submitted_at,
        reviewed_by=rev.reviewed_by,
        reviewed_at=rev.reviewed_at,
        rejection_reason=rev.rejection_reason,
    )


def _parse_request_item_type(val: Any) -> int:
    if isinstance(val, int):
        return val
    if isinstance(val, pb.ItemType):
        return int(val)
    if isinstance(val, str):
        if val.isdigit():
            return int(val)
        mapping = {
            "ITEM_TYPE_UNSPECIFIED": 0,
            "UNSPECIFIED": 0,
            "ITEM_TYPE_VIDEO": 1,
            "VIDEO": 1,
            "ITEM_TYPE_READING": 2,
            "READING": 2,
            "ITEM_TYPE_PRACTICE_QUIZ": 3,
            "PRACTICE_QUIZ": 3,
            "ITEM_TYPE_GRADED_QUIZ": 4,
            "GRADED_QUIZ": 4,
            "ITEM_TYPE_AUTO_GRADED_LAB": 5,
            "AUTO_GRADED_LAB": 5,
            "ITEM_TYPE_PEER_REVIEW": 6,
            "PEER_REVIEW": 6,
        }
        if val in mapping:
            return mapping[val]
    try:
        return int(val)
    except (ValueError, TypeError):
        return 0


def _to_pb_item_type(type_enum: ItemType) -> pb.ItemType:
    mapping = {
        ItemType.UNSPECIFIED: pb.ItemType.UNSPECIFIED,
        ItemType.VIDEO: pb.ItemType.VIDEO,
        ItemType.READING: pb.ItemType.READING,
        ItemType.PRACTICE_QUIZ: pb.ItemType.PRACTICE_QUIZ,
        ItemType.GRADED_QUIZ: pb.ItemType.GRADED_QUIZ,
        ItemType.AUTO_GRADED_LAB: pb.ItemType.AUTO_GRADED_LAB,
        ItemType.PEER_REVIEW: pb.ItemType.PEER_REVIEW,
    }
    return mapping.get(type_enum, pb.ItemType.UNSPECIFIED)


def _to_pb_transcript(
    t: InteractiveTranscript,
) -> pb.InteractiveTranscript:
    return pb.InteractiveTranscript(
        timestamp_seconds=getattr(t, "timestamp_seconds", 0) or 0,
        text=getattr(t, "text", "") or "",
    )


def _to_pb_quiz(q: InVideoQuiz) -> pb.InVideoQuiz:
    return pb.InVideoQuiz(
        timestamp_seconds=getattr(q, "timestamp_seconds", 0) or 0,
        question=getattr(q, "question", "") or "",
        options=getattr(q, "options", []) or [],
        correct_option_index=getattr(q, "correct_option_index", 0) or 0,
        explanation=getattr(q, "explanation", "") or "",
    )


def _to_pb_essay_grading_mode(mode: str | None) -> pb.EssayGradingMode:
    if mode == "INSTRUCTOR_ONLY":
        return pb.EssayGradingMode.INSTRUCTOR_ONLY
    if mode == "PEER_REVIEW":
        return pb.EssayGradingMode.PEER_REVIEW
    return pb.EssayGradingMode.UNSPECIFIED


def _parse_pb_essay_grading_mode(mode: pb.EssayGradingMode) -> str:
    if mode == pb.EssayGradingMode.INSTRUCTOR_ONLY:
        return "INSTRUCTOR_ONLY"
    return "PEER_REVIEW"


def _sanitize_test_cases_json_for_learner(raw_json: str) -> str:
    """Keeps public sample test cases visible for learners while stripping hidden test case payloads and assertion_code."""
    if not raw_json or not raw_json.strip():
        return ""
    try:
        parsed = json.loads(raw_json)
        if isinstance(parsed, str):
            parsed = json.loads(parsed)
        if not isinstance(parsed, list):
            return ""
        sanitized: list[dict[str, Any]] = []
        for tc in parsed:
            if not isinstance(tc, dict):
                continue
            if tc.get("is_hidden"):
                sanitized.append({"is_hidden": True})
            else:
                entry: dict[str, Any] = {
                    "input": tc.get("input", ""),
                    "is_hidden": False,
                }
                if "expected_output" in tc:
                    entry["expected_output"] = tc["expected_output"]
                elif "expected" in tc:
                    entry["expected_output"] = tc["expected"]
                if "description" in tc:
                    entry["description"] = tc["description"]
                sanitized.append(entry)
        return json.dumps(sanitized, ensure_ascii=False)
    except Exception:  # noqa: BLE001
        return ""


def _to_pb_learning_item(
    item: LearningItem, *, include_sensitive_answers: bool = False
) -> pb.LearningItem:
    raw_test_cases = getattr(item, "test_cases_json", "") or ""
    return pb.LearningItem(
        id=item.id or "",
        title=item.title or "",
        type=_to_pb_item_type(item.type),
        estimated_minutes=item.estimated_minutes or 0,
        video_url=item.video_url or "",
        subtitle_tracks=[
            _to_pb_subtitle_track(t)
            for t in (item.subtitle_tracks or [])
            if include_sensitive_answers or t.is_visible or t.is_default
        ],
        interactive_transcripts=[
            _to_pb_transcript(t) for t in item.interactive_transcripts or []
        ],
        in_video_quizzes=[_to_pb_quiz(q) for q in item.in_video_quizzes or []],
        reading_markdown=item.reading_markdown or "",
        order_index=getattr(item, "order_index", 0) or 0,
        starter_code=getattr(item, "starter_code", "") or "",
        test_cases_json=raw_test_cases
        if include_sensitive_answers
        else _sanitize_test_cases_json_for_learner(raw_test_cases),
        language=getattr(item, "language", "") or "",
        rubric_criteria_json=getattr(item, "rubric_criteria_json", "") or "",
        quiz_matrix_id=getattr(item, "quiz_matrix_id", "") or "",
        essay_grading_mode=_to_pb_essay_grading_mode(
            getattr(item, "essay_grading_mode", "PEER_REVIEW")
        ),
        required_peer_reviews=int(getattr(item, "required_peer_reviews", 3) or 3),
        cold_start_hours=int(getattr(item, "cold_start_hours", 48) or 48),
        essay_max_attempts=int(getattr(item, "essay_max_attempts", 3) or 3),
    )


def _to_pb_lesson(
    lesson: Lesson, *, include_sensitive_answers: bool = False
) -> pb.Lesson:
    return pb.Lesson(
        id=lesson.id or "",
        title=lesson.title or "",
        estimated_minutes=lesson.estimated_minutes or 0,
        items=[
            _to_pb_learning_item(i, include_sensitive_answers=include_sensitive_answers)
            for i in lesson.items or []
        ],
        order_index=getattr(lesson, "order_index", 0) or 0,
    )


def _to_pb_week_module(
    week: WeekModule, *, include_sensitive_answers: bool = False
) -> pb.WeekModule:
    return pb.WeekModule(
        id=week.id or "",
        week_number=week.week_number or 0,
        title=week.title or "",
        summary=week.summary or "",
        lessons=[
            _to_pb_lesson(
                lesson_item, include_sensitive_answers=include_sensitive_answers
            )
            for lesson_item in week.lessons or []
        ],
    )


def _to_pb_course_status(status_enum: Any) -> pb.CourseStatus:
    val = getattr(status_enum, "value", str(status_enum))
    status_str = (
        str(val).replace("CourseStatus.", "").replace("COURSE_STATUS_", "").upper()
    )
    mapping = {
        "DRAFT": pb.CourseStatus.DRAFT,
        "PENDING_REVIEW": pb.CourseStatus.PENDING_REVIEW,
        "PUBLISHED": pb.CourseStatus.PUBLISHED,
        "REJECTED": pb.CourseStatus.REJECTED,
    }
    return mapping.get(status_str, pb.CourseStatus.DRAFT)


def _to_pb_course(
    course: Course, *, include_sensitive_answers: bool = False
) -> pb.Course:
    return pb.Course(
        id=course.id or "",
        title=course.title or "",
        slug=course.slug or "",
        description=course.description or "",
        partner_name=course.partner_name or "",
        partner_logo_url=course.partner_logo_url or "",
        instructor_names=course.instructor_names or [],
        week_modules=[
            _to_pb_week_module(wm, include_sensitive_answers=include_sensitive_answers)
            for wm in course.week_modules or []
        ],
        average_rating=float(course.average_rating or 0.0),
        review_count=int(course.review_count or 0),
        subject=course.subject or "",
        level=course.level or "",
        financial_aid_enabled=bool(getattr(course, "financial_aid_enabled", True)),
        status=_to_pb_course_status(getattr(course, "status", "PUBLISHED")),
        rejection_reason=getattr(course, "rejection_reason", "") or "",
        organization_id=getattr(course, "organization_id", "partner_community")
        or "partner_community",
        owner_id=getattr(course, "owner_id", "") or "",
        co_instructor_ids=getattr(course, "co_instructor_ids", []) or [],
        ta_ids=getattr(course, "ta_ids", []) or [],
        price=float(getattr(course, "price", 0.0) or 0.0),
        foundational_course_ids=getattr(course, "foundational_course_ids", []) or [],
        issuer_partner_id=getattr(course, "issuer_partner_id", "") or "",
    )


def _to_pb_category(cat: Category) -> pb.Category:
    return pb.Category(
        id=cat.id,
        name=cat.name,
        slug=cat.slug,
        type=cat.type,
    )


def _to_pb_review(review: CourseReview) -> pb.CourseReview:
    return pb.CourseReview(
        id=review.id,
        user_id=review.user_id,
        user_name=review.user_name,
        course_id=review.course_id,
        rating_stars=review.rating_stars,
        comment_text=review.comment_text,
        created_at=review.created_at,
        is_verified_completer=review.is_verified_completer,
        helpful_count=review.helpful_count,
        is_helpful_by_me=review.is_helpful_by_me,
    )


def _to_pb_specialization(
    spec: Specialization, courses: list[Course] | None = None
) -> pb.Specialization:
    effective_courses = courses if courses is not None else getattr(spec, "courses", [])
    pb_courses = [_to_pb_course(c) for c in (effective_courses or [])]
    return pb.Specialization(
        id=spec.id,
        title=spec.title,
        slug=getattr(spec, "slug", "") or "",
        description=spec.description,
        partner_name=spec.partner_name,
        partner_logo_url=spec.partner_logo_url,
        courses=pb_courses,
        bundle_price=float(getattr(spec, "bundle_price", 0.0) or 0.0),
        total_individual_price=float(
            getattr(spec, "total_individual_price", 0.0) or 0.0
        ),
        discount_percent=int(getattr(spec, "discount_percent", 0) or 0),
        owner_id=getattr(spec, "owner_id", "") or "",
        organization_id=getattr(spec, "organization_id", "partner_community")
        or "partner_community",
        issuer_partner_id=getattr(spec, "issuer_partner_id", "") or "",
    )


class CatalogHandler(CatalogService):
    def __init__(self, use_case: CatalogUseCase) -> None:
        self.use_case = use_case

    async def list_courses(
        self,
        request: pb.ListCoursesRequest,
        ctx: RequestContext[pb.ListCoursesRequest, pb.ListCoursesResponse],
    ) -> pb.ListCoursesResponse:
        courses, next_token = await self.use_case.list_courses(
            page_size=request.page_size,
            page_token=request.page_token,
            search_query=request.search_query,
            subject=request.subject,
            level=request.level,
            sort_by=request.sort_by,
            organization_id=getattr(request, "organization_id", None) or None,
            status_filter=pb.CourseStatus.PUBLISHED,
        )
        return pb.ListCoursesResponse(
            courses=[_to_pb_course(c) for c in courses],
            next_page_token=next_token,
        )

    async def record_course_search(
        self,
        request: pb.RecordCourseSearchRequest,
        ctx: RequestContext[
            pb.RecordCourseSearchRequest, pb.RecordCourseSearchResponse
        ],
    ) -> pb.RecordCourseSearchResponse:
        current_user = require_current_user()
        success = await self.use_case.record_course_search(
            user_id=current_user.id,
            query=request.search_query,
            filters_json=request.filters_json,
            result_count=request.result_count,
        )
        return pb.RecordCourseSearchResponse(success=success)

    async def list_instructor_courses(
        self,
        request: pb.ListInstructorCoursesRequest,
        ctx: RequestContext[
            pb.ListInstructorCoursesRequest, pb.ListInstructorCoursesResponse
        ],
    ) -> pb.ListInstructorCoursesResponse:
        current_user = require_current_user()
        status_filter = request.status_filter
        if not status_filter or status_filter == pb.CourseStatus.UNSPECIFIED:
            status_filter_val = None
        else:
            status_filter_val = str(status_filter)

        instructor_id = "" if current_user.is_admin else current_user.id

        courses, next_token = await self.use_case.list_instructor_courses(
            instructor_id=instructor_id,
            page_size=request.page_size,
            page_token=request.page_token,
            status_filter=status_filter_val,
        )
        return pb.ListInstructorCoursesResponse(
            courses=[_to_pb_course(c, include_sensitive_answers=True) for c in courses],
            next_page_token=next_token,
        )

    async def submit_course_for_launch(
        self,
        request: pb.SubmitCourseForLaunchRequest,
        ctx: RequestContext[
            pb.SubmitCourseForLaunchRequest, pb.SubmitCourseForLaunchResponse
        ],
    ) -> pb.SubmitCourseForLaunchResponse:
        user = self._verify_instructor_permission()
        try:
            course = await self.use_case.submit_course_for_launch(
                course_id=request.course_id, current_user=user
            )
            return pb.SubmitCourseForLaunchResponse(course=_to_pb_course(course))
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e))
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e))

    async def review_course(
        self,
        request: pb.ReviewCourseRequest,
        ctx: RequestContext[pb.ReviewCourseRequest, pb.ReviewCourseResponse],
    ) -> pb.ReviewCourseResponse:
        user = require_current_user()
        try:
            course = await self.use_case.review_course(
                course_id=request.course_id,
                action=request.action,
                rejection_reason=request.rejection_reason,
                current_user=user,
            )
            return pb.ReviewCourseResponse(course=_to_pb_course(course))
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e))
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e))

    async def get_course_detail(
        self,
        request: pb.GetCourseDetailRequest,
        ctx: RequestContext[pb.GetCourseDetailRequest, pb.GetCourseDetailResponse],
    ) -> pb.GetCourseDetailResponse:
        course = await self.use_case.get_course_detail(request.id_or_slug)
        if not course:
            raise ConnectError(Code.NOT_FOUND, f"Course {request.id_or_slug} not found")

        current_user = get_current_user()
        is_staff = bool(
            current_user
            and (
                current_user.is_admin
                or (course.owner_id and current_user.id == course.owner_id)
                or (
                    course.co_instructor_ids
                    and current_user.id in course.co_instructor_ids
                )
                or (course.ta_ids and current_user.id in course.ta_ids)
            )
        )
        if not is_staff and current_user and current_user.id:
            target_org_ids = {
                oid
                for oid in (
                    getattr(course, "organization_id", "") or "",
                    getattr(course, "issuer_partner_id", "") or "",
                )
                if oid and oid != "partner_community"
            }
            if target_org_ids:
                from src.shared.infrastructure.database import async_session_scope
                from src.shared.permissions import (
                    OrgPermission,
                    enforce_strict_organization_permission,
                )

                for org_id in target_org_ids:
                    try:
                        async with async_session_scope() as org_session:
                            await enforce_strict_organization_permission(
                                org_session,
                                current_user,
                                org_id,
                                required_permission=OrgPermission.MANAGE_COURSES,
                            )
                        is_staff = True
                        break
                    except (PermissionError, ValueError):
                        continue
                    except Exception:  # noqa: BLE001
                        break

        course_status = getattr(course, "status", CourseStatus.PUBLISHED)
        status_str = (
            course_status.value
            if hasattr(course_status, "value")
            else str(course_status or "")
        ).upper()
        if status_str and status_str != "PUBLISHED" and not is_staff:
            raise ConnectError(Code.NOT_FOUND, f"Course {request.id_or_slug} not found")

        try:
            foundational_list, recs = await self.use_case.get_course_recommendations(
                course.id, target_count=DEFAULT_RECOMMENDED_COURSES_COUNT
            )
        except Exception:
            logger.exception(
                "Failed to get course recommendations for %s",
                request.id_or_slug,
            )
            foundational_list, recs = [], []

        try:
            specialization = await self.use_case.get_specialization_for_course(
                course.id
            )
            pb_spec = _to_pb_specialization(specialization) if specialization else None
        except Exception:
            logger.exception(
                "Failed to get specialization for course %s",
                course.id,
            )
            pb_spec = None
        pb_foundational = [_to_pb_course(c) for c in (foundational_list or [])]
        pb_recs = [
            pb.CourseRecommendationItem(
                course=_to_pb_course(rec_course),
                badge_label=badge,
                score=score,
            )
            for rec_course, badge, score in recs
        ]

        return pb.GetCourseDetailResponse(
            course=_to_pb_course(course, include_sensitive_answers=is_staff),
            foundational_courses=pb_foundational,
            recommended_courses=pb_recs,
            specialization=pb_spec,
        )

    async def get_lesson_detail(
        self,
        request: pb.GetLessonDetailRequest,
        ctx: RequestContext[pb.GetLessonDetailRequest, pb.GetLessonDetailResponse],
    ) -> pb.GetLessonDetailResponse:
        lesson = await self.use_case.get_lesson_detail(
            course_id="", lesson_id=request.lesson_id
        )
        if not lesson:
            raise ConnectError(Code.NOT_FOUND, f"Lesson {request.lesson_id} not found")
        return pb.GetLessonDetailResponse(lesson=_to_pb_lesson(lesson))

    async def get_specialization(
        self,
        request: pb.GetSpecializationRequest,
        ctx: RequestContext[pb.GetSpecializationRequest, pb.GetSpecializationResponse],
    ) -> pb.GetSpecializationResponse:
        spec, courses = await self.use_case.get_specialization(request.id_or_slug)
        if not spec:
            raise ConnectError(
                Code.NOT_FOUND, f"Specialization {request.id_or_slug} not found"
            )
        return pb.GetSpecializationResponse(
            specialization=_to_pb_specialization(spec, courses),
        )

    async def list_specializations(
        self,
        request: pb.ListSpecializationsRequest,
        ctx: RequestContext[
            pb.ListSpecializationsRequest, pb.ListSpecializationsResponse
        ],
    ) -> pb.ListSpecializationsResponse:
        specializations, next_token = await self.use_case.list_specializations(
            page_size=request.page_size or 20,
            page_token=request.page_token or "",
            search_query=request.search_query or "",
        )
        return pb.ListSpecializationsResponse(
            specializations=[_to_pb_specialization(s) for s in specializations],
            next_page_token=next_token,
        )

    async def create_specialization(
        self,
        request: pb.CreateSpecializationRequest,
        ctx: RequestContext[
            pb.CreateSpecializationRequest, pb.CreateSpecializationResponse
        ],
    ) -> pb.CreateSpecializationResponse:
        user = self._verify_instructor_permission()
        try:
            spec = await self.use_case.create_specialization(
                title=request.title,
                slug=request.slug,
                description=request.description,
                partner_name=request.partner_name,
                partner_logo_url=request.partner_logo_url,
                course_ids=list(request.course_ids),
                organization_id=request.organization_id or "partner_community",
                current_user=user,
            )
            return pb.CreateSpecializationResponse(
                specialization=_to_pb_specialization(spec)
            )
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e))
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e))

    async def list_instructor_specializations(
        self,
        request: pb.ListInstructorSpecializationsRequest,
        ctx: RequestContext[
            pb.ListInstructorSpecializationsRequest,
            pb.ListInstructorSpecializationsResponse,
        ],
    ) -> pb.ListInstructorSpecializationsResponse:
        user = self._verify_instructor_permission()
        try:
            (
                specializations,
                next_token,
            ) = await self.use_case.list_instructor_specializations(
                current_user=user,
                page_size=request.page_size or 50,
                page_token=request.page_token or "",
            )
            return pb.ListInstructorSpecializationsResponse(
                specializations=[_to_pb_specialization(s) for s in specializations],
                next_page_token=next_token,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e))

    async def update_specialization(
        self,
        request: pb.UpdateSpecializationRequest,
        ctx: RequestContext[
            pb.UpdateSpecializationRequest, pb.UpdateSpecializationResponse
        ],
    ) -> pb.UpdateSpecializationResponse:
        user = self._verify_instructor_permission()
        try:
            spec = await self.use_case.update_specialization(
                specialization_id=request.id,
                title=request.title,
                description=request.description,
                partner_name=request.partner_name,
                partner_logo_url=request.partner_logo_url,
                course_ids=list(request.course_ids),
                current_user=user,
            )
            return pb.UpdateSpecializationResponse(
                specialization=_to_pb_specialization(spec)
            )
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e))
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e))

    async def delete_specialization(
        self,
        request: pb.DeleteSpecializationRequest,
        ctx: RequestContext[
            pb.DeleteSpecializationRequest, pb.DeleteSpecializationResponse
        ],
    ) -> pb.DeleteSpecializationResponse:
        user = self._verify_instructor_permission()
        try:
            success = await self.use_case.delete_specialization(
                specialization_id=request.id,
                current_user=user,
            )
            return pb.DeleteSpecializationResponse(success=success)
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e))

    def _verify_instructor_permission(self) -> CurrentUser:
        user = require_current_user()
        if not user.is_instructor and not user.is_admin:
            raise ConnectError(
                Code.PERMISSION_DENIED,
                "Chỉ tài khoản Giảng viên (Instructor) hoặc Quản trị viên mới có quyền tạo và chỉnh sửa khóa học.",
            )
        return user

    async def create_course(
        self,
        request: pb.CreateCourseRequest,
        ctx: RequestContext[pb.CreateCourseRequest, pb.CreateCourseResponse],
    ) -> pb.CreateCourseResponse:
        user = self._verify_instructor_permission()
        try:
            course = await self.use_case.create_course(
                title=request.title,
                slug=request.slug,
                description=request.description,
                partner_name=request.partner_name,
                partner_logo_url=request.partner_logo_url,
                subject=request.subject,
                level=request.level,
                owner_id=user.id,
                financial_aid_enabled=request.financial_aid_enabled,
                organization_id=request.organization_id,
                current_user=user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        return pb.CreateCourseResponse(course=_to_pb_course(course))

    async def update_course(
        self,
        request: pb.UpdateCourseRequest,
        ctx: RequestContext[pb.UpdateCourseRequest, pb.UpdateCourseResponse],
    ) -> pb.UpdateCourseResponse:
        user = self._verify_instructor_permission()
        try:
            course = await self.use_case.update_course(
                course_id=request.id,
                title=request.title,
                description=request.description,
                partner_name=request.partner_name,
                partner_logo_url=request.partner_logo_url,
                subject=request.subject,
                level=request.level,
                financial_aid_enabled=request.financial_aid_enabled,
                current_user=user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        if not course:
            raise ConnectError(Code.NOT_FOUND, f"Khóa học {request.id} không tồn tại")
        return pb.UpdateCourseResponse(course=_to_pb_course(course))

    async def create_week_module(
        self,
        request: pb.CreateWeekModuleRequest,
        ctx: RequestContext[pb.CreateWeekModuleRequest, pb.CreateWeekModuleResponse],
    ) -> pb.CreateWeekModuleResponse:
        user = require_current_user()
        try:
            wm = await self.use_case.create_week_module(
                course_id=request.course_id,
                title=request.title,
                summary=request.summary,
                current_user=user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        return pb.CreateWeekModuleResponse(week_module=_to_pb_week_module(wm))

    async def create_lesson(
        self,
        request: pb.CreateLessonRequest,
        ctx: RequestContext[pb.CreateLessonRequest, pb.CreateLessonResponse],
    ) -> pb.CreateLessonResponse:
        user = require_current_user()
        try:
            lesson = await self.use_case.create_lesson(
                course_id=request.course_id,
                week_module_id=request.week_module_id,
                title=request.title,
                estimated_minutes=request.estimated_minutes,
                current_user=user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        return pb.CreateLessonResponse(lesson=_to_pb_lesson(lesson))

    async def create_learning_item(
        self,
        request: pb.CreateLearningItemRequest,
        ctx: RequestContext[
            pb.CreateLearningItemRequest, pb.CreateLearningItemResponse
        ],
    ) -> pb.CreateLearningItemResponse:
        user = require_current_user()
        if not request.title or not request.title.strip():
            raise ConnectError(
                Code.INVALID_ARGUMENT, "Tên học liệu không được để trống"
            )
        if not request.lesson_id:
            raise ConnectError(
                Code.INVALID_ARGUMENT, "Mã bài học (lesson_id) không được để trống"
            )

        try:
            item = await self.use_case.create_learning_item(
                course_id=request.course_id,
                lesson_id=request.lesson_id,
                title=request.title.strip(),
                item_type=_parse_request_item_type(request.type),
                estimated_minutes=request.estimated_minutes or 10,
                video_url=request.video_url or "",
                subtitle_tracks=[
                    _from_pb_subtitle_track(t) for t in request.subtitle_tracks
                ]
                if request.subtitle_tracks
                else [],
                in_video_quizzes=list(request.in_video_quizzes)
                if request.in_video_quizzes
                else [],
                reading_markdown=request.reading_markdown or "",
                starter_code=request.starter_code or "",
                test_cases_json=request.test_cases_json or "",
                language=request.language or "",
                rubric_criteria_json=request.rubric_criteria_json or "",
                quiz_matrix_id=request.quiz_matrix_id or "",
                essay_grading_mode=_parse_pb_essay_grading_mode(
                    request.essay_grading_mode
                ),
                required_peer_reviews=request.required_peer_reviews or 3,
                cold_start_hours=request.cold_start_hours or 48,
                essay_max_attempts=request.essay_max_attempts or 3,
                current_user=user,
            )
            return pb.CreateLearningItemResponse(
                item=_to_pb_learning_item(item, include_sensitive_answers=True)
            )
        except ConnectError:
            raise
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        except Exception as e:  # noqa: BLE001
            raise ConnectError(Code.INTERNAL, f"Không thể tạo học liệu: {e!s}")

    async def submit_course_review(
        self,
        request: pb.SubmitCourseReviewRequest,
        ctx: RequestContext[
            pb.SubmitCourseReviewRequest, pb.SubmitCourseReviewResponse
        ],
    ) -> pb.SubmitCourseReviewResponse:
        current_user = require_current_user()
        if not request.course_id:
            raise ConnectError(Code.INVALID_ARGUMENT, "Mã khóa học không được để trống")
        if request.rating_stars < 1 or request.rating_stars > 5:
            raise ConnectError(
                Code.INVALID_ARGUMENT, "Điểm đánh giá phải từ 1 đến 5 sao"
            )

        try:
            user_display_name = (
                current_user.email.split("@")[0]
                if current_user.email
                else current_user.id
            )
            review = await self.use_case.submit_course_review(
                user_id=current_user.id,
                user_name=user_display_name,
                course_id=request.course_id,
                rating_stars=request.rating_stars,
                comment_text=request.comment_text,
            )
            return pb.SubmitCourseReviewResponse(review=_to_pb_review(review))
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e))
        except Exception as e:  # noqa: BLE001
            raise ConnectError(Code.INTERNAL, f"Không thể lưu đánh giá: {e!s}")

    async def list_course_reviews(
        self,
        request: pb.ListCourseReviewsRequest,
        ctx: RequestContext[pb.ListCourseReviewsRequest, pb.ListCourseReviewsResponse],
    ) -> pb.ListCourseReviewsResponse:
        if not request.course_id:
            raise ConnectError(Code.INVALID_ARGUMENT, "Mã khóa học không được để trống")

        current_user = get_current_user()
        current_user_id = current_user.id if current_user else None

        (
            reviews,
            avg_rating,
            total_count,
            next_token,
        ) = await self.use_case.list_course_reviews(
            course_id=request.course_id,
            page_size=request.page_size,
            page_token=request.page_token,
            current_user_id=current_user_id,
        )
        return pb.ListCourseReviewsResponse(
            reviews=[_to_pb_review(r) for r in reviews],
            average_rating=avg_rating,
            total_reviews=total_count,
            next_page_token=next_token,
        )

    async def toggle_course_review_helpful(
        self,
        request: pb.ToggleCourseReviewHelpfulRequest,
        ctx: RequestContext[
            pb.ToggleCourseReviewHelpfulRequest, pb.ToggleCourseReviewHelpfulResponse
        ],
    ) -> pb.ToggleCourseReviewHelpfulResponse:
        user = require_current_user()
        if not request.review_id:
            raise ConnectError(Code.INVALID_ARGUMENT, "Mã đánh giá không được để trống")
        try:
            (
                is_helpful,
                helpful_count,
            ) = await self.use_case.toggle_course_review_helpful(
                user_id=user.id,
                review_id=request.review_id,
            )
            return pb.ToggleCourseReviewHelpfulResponse(
                review_id=request.review_id,
                is_helpful=is_helpful,
                helpful_count=helpful_count,
            )
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e))
        except Exception as e:
            logger.exception("Failed to toggle course review helpful")
            raise ConnectError(Code.INTERNAL, f"Không thể cập nhật hữu ích: {e!s}")

    def _verify_super_admin(self) -> None:
        user = require_current_user()
        if not user.is_admin:
            raise ConnectError(
                Code.PERMISSION_DENIED,
                "Yêu cầu quyền Quản trị viên hệ thống để thực hiện thao tác này",
            )

    async def list_categories(
        self,
        request: pb.ListCategoriesRequest,
        ctx: RequestContext[pb.ListCategoriesRequest, pb.ListCategoriesResponse],
    ) -> pb.ListCategoriesResponse:
        cats = await self.use_case.list_categories(request.type)
        return pb.ListCategoriesResponse(categories=[_to_pb_category(c) for c in cats])

    async def create_category(
        self,
        request: pb.CreateCategoryRequest,
        ctx: RequestContext[pb.CreateCategoryRequest, pb.CreateCategoryResponse],
    ) -> pb.CreateCategoryResponse:
        self._verify_super_admin()
        cat = await self.use_case.create_category(request.name, request.type)
        return pb.CreateCategoryResponse(category=_to_pb_category(cat))

    async def delete_category(
        self,
        request: pb.DeleteCategoryRequest,
        ctx: RequestContext[pb.DeleteCategoryRequest, pb.DeleteCategoryResponse],
    ) -> pb.DeleteCategoryResponse:
        self._verify_super_admin()
        success = await self.use_case.delete_category(request.id)
        if not success:
            raise ConnectError(Code.NOT_FOUND, f"Category {request.id} not found")
        return pb.DeleteCategoryResponse(success=True)

    async def delete_course(
        self,
        request: pb.DeleteCourseRequest,
        ctx: RequestContext[pb.DeleteCourseRequest, pb.DeleteCourseResponse],
    ) -> pb.DeleteCourseResponse:
        user = self._verify_instructor_permission()
        try:
            success = await self.use_case.delete_course(
                course_id=request.id, current_user=user
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        if not success:
            raise ConnectError(Code.NOT_FOUND, f"Khóa học {request.id} không tồn tại.")
        return pb.DeleteCourseResponse(success=True)

    async def update_week_module(
        self,
        request: pb.UpdateWeekModuleRequest,
        ctx: RequestContext[pb.UpdateWeekModuleRequest, pb.UpdateWeekModuleResponse],
    ) -> pb.UpdateWeekModuleResponse:
        user = require_current_user()
        try:
            wm = await self.use_case.update_week_module(
                module_id=request.id,
                course_id=request.course_id,
                title=request.title,
                summary=request.summary,
                current_user=user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        if not wm:
            raise ConnectError(Code.NOT_FOUND, f"Module {request.id} không tồn tại.")
        return pb.UpdateWeekModuleResponse(week_module=_to_pb_week_module(wm))

    async def delete_week_module(
        self,
        request: pb.DeleteWeekModuleRequest,
        ctx: RequestContext[pb.DeleteWeekModuleRequest, pb.DeleteWeekModuleResponse],
    ) -> pb.DeleteWeekModuleResponse:
        user = require_current_user()
        try:
            success = await self.use_case.delete_week_module(
                module_id=request.id, course_id=request.course_id, current_user=user
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        if not success:
            raise ConnectError(Code.NOT_FOUND, f"Module {request.id} không tồn tại.")
        return pb.DeleteWeekModuleResponse(success=True)

    async def update_lesson(
        self,
        request: pb.UpdateLessonRequest,
        ctx: RequestContext[pb.UpdateLessonRequest, pb.UpdateLessonResponse],
    ) -> pb.UpdateLessonResponse:
        user = require_current_user()
        try:
            lesson = await self.use_case.update_lesson(
                lesson_id=request.id,
                course_id=request.course_id,
                week_module_id=request.week_module_id,
                title=request.title,
                estimated_minutes=request.estimated_minutes,
                current_user=user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        if not lesson:
            raise ConnectError(Code.NOT_FOUND, f"Bài học {request.id} không tồn tại.")
        return pb.UpdateLessonResponse(lesson=_to_pb_lesson(lesson))

    async def delete_lesson(
        self,
        request: pb.DeleteLessonRequest,
        ctx: RequestContext[pb.DeleteLessonRequest, pb.DeleteLessonResponse],
    ) -> pb.DeleteLessonResponse:
        user = require_current_user()
        try:
            success = await self.use_case.delete_lesson(
                lesson_id=request.id, course_id=request.course_id, current_user=user
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        if not success:
            raise ConnectError(Code.NOT_FOUND, f"Bài học {request.id} không tồn tại.")
        return pb.DeleteLessonResponse(success=True)

    async def update_learning_item(
        self,
        request: pb.UpdateLearningItemRequest,
        ctx: RequestContext[
            pb.UpdateLearningItemRequest, pb.UpdateLearningItemResponse
        ],
    ) -> pb.UpdateLearningItemResponse:
        user = require_current_user()
        try:
            item, pending_revision = await self.use_case.update_learning_item(
                item_id=request.id,
                course_id=request.course_id,
                lesson_id=request.lesson_id,
                title=request.title,
                item_type=int(request.type),
                estimated_minutes=request.estimated_minutes,
                video_url=request.video_url,
                reading_markdown=request.reading_markdown,
                subtitle_tracks=[
                    _from_pb_subtitle_track(t) for t in request.subtitle_tracks
                ],
                in_video_quizzes=list(request.in_video_quizzes),
                starter_code=request.starter_code,
                test_cases_json=request.test_cases_json,
                language=request.language,
                rubric_criteria_json=request.rubric_criteria_json,
                quiz_matrix_id=request.quiz_matrix_id,
                essay_grading_mode=(
                    _parse_pb_essay_grading_mode(request.essay_grading_mode)
                    if request.essay_grading_mode != pb.EssayGradingMode.UNSPECIFIED
                    else None
                ),
                required_peer_reviews=request.required_peer_reviews or None,
                cold_start_hours=request.cold_start_hours or None,
                essay_max_attempts=request.essay_max_attempts or None,
                current_user=user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e

        if not item:
            raise ConnectError(
                Code.NOT_FOUND, f"Vật liệu học tập {request.id} không tồn tại."
            )
        return pb.UpdateLearningItemResponse(
            item=_to_pb_learning_item(item, include_sensitive_answers=True),
            is_pending_review=pending_revision is not None,
            pending_revision=_to_pb_item_revision(pending_revision)
            if pending_revision is not None
            else None,
        )

    async def delete_learning_item(
        self,
        request: pb.DeleteLearningItemRequest,
        ctx: RequestContext[
            pb.DeleteLearningItemRequest, pb.DeleteLearningItemResponse
        ],
    ) -> pb.DeleteLearningItemResponse:
        user = require_current_user()
        try:
            success = await self.use_case.delete_learning_item(
                item_id=request.id, course_id=request.course_id, current_user=user
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        if not success:
            raise ConnectError(
                Code.NOT_FOUND, f"Vật liệu học tập {request.id} không tồn tại."
            )
        return pb.DeleteLearningItemResponse(success=True)

    async def create_course_announcement(
        self,
        request: pb.CreateCourseAnnouncementRequest,
        ctx: RequestContext[
            pb.CreateCourseAnnouncementRequest, pb.CreateCourseAnnouncementResponse
        ],
    ) -> pb.CreateCourseAnnouncementResponse:
        user = self._verify_instructor_permission()
        author_name = user.full_name or (
            user.email.split("@")[0] if user.email else user.id
        )
        ann = await self.use_case.create_course_announcement(
            course_id=request.course_id,
            author_id=user.id,
            author_name=author_name,
            title=request.title,
            content=request.content,
            current_user=user,
        )
        return pb.CreateCourseAnnouncementResponse(
            announcement=pb.CourseAnnouncement(
                id=ann.id,
                course_id=ann.course_id,
                author_id=ann.author_id,
                author_name=ann.author_name,
                title=ann.title,
                content=ann.content,
                created_at=ann.created_at,
            )
        )

    async def list_course_announcements(
        self,
        request: pb.ListCourseAnnouncementsRequest,
        ctx: RequestContext[
            pb.ListCourseAnnouncementsRequest, pb.ListCourseAnnouncementsResponse
        ],
    ) -> pb.ListCourseAnnouncementsResponse:
        announcements = await self.use_case.list_course_announcements(
            course_id=request.course_id
        )
        return pb.ListCourseAnnouncementsResponse(
            announcements=[
                pb.CourseAnnouncement(
                    id=a.id,
                    course_id=a.course_id,
                    author_id=a.author_id,
                    author_name=a.author_name,
                    title=a.title,
                    content=a.content,
                    created_at=a.created_at,
                )
                for a in announcements
            ]
        )

    async def send_student_reminder(
        self,
        request: pb.SendStudentReminderRequest,
        ctx: RequestContext[
            pb.SendStudentReminderRequest, pb.SendStudentReminderResponse
        ],
    ) -> pb.SendStudentReminderResponse:
        user = self._verify_instructor_permission()
        course_id = request.course_id.strip() if request.course_id else ""
        if not course_id:
            raise ConnectError(Code.INVALID_ARGUMENT, "Mã khóa học không được để trống")
        if not request.title or not request.title.strip():
            raise ConnectError(
                Code.INVALID_ARGUMENT, "Tiêu đề thông báo không được để trống"
            )
        if not request.content or not request.content.strip():
            raise ConnectError(
                Code.INVALID_ARGUMENT, "Nội dung thông báo không được để trống"
            )
        try:
            sent_count, sent_ids = await self.use_case.send_student_reminder(
                course_id=course_id,
                student_ids=list(request.student_ids),
                title=request.title.strip(),
                content=request.content.strip(),
                current_user=user,
            )
            return pb.SendStudentReminderResponse(
                sent_count=sent_count,
                success=True,
                sent_student_ids=sent_ids,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e))
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e))

    async def list_student_reminders(
        self,
        request: pb.ListStudentRemindersRequest,
        ctx: RequestContext[
            pb.ListStudentRemindersRequest, pb.ListStudentRemindersResponse
        ],
    ) -> pb.ListStudentRemindersResponse:
        user = self._verify_instructor_permission()
        course_id = request.course_id.strip() if request.course_id else ""
        if not course_id:
            raise ConnectError(Code.INVALID_ARGUMENT, "Mã khóa học không được để trống")
        try:
            logs = await self.use_case.list_student_reminders(
                course_id=course_id,
                current_user=user,
            )
            return pb.ListStudentRemindersResponse(
                reminders=[
                    pb.StudentReminderLog(
                        id=log.id,
                        course_id=log.course_id,
                        sender_id=log.sender_id,
                        sender_name=log.sender_name,
                        title=log.title,
                        content=log.content,
                        recipient_ids=log.recipient_ids,
                        recipient_names=log.recipient_names,
                        recipient_count=log.recipient_count,
                        created_at=log.created_at,
                    )
                    for log in logs
                ]
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e))
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e))

    async def get_instructor_activity_timeline(
        self,
        request: pb.GetInstructorActivityTimelineRequest,
        ctx: RequestContext[
            pb.GetInstructorActivityTimelineRequest,
            pb.GetInstructorActivityTimelineResponse,
        ],
    ) -> pb.GetInstructorActivityTimelineResponse:
        user = self._verify_instructor_permission()
        try:
            res = await self.use_case.get_instructor_activity_timeline(
                course_id=request.course_id,
                date_range=request.date_range or "7d",
                start_date=request.start_date,
                end_date=request.end_date,
                learner_filter=request.learner_filter or "all",
                current_user=user,
            )
            return pb.GetInstructorActivityTimelineResponse(
                timeline=[
                    pb.ActivityDataPoint(
                        timestamp=p.timestamp,
                        label=p.label,
                        active_learners=p.active_learners,
                        completed_items=p.completed_items,
                        in_progress=p.in_progress,
                    )
                    for p in res.timeline
                ],
                heatmap=[
                    pb.HeatmapCell(
                        day=h.day,
                        time_slot=h.time_slot,
                        count=h.count,
                        is_peak=h.is_peak,
                    )
                    for h in res.heatmap
                ],
                total_active_in_period=res.total_active_in_period,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e

    async def get_instructor_analytics(
        self,
        request: pb.GetInstructorAnalyticsRequest,
        ctx: RequestContext[
            pb.GetInstructorAnalyticsRequest, pb.GetInstructorAnalyticsResponse
        ],
    ) -> pb.GetInstructorAnalyticsResponse:
        user = self._verify_instructor_permission()
        analytics = await self.use_case.get_instructor_analytics(
            course_id=request.course_id, current_user=user
        )
        return pb.GetInstructorAnalyticsResponse(
            analytics=pb.InstructorAnalytics(
                course_id=analytics.course_id,
                total_enrolled_students=analytics.total_enrolled_students,
                average_completion_rate=analytics.average_completion_rate,
                average_rating=analytics.average_rating,
                review_count=analytics.review_count,
                paid_students_count=analytics.paid_students_count,
                audit_students_count=analytics.audit_students_count,
                total_learning_hours=analytics.total_learning_hours,
                course_average_quiz_score=analytics.course_average_quiz_score,
                paid_learning_hours=analytics.paid_learning_hours,
                audit_learning_hours=analytics.audit_learning_hours,
                students=[
                    pb.EnrolledStudent(
                        user_id=s.user_id,
                        user_name=s.user_name,
                        user_email=s.user_email,
                        progress_percent=s.progress_percent,
                        enrolled_at=s.enrolled_at,
                        enrollment_type=s.enrollment_type,
                        total_time_spent_seconds=s.total_time_spent_seconds,
                        last_accessed_at=s.last_accessed_at,
                        last_accessed_item_title=s.last_accessed_item_title,
                        average_quiz_score=s.average_quiz_score,
                        quiz_attempts_count=s.quiz_attempts_count,
                        is_in_cooldown=s.is_in_cooldown,
                        cooldown_until=s.cooldown_until,
                        peer_review_duty_status=s.peer_review_duty_status,
                        completed_items_count=s.completed_items_count,
                        total_course_items=s.total_course_items,
                        daily_activities=[
                            pb.StudentDailyActivity(
                                study_date=d.study_date,
                                total_seconds=d.total_seconds,
                                is_streak_qualified=d.is_streak_qualified,
                            )
                            for d in s.daily_activities
                        ],
                        current_streak=s.current_streak,
                        longest_streak=s.longest_streak,
                        is_peer_review_overdue=s.is_peer_review_overdue,
                        has_certificate=s.has_certificate,
                        certificate_id=s.certificate_id,
                        certificate_issued_at=s.certificate_issued_at,
                    )
                    for s in analytics.students
                ],
            )
        )

    async def reorder_week_modules(
        self,
        request: pb.ReorderWeekModulesRequest,
        ctx: RequestContext[
            pb.ReorderWeekModulesRequest, pb.ReorderWeekModulesResponse
        ],
    ) -> pb.ReorderWeekModulesResponse:
        user = require_current_user()
        try:
            success = await self.use_case.reorder_week_modules(
                course_id=request.course_id,
                ordered_week_module_ids=list(request.ordered_week_module_ids),
                current_user=user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        return pb.ReorderWeekModulesResponse(success=success)

    async def reorder_lessons(
        self,
        request: pb.ReorderLessonsRequest,
        ctx: RequestContext[pb.ReorderLessonsRequest, pb.ReorderLessonsResponse],
    ) -> pb.ReorderLessonsResponse:
        user = require_current_user()
        try:
            success = await self.use_case.reorder_lessons(
                course_id=request.course_id,
                week_module_id=request.week_module_id,
                ordered_lesson_ids=list(request.ordered_lesson_ids),
                current_user=user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        return pb.ReorderLessonsResponse(success=success)

    async def reorder_learning_items(
        self,
        request: pb.ReorderLearningItemsRequest,
        ctx: RequestContext[
            pb.ReorderLearningItemsRequest, pb.ReorderLearningItemsResponse
        ],
    ) -> pb.ReorderLearningItemsResponse:
        user = require_current_user()
        try:
            success = await self.use_case.reorder_learning_items(
                course_id=request.course_id,
                lesson_id=request.lesson_id,
                ordered_item_ids=list(request.ordered_item_ids),
                current_user=user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        return pb.ReorderLearningItemsResponse(success=success)

    async def generate_upload_url(
        self,
        request: pb.GenerateUploadUrlRequest,
        ctx: RequestContext[pb.GenerateUploadUrlRequest, pb.GenerateUploadUrlResponse],
    ) -> pb.GenerateUploadUrlResponse:
        self._verify_instructor_permission()
        upload_url, file_url, object_key = await self.use_case.generate_upload_url(
            filename=request.filename,
            content_type=request.content_type,
            folder=request.folder or "videos",
        )
        return pb.GenerateUploadUrlResponse(
            upload_url=upload_url, file_url=file_url, object_key=object_key
        )

    async def upload_media_file(
        self,
        request: pb.UploadMediaFileRequest,
        ctx: RequestContext[pb.UploadMediaFileRequest, pb.UploadMediaFileResponse],
    ) -> pb.UploadMediaFileResponse:
        self._verify_instructor_permission()
        try:
            file_url, object_key = await self.use_case.upload_media_file(
                filename=request.filename,
                content_type=request.content_type,
                file_bytes=request.file_bytes,
                folder=request.folder or "videos",
            )
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        return pb.UploadMediaFileResponse(file_url=file_url, object_key=object_key)

    async def import_document_to_markdown(
        self,
        request: pb.ImportDocumentToMarkdownRequest,
        ctx: RequestContext[
            pb.ImportDocumentToMarkdownRequest,
            pb.ImportDocumentToMarkdownResponse,
        ],
    ) -> pb.ImportDocumentToMarkdownResponse:
        user = self._verify_instructor_permission()
        try:
            result = await self.use_case.import_document_to_markdown(
                course_id=request.course_id,
                filename=request.filename or "document",
                file_bytes=bytes(request.file_bytes),
                current_user=user,
            )
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except LookupError as e:
            raise ConnectError(Code.NOT_FOUND, str(e)) from e
        except TimeoutError as e:
            raise ConnectError(Code.DEADLINE_EXCEEDED, str(e)) from e

        return pb.ImportDocumentToMarkdownResponse(
            markdown=result.markdown,
            warnings=list(result.warnings),
            stats=pb.DocumentImportStats(
                detected_format=result.stats.detected_format,
                page_count=result.stats.page_count,
                word_count=result.stats.word_count,
                char_count=result.stats.char_count,
                skipped_images=result.stats.skipped_images,
                skipped_scan_pages=result.stats.skipped_scan_pages,
            ),
        )

    async def start_subtitle_generation(
        self,
        request: pb.StartSubtitleGenerationRequest,
        ctx: RequestContext[
            pb.StartSubtitleGenerationRequest, pb.StartSubtitleGenerationResponse
        ],
    ) -> pb.StartSubtitleGenerationResponse:
        user = require_current_user()
        try:
            job = await self.use_case.start_subtitle_generation(
                course_id=request.course_id,
                video_url=request.video_url,
                language=request.language,
                lesson_title=request.lesson_title,
                is_default=bool(request.is_default),
                current_user=user,
            )
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except LookupError as e:
            raise ConnectError(Code.NOT_FOUND, str(e)) from e
        return pb.StartSubtitleGenerationResponse(
            job_id=job.job_id,
            status=_to_pb_subtitle_job_status(job.status),
        )

    async def start_subtitle_translation(
        self,
        request: pb.StartSubtitleTranslationRequest,
        ctx: RequestContext[
            pb.StartSubtitleTranslationRequest, pb.StartSubtitleTranslationResponse
        ],
    ) -> pb.StartSubtitleTranslationResponse:
        user = require_current_user()
        try:
            job = await self.use_case.start_subtitle_translation(
                course_id=request.course_id,
                source_vtt_url=request.source_vtt_url,
                source_language=request.source_language,
                target_language=request.target_language,
                lesson_title=request.lesson_title,
                source_version=int(request.source_version or 1),
                current_user=user,
            )
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except LookupError as e:
            raise ConnectError(Code.NOT_FOUND, str(e)) from e
        return pb.StartSubtitleTranslationResponse(
            job_id=job.job_id,
            status=_to_pb_subtitle_job_status(job.status),
        )

    async def get_subtitle_job_status(
        self,
        request: pb.GetSubtitleJobStatusRequest,
        ctx: RequestContext[
            pb.GetSubtitleJobStatusRequest, pb.GetSubtitleJobStatusResponse
        ],
    ) -> pb.GetSubtitleJobStatusResponse:
        user = require_current_user()
        try:
            job = await self.use_case.get_subtitle_job_status(
                job_id=request.job_id,
                current_user=user,
            )
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except LookupError as e:
            raise ConnectError(Code.NOT_FOUND, str(e)) from e
        return pb.GetSubtitleJobStatusResponse(
            job_id=job.job_id,
            status=_to_pb_subtitle_job_status(job.status),
            progress_percent=int(job.progress_percent),
            status_message=job.status_message,
            track=_to_pb_subtitle_track(job.track) if job.track is not None else None,
            preview_cues=[
                pb.SubtitleCue(
                    start_seconds=c.start_seconds,
                    end_seconds=c.end_seconds,
                    text=c.text,
                )
                for c in job.preview_cues
            ],
            warnings=list(job.warnings),
            error_message=job.error_message,
        )

    async def save_verified_subtitle_cues(
        self,
        request: pb.SaveVerifiedSubtitleCuesRequest,
        ctx: RequestContext[
            pb.SaveVerifiedSubtitleCuesRequest, pb.SaveVerifiedSubtitleCuesResponse
        ],
    ) -> pb.SaveVerifiedSubtitleCuesResponse:
        user = require_current_user()
        try:
            cues = [
                TranscriptSegment(
                    start_seconds=float(c.start_seconds),
                    end_seconds=float(c.end_seconds),
                    text=str(c.text),
                )
                for c in request.cues
            ]
            track = await self.use_case.save_verified_subtitle_cues(
                course_id=request.course_id,
                language=request.language,
                label=request.label,
                source=_from_pb_subtitle_source(request.source),
                is_default=bool(request.is_default),
                is_visible=bool(request.is_visible),
                current_content_version=int(request.current_content_version or 1),
                source_version=int(request.source_version)
                if request.source_version > 0
                else None,
                cues=cues,
                current_user=user,
            )
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except LookupError as e:
            raise ConnectError(Code.NOT_FOUND, str(e)) from e
        return pb.SaveVerifiedSubtitleCuesResponse(track=_to_pb_subtitle_track(track))

    async def export_course_to_scorm(
        self,
        request: pb.ExportCourseToScormRequest,
        ctx: RequestContext[
            pb.ExportCourseToScormRequest, pb.ExportCourseToScormResponse
        ],
    ) -> pb.ExportCourseToScormResponse:
        user = require_current_user()
        download_url, object_key = await self.use_case.export_course_to_scorm(
            course_id=request.course_id,
            current_user=user,
        )
        return pb.ExportCourseToScormResponse(
            download_url=download_url, object_key=object_key
        )

    async def parse_scorm_package(
        self,
        request: pb.ParseScormPackageRequest,
        ctx: RequestContext[pb.ParseScormPackageRequest, pb.ParseScormPackageResponse],
    ) -> pb.ParseScormPackageResponse:
        self._verify_instructor_permission()
        (
            course_preview,
            is_single_item,
            single_item_preview,
        ) = await self.use_case.parse_scorm_package(
            scorm_object_key=request.scorm_object_key,
        )

        # We need to map Course and LearningItem entities to protobuf messages
        # Let's write a helper mapping or just call pb messages constructor
        # Since _map_course_to_pb is already helper inside catalog_handler, let's check if it exists!
        # Yes, catalog_handler.py usually has a mapper. Let's see if we have mapper methods.
        # Let's inspect.
        pb_course = (
            _to_pb_course(course_preview, include_sensitive_answers=True)
            if course_preview
            else None
        )
        pb_item = (
            _to_pb_learning_item(single_item_preview, include_sensitive_answers=True)
            if single_item_preview
            else None
        )

        return pb.ParseScormPackageResponse(
            course_preview=pb_course,
            is_single_item=is_single_item,
            single_item_preview=pb_item,
        )

    async def import_course_from_scorm(
        self,
        request: pb.ImportCourseFromScormRequest,
        ctx: RequestContext[
            pb.ImportCourseFromScormRequest, pb.ImportCourseFromScormResponse
        ],
    ) -> pb.ImportCourseFromScormResponse:
        user = require_current_user()
        try:
            course_res, item_res = await self.use_case.import_course_from_scorm(
                scorm_object_key=request.scorm_object_key,
                course_id=request.course_id,
                current_user=user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e
        pb_course = (
            _to_pb_course(course_res, include_sensitive_answers=True)
            if course_res
            else None
        )
        pb_item = (
            _to_pb_learning_item(item_res, include_sensitive_answers=True)
            if item_res
            else None
        )

        return pb.ImportCourseFromScormResponse(
            course=pb_course,
            imported_item=pb_item,
        )

    async def add_course_collaborator(
        self,
        request: pb.AddCourseCollaboratorRequest,
        ctx: RequestContext[
            pb.AddCourseCollaboratorRequest,
            pb.AddCourseCollaboratorResponse,
        ],
    ) -> pb.AddCourseCollaboratorResponse:
        user = require_current_user()
        try:
            res = await self.use_case.add_course_collaborator(
                course_id=request.course_id.strip(),
                email=request.email.strip(),
                role=request.role.strip(),
                current_user=user,
            )
            c = res["collaborator"]
            detail = pb.CourseCollaboratorDetail(
                collaborator_id=c["collaborator_id"],
                user_id=c["user_id"],
                email=c["email"],
                full_name=c["full_name"],
                avatar_url=c["avatar_url"],
                role=c["role"],
                added_at=c["added_at"],
            )
            return pb.AddCourseCollaboratorResponse(
                collaborator=detail,
                co_instructor_ids=res["co_instructor_ids"],
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e))
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e))

    async def list_course_collaborators(
        self,
        request: pb.ListCourseCollaboratorsRequest,
        ctx: RequestContext[
            pb.ListCourseCollaboratorsRequest,
            pb.ListCourseCollaboratorsResponse,
        ],
    ) -> pb.ListCourseCollaboratorsResponse:
        user = require_current_user()
        try:
            collabs = await self.use_case.list_course_collaborators(
                course_id=request.course_id.strip(), current_user=user
            )
            pb_collabs = [
                pb.CourseCollaboratorDetail(
                    collaborator_id=c["collaborator_id"],
                    user_id=c["user_id"],
                    email=c["email"],
                    full_name=c["full_name"],
                    avatar_url=c["avatar_url"],
                    role=c["role"],
                    added_at=c["added_at"],
                )
                for c in collabs
            ]
            return pb.ListCourseCollaboratorsResponse(collaborators=pb_collabs)
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e))
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e))

    async def remove_course_collaborator(
        self,
        request: pb.RemoveCourseCollaboratorRequest,
        ctx: RequestContext[
            pb.RemoveCourseCollaboratorRequest,
            pb.RemoveCourseCollaboratorResponse,
        ],
    ) -> pb.RemoveCourseCollaboratorResponse:
        user = require_current_user()
        try:
            res = await self.use_case.remove_course_collaborator(
                course_id=request.course_id.strip(),
                user_id=request.user_id.strip(),
                current_user=user,
            )
            return pb.RemoveCourseCollaboratorResponse(
                success=res["success"],
                co_instructor_ids=res["co_instructor_ids"],
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e))
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e))

    async def list_course_audit_logs(
        self,
        request: pb.ListCourseAuditLogsRequest,
        ctx: RequestContext[
            pb.ListCourseAuditLogsRequest,
            pb.ListCourseAuditLogsResponse,
        ],
    ) -> pb.ListCourseAuditLogsResponse:
        user = require_current_user()
        try:
            logs = await self.use_case.list_course_audit_logs(
                course_id=request.course_id.strip(), current_user=user
            )
            pb_logs = []
            for item in logs:
                action_str = item.get("action", "")
                action_enum = pb.CourseAuditAction.UNSPECIFIED
                if "JOINED" in action_str:
                    action_enum = pb.CourseAuditAction.COLLABORATOR_JOINED
                elif "ADDED" in action_str:
                    action_enum = pb.CourseAuditAction.COLLABORATOR_ADDED
                elif "REMOVED" in action_str:
                    action_enum = pb.CourseAuditAction.COLLABORATOR_REMOVED
                elif "ROLE" in action_str:
                    action_enum = pb.CourseAuditAction.ROLE_CHANGED

                pb_logs.append(
                    pb.CourseAuditLog(
                        id=item.get("id", ""),
                        course_id=item.get("course_id", ""),
                        actor_id=item.get("actor_id", ""),
                        actor_name=item.get("actor_name", ""),
                        target_user_id=item.get("target_user_id", ""),
                        target_user_name=item.get("target_user_name", ""),
                        action=action_enum,
                        details=item.get("details", ""),
                        created_at=item.get("created_at", ""),
                    )
                )
            return pb.ListCourseAuditLogsResponse(logs=pb_logs)
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e))
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e))

    async def get_course_gradebook(
        self,
        request: pb.GetCourseGradebookRequest,
        ctx: RequestContext[
            pb.GetCourseGradebookRequest, pb.GetCourseGradebookResponse
        ],
    ) -> pb.GetCourseGradebookResponse:
        current_user = require_current_user()
        try:
            course = await self.use_case.get_course_detail(request.course_id)
            if not course:
                raise ValueError(f"Khóa học {request.course_id} không tồn tại.")
            user_ctx = CurrentUserContext(
                id=current_user.id, role=current_user.role, email=current_user.email
            )
            enforce_course_ownership(
                course=course,
                user=user_ctx,
                required_permission=CoursePermission.GRADE_ASSESSMENTS,
                action_name="truy cập Sổ điểm (Course Gradebook)",
            )
            from src.modules.assessment.application import AssessmentUseCase
            from src.modules.assessment.domain import (
                DEFAULT_PASSING_THRESHOLD_PERCENT,
                GRADEBOOK_CELL_STATUS_GRADED,
                GRADEBOOK_CELL_STATUS_NOT_SUBMITTED,
                GRADEBOOK_CELL_STATUS_PENDING_GRADE,
                GRADEBOOK_DEFAULT_PAGE_SIZE,
            )

            assessment_usecase = AssessmentUseCase()
            res = await assessment_usecase.get_course_gradebook(
                course_id=course.id,
                search_query=request.search_query,
                status_filter=request.status_filter,
                page_size=request.page_size or GRADEBOOK_DEFAULT_PAGE_SIZE,
                page_token=request.page_token,
                sort_by=request.sort_by,
                sort_order=request.sort_order,
                current_user=current_user,
            )
            cell_status_map = {
                GRADEBOOK_CELL_STATUS_NOT_SUBMITTED: (
                    pb.GradebookCellStatus.NOT_SUBMITTED
                ),
                GRADEBOOK_CELL_STATUS_PENDING_GRADE: (
                    pb.GradebookCellStatus.PENDING_GRADE
                ),
                GRADEBOOK_CELL_STATUS_GRADED: pb.GradebookCellStatus.GRADED,
            }
            columns = [
                pb.GradebookColumn(
                    item_id=c["item_id"],
                    item_title=c["item_title"],
                    item_type=c["item_type"],
                    weight=float(c["weight"]),
                    max_score=float(c["max_score"]),
                    passing_threshold=float(
                        c.get("passing_threshold", DEFAULT_PASSING_THRESHOLD_PERCENT)
                    ),
                    submitted_count=int(c.get("submitted_count", 0)),
                    average_score=float(c.get("average_score", 0.0)),
                    week_number=int(c.get("week_number", 0)),
                    week_title=str(c.get("week_title", "")),
                    lesson_title=str(c.get("lesson_title", "")),
                )
                for c in res.get("columns", [])
            ]
            rows = [
                pb.GradebookStudentRow(
                    user_id=r["user_id"],
                    full_name=r["full_name"],
                    email=r["email"],
                    avatar_url=r["avatar_url"],
                    enrollment_status=r["enrollment_status"],
                    final_weighted_grade=float(r["final_weighted_grade"]),
                    is_course_completed=r["is_course_completed"],
                    passed_items_count=int(r.get("passed_items_count", 0)),
                    total_graded_items=int(r.get("total_graded_items", len(columns))),
                    cells=[
                        pb.GradebookCell(
                            item_id=cell["item_id"],
                            status=cell_status_map.get(
                                cell.get("status", GRADEBOOK_CELL_STATUS_NOT_SUBMITTED),
                                pb.GradebookCellStatus.NOT_SUBMITTED,
                            ),
                            score=float(cell["score"]),
                            is_passed=cell["is_passed"],
                            provenance=cell["provenance"],
                            graded_at=cell.get("graded_at", ""),
                            submission_id=cell.get("submission_id", ""),
                        )
                        for cell in r.get("cells", [])
                    ],
                )
                for r in res.get("rows", [])
            ]
            summary_data = res.get("summary") or {}
            summary = pb.GradebookSummary(
                total_enrolled=int(summary_data.get("total_enrolled", 0)),
                completed_count=int(summary_data.get("completed_count", 0)),
                completion_rate=float(summary_data.get("completion_rate", 0.0)),
                class_average_grade=float(summary_data.get("class_average_grade", 0.0)),
                active_average_grade=float(
                    summary_data.get("active_average_grade", 0.0)
                ),
                active_graded_students=int(
                    summary_data.get("active_graded_students", 0)
                ),
            )
            return pb.GetCourseGradebookResponse(
                course_id=res.get("course_id", course.id),
                course_title=res.get("course_title", course.title),
                columns=columns,
                rows=rows,
                total_students=res.get("total_students", len(rows)),
                next_page_token=res.get("next_page_token", ""),
                summary=summary,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e

    async def get_instructor_action_tasks(
        self,
        request: pb.GetInstructorActionTasksRequest,
        ctx: RequestContext[
            pb.GetInstructorActionTasksRequest, pb.GetInstructorActionTasksResponse
        ],
    ) -> pb.GetInstructorActionTasksResponse:
        current_user = require_current_user()
        try:
            course = await self.use_case.get_course_detail(request.course_id)
            if not course:
                raise ValueError(f"Khóa học {request.course_id} không tồn tại.")
            user_ctx = CurrentUserContext(
                id=current_user.id, role=current_user.role, email=current_user.email
            )
            enforce_course_ownership(
                course=course,
                user=user_ctx,
                required_permission=CoursePermission.GRADE_ASSESSMENTS,
                action_name="xem việc cần xử lý",
            )
            from src.modules.assessment.application import AssessmentUseCase

            assessment_usecase = AssessmentUseCase()
            res = await assessment_usecase.get_instructor_action_tasks(
                course_id=course.id,
                current_user=current_user,
            )
            tasks = [
                pb.InstructorActionTask(
                    id=t["id"],
                    type=t["type"],
                    title=t["title"],
                    lesson_title=t["lesson_title"],
                    student_name=t["student_name"],
                    course_title=t["course_title"],
                    time_ago=t["time_ago"],
                    action_text=t["action_text"],
                    action_url=t["action_url"],
                    course_id=t["course_id"],
                    priority=t["priority"],
                    created_at=t["created_at"],
                )
                for t in res.get("tasks", [])
            ]
            appeals_count = sum(
                1 for t in res.get("tasks", []) if t["type"] == "APPEAL"
            )
            grading_count = sum(
                1 for t in res.get("tasks", []) if t["type"] == "OVERDUE_GRADING"
            )
            return pb.GetInstructorActionTasksResponse(
                tasks=tasks,
                pending_grading_count=grading_count,
                pending_appeals_count=appeals_count,
                pending_qa_count=0,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e

    async def get_admin_catalog_stats(
        self,
        request: pb.GetAdminCatalogStatsRequest,
        ctx: RequestContext[
            pb.GetAdminCatalogStatsRequest, pb.GetAdminCatalogStatsResponse
        ],
    ) -> pb.GetAdminCatalogStatsResponse:
        current_user = require_current_user()
        try:
            stats = await self.use_case.get_admin_catalog_stats(
                current_user=current_user
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e

        return pb.GetAdminCatalogStatsResponse(
            total_courses=stats.total_courses,
            published_courses=stats.published_courses,
            pending_review_courses=stats.pending_review_courses,
            draft_courses=stats.draft_courses,
            rejected_courses=stats.rejected_courses,
            category_count=stats.category_count,
            total_reviews=stats.total_reviews,
            average_rating=stats.average_rating,
            rating_distribution=list(stats.rating_distribution),
            low_reviews=[
                pb.AdminLowReviewAlert(
                    review_id=r.review_id,
                    course_id=r.course_id,
                    course_title=r.course_title,
                    user_name=r.user_name,
                    rating_stars=r.rating_stars,
                    comment_text=r.comment_text,
                    created_at=r.created_at,
                )
                for r in stats.low_reviews
            ],
            low_review_total=stats.low_review_total,
            pending_item_revisions=stats.pending_item_revisions,
        )

    async def get_admin_catalog_trend(
        self,
        request: pb.GetAdminCatalogTrendRequest,
        ctx: RequestContext[
            pb.GetAdminCatalogTrendRequest, pb.GetAdminCatalogTrendResponse
        ],
    ) -> pb.GetAdminCatalogTrendResponse:
        current_user = require_current_user()
        try:
            points = await self.use_case.get_admin_catalog_trend(
                current_user=current_user, days=request.days
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        return pb.GetAdminCatalogTrendResponse(
            points=[
                pb.AdminCatalogTrendPoint(
                    date=p.date,
                    review_count=p.review_count,
                    average_rating=p.average_rating,
                )
                for p in points
            ]
        )

    async def list_admin_course_metrics(
        self,
        request: pb.ListAdminCourseMetricsRequest,
        ctx: RequestContext[
            pb.ListAdminCourseMetricsRequest, pb.ListAdminCourseMetricsResponse
        ],
    ) -> pb.ListAdminCourseMetricsResponse:
        current_user = require_current_user()
        status_map: dict[pb.CourseStatus, CourseStatus | None] = {
            pb.CourseStatus.UNSPECIFIED: None,
            pb.CourseStatus.DRAFT: CourseStatus.DRAFT,
            pb.CourseStatus.PENDING_REVIEW: CourseStatus.PENDING_REVIEW,
            pb.CourseStatus.PUBLISHED: CourseStatus.PUBLISHED,
            pb.CourseStatus.REJECTED: CourseStatus.REJECTED,
        }
        if request.status not in status_map:
            raise ConnectError(
                Code.INVALID_ARGUMENT,
                "Bộ lọc trạng thái khóa học không hợp lệ.",
            )

        try:
            result = await self.use_case.list_admin_course_metrics(
                current_user=current_user,
                page=request.page,
                page_size=request.page_size,
                search_query=request.search_query,
                status=status_map[request.status],
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e

        return pb.ListAdminCourseMetricsResponse(
            courses=[
                pb.AdminCourseQualityMetric(
                    course_id=m.course_id,
                    title=m.title,
                    partner_name=m.partner_name,
                    status=_to_pb_course_status(m.status),
                    enrolled_count=m.enrolled_count,
                    completed_count=m.completed_count,
                    average_rating=m.average_rating,
                    review_count=m.review_count,
                    revenue=m.revenue,
                )
                for m in result.courses
            ],
            total_count=result.total_count,
            page=result.page,
            page_size=result.page_size,
        )

    async def acknowledge_low_review(
        self,
        request: pb.AcknowledgeLowReviewRequest,
        ctx: RequestContext[
            pb.AcknowledgeLowReviewRequest, pb.AcknowledgeLowReviewResponse
        ],
    ) -> pb.AcknowledgeLowReviewResponse:
        current_user = require_current_user()
        try:
            await self.use_case.acknowledge_low_review(
                current_user=current_user, review_id=request.review_id
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e

        return pb.AcknowledgeLowReviewResponse(
            success=True,
            message="Đã ghi nhận xác nhận đánh giá.",
        )

    async def get_instructor_student_dossier(
        self,
        request: pb.GetInstructorStudentDossierRequest,
        ctx: RequestContext[
            pb.GetInstructorStudentDossierRequest,
            pb.GetInstructorStudentDossierResponse,
        ],
    ) -> pb.GetInstructorStudentDossierResponse:
        user = require_current_user()
        try:
            dossier = await self.use_case.get_instructor_student_dossier(
                course_id=request.course_id,
                student_id=request.student_id,
                current_user=user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e

        return pb.GetInstructorStudentDossierResponse(
            enrolled_at=dossier.enrolled_at,
            furthest_item_title=dossier.furthest_item_title,
            furthest_week_number=dossier.furthest_week_number,
            last_accessed_item_title=dossier.last_accessed_item_title,
            last_accessed_week_number=dossier.last_accessed_week_number,
            final_weighted_grade=dossier.final_weighted_grade,
            is_suspicious_fast_pace=dossier.is_suspicious_fast_pace,
            assessments=[
                pb.StudentAssessmentSummaryItem(
                    item_id=a.item_id,
                    week_number=a.week_number,
                    week_title=a.week_title,
                    item_title=a.item_title,
                    item_type=a.item_type,
                    weight=a.weight,
                    score=a.score,
                    max_score=a.max_score,
                    is_submitted=a.is_submitted,
                    is_passed=a.is_passed,
                    attempts_count=a.attempts_count,
                    provenance=a.provenance,
                    status_note=a.status_note,
                    submitted_at=a.submitted_at,
                )
                for a in dossier.assessments
            ],
            daily_logs=[
                pb.StudentCourseDailyLog(
                    study_date=d.study_date,
                    total_seconds=d.total_seconds,
                    is_streak_qualified=d.is_streak_qualified,
                    items=[
                        pb.StudentDayItemLog(
                            item_id=it.item_id,
                            item_title=it.item_title,
                            item_type=it.item_type,
                            seconds_spent=it.seconds_spent,
                        )
                        for it in d.items
                    ],
                )
                for d in dossier.daily_logs
            ],
        )

    async def get_organization_catalog_stats(
        self,
        request: pb.GetOrganizationCatalogStatsRequest,
        ctx: RequestContext[
            pb.GetOrganizationCatalogStatsRequest,
            pb.GetOrganizationCatalogStatsResponse,
        ],
    ) -> pb.GetOrganizationCatalogStatsResponse:
        current_user = require_current_user()
        try:
            stats = await self.use_case.get_organization_catalog_stats(
                current_user=current_user,
                organization_id=request.organization_id,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except KeyError as e:
            raise ConnectError(Code.NOT_FOUND, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e

        return pb.GetOrganizationCatalogStatsResponse(
            total_courses=stats.total_courses,
            published_courses=stats.published_courses,
            pending_review_courses=stats.pending_review_courses,
            draft_courses=stats.draft_courses,
            rejected_courses=stats.rejected_courses,
            total_reviews=stats.total_reviews,
            average_rating=stats.average_rating,
            pending_item_revisions=stats.pending_item_revisions,
        )

    async def list_organization_course_metrics(
        self,
        request: pb.ListOrganizationCourseMetricsRequest,
        ctx: RequestContext[
            pb.ListOrganizationCourseMetricsRequest,
            pb.ListOrganizationCourseMetricsResponse,
        ],
    ) -> pb.ListOrganizationCourseMetricsResponse:
        current_user = require_current_user()
        status_map: dict[pb.CourseStatus, CourseStatus | None] = {
            pb.CourseStatus.UNSPECIFIED: None,
            pb.CourseStatus.DRAFT: CourseStatus.DRAFT,
            pb.CourseStatus.PENDING_REVIEW: CourseStatus.PENDING_REVIEW,
            pb.CourseStatus.PUBLISHED: CourseStatus.PUBLISHED,
            pb.CourseStatus.REJECTED: CourseStatus.REJECTED,
        }
        if request.status not in status_map:
            raise ConnectError(
                Code.INVALID_ARGUMENT,
                "Bộ lọc trạng thái khóa học không hợp lệ.",
            )

        try:
            result = await self.use_case.list_organization_course_metrics(
                current_user=current_user,
                organization_id=request.organization_id,
                page=request.page,
                page_size=request.page_size,
                search_query=request.search_query,
                status=status_map[request.status],
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except KeyError as e:
            raise ConnectError(Code.NOT_FOUND, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e

        return pb.ListOrganizationCourseMetricsResponse(
            courses=[
                pb.AdminCourseQualityMetric(
                    course_id=m.course_id,
                    title=m.title,
                    partner_name=m.partner_name,
                    status=_to_pb_course_status(m.status),
                    enrolled_count=m.enrolled_count,
                    completed_count=m.completed_count,
                    average_rating=m.average_rating,
                    review_count=m.review_count,
                    revenue=m.revenue,
                )
                for m in result.courses
            ],
            total_count=result.total_count,
            page=result.page,
            page_size=result.page_size,
        )

    async def list_course_item_revisions(
        self,
        request: pb.ListCourseItemRevisionsRequest,
        ctx: RequestContext[
            pb.ListCourseItemRevisionsRequest, pb.ListCourseItemRevisionsResponse
        ],
    ) -> pb.ListCourseItemRevisionsResponse:
        current_user = require_current_user()
        try:
            revisions = await self.use_case.list_course_item_revisions(
                course_id=request.course_id,
                current_user=current_user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e

        return pb.ListCourseItemRevisionsResponse(
            revisions=[_to_pb_item_revision(r) for r in revisions]
        )

    async def cancel_learning_item_revision(
        self,
        request: pb.CancelLearningItemRevisionRequest,
        ctx: RequestContext[
            pb.CancelLearningItemRevisionRequest,
            pb.CancelLearningItemRevisionResponse,
        ],
    ) -> pb.CancelLearningItemRevisionResponse:
        current_user = require_current_user()
        try:
            success = await self.use_case.cancel_learning_item_revision(
                revision_id=request.revision_id,
                course_id=request.course_id,
                current_user=current_user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e

        return pb.CancelLearningItemRevisionResponse(success=success)

    async def list_pending_item_revisions(
        self,
        request: pb.ListPendingItemRevisionsRequest,
        ctx: RequestContext[
            pb.ListPendingItemRevisionsRequest, pb.ListPendingItemRevisionsResponse
        ],
    ) -> pb.ListPendingItemRevisionsResponse:
        current_user = require_current_user()
        try:
            result = await self.use_case.list_pending_item_revisions(
                organization_id=request.organization_id,
                page=request.page,
                page_size=request.page_size,
                current_user=current_user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e

        return pb.ListPendingItemRevisionsResponse(
            revisions=[_to_pb_item_revision(r) for r in result.revisions],
            total_count=result.total_count,
            page=result.page,
            page_size=result.page_size,
        )

    async def review_learning_item_revision(
        self,
        request: pb.ReviewLearningItemRevisionRequest,
        ctx: RequestContext[
            pb.ReviewLearningItemRevisionRequest,
            pb.ReviewLearningItemRevisionResponse,
        ],
    ) -> pb.ReviewLearningItemRevisionResponse:
        current_user = require_current_user()
        try:
            updated = await self.use_case.review_learning_item_revision(
                revision_id=request.revision_id,
                action=request.action,
                rejection_reason=request.rejection_reason,
                current_user=current_user,
            )
        except PermissionError as e:
            raise ConnectError(Code.PERMISSION_DENIED, str(e)) from e
        except ValueError as e:
            raise ConnectError(Code.INVALID_ARGUMENT, str(e)) from e

        return pb.ReviewLearningItemRevisionResponse(
            revision=_to_pb_item_revision(updated)
        )
