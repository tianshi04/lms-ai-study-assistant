from typing import Any

from sqlalchemy import case, func, or_, select, true
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.modules.assessment.domain import (
    PENDING_APPEAL_STATUSES,
    check_peer_submission_pass_eligibility,
)
from src.modules.catalog.domain import ItemType
from src.modules.certificate.domain import (
    APPROVED_FINANCIAL_AID_STATUSES,
    DEFAULT_CERTIFICATE_PASSING_THRESHOLD_PERCENT,
    SPECIALIZATION_COURSE_ID_PREFIX,
    AdminCertificatesPage,
    AdminCertificateStats,
    AdminCertificateSummary,
    AdminCertificateTrendPoint,
    BadgeIssuer,
    CertificateType,
    FinancialAidApplication,
    FinancialAidStatus,
    ICertificateRepository,
    OrganizationCertificateStats,
    VerifiedCertificate,
)
from src.modules.certificate.infrastructure.models import (
    CertificateModel,
    FinancialAidModel,
)
from src.modules.identity.infrastructure.repository import IdentityRepository
from src.shared.domain import TREND_DATE_PREFIX_LEN, escape_like_pattern


class CertificateRepository(ICertificateRepository):
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def _to_financial_aid_entity(
        self, model: FinancialAidModel
    ) -> FinancialAidApplication:
        return FinancialAidApplication(
            id=model.id,
            user_id=model.user_id,
            course_id=model.course_id,
            essay_150_words=model.essay_150_words,
            status=FinancialAidStatus(model.status),
            review_deadline_days_left=model.review_deadline_days_left,
            created_at=model.created_at or "",
            approved_at=model.approved_at,
            expires_at=model.expires_at,
            rejected_at=model.rejected_at,
        )

    async def get_financial_aid(
        self, user_id: str, course_id: str
    ) -> FinancialAidApplication | None:
        stmt = select(FinancialAidModel).where(
            FinancialAidModel.user_id == user_id,
        )
        if course_id:
            stmt = stmt.where(FinancialAidModel.course_id == course_id)
        result = await self._session.execute(stmt)
        model = result.scalars().first()
        if not model:
            return None
        return self._to_financial_aid_entity(model)

    async def list_financial_aids_by_user(
        self, user_id: str, course_id: str = ""
    ) -> list[FinancialAidApplication]:
        stmt = select(FinancialAidModel).where(FinancialAidModel.user_id == user_id)
        if course_id:
            stmt = stmt.where(FinancialAidModel.course_id == course_id)
        result = await self._session.execute(stmt)
        models = result.scalars().all()
        return [self._to_financial_aid_entity(m) for m in models]

    async def list_financial_aids(
        self, course_id: str | None = None, status: str | None = None
    ) -> list[FinancialAidApplication]:
        stmt = select(FinancialAidModel)
        if course_id:
            stmt = stmt.where(FinancialAidModel.course_id == course_id)
        if status:
            stmt = stmt.where(FinancialAidModel.status == status)
        stmt = stmt.order_by(FinancialAidModel.id.desc())

        result = await self._session.execute(stmt)
        models = result.scalars().all()
        return [self._to_financial_aid_entity(m) for m in models]

    async def get_financial_aid_by_id(
        self, application_id: str
    ) -> FinancialAidApplication | None:
        stmt = select(FinancialAidModel).where(FinancialAidModel.id == application_id)
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        if not model:
            return None
        return self._to_financial_aid_entity(model)

    async def save_financial_aid(
        self, app: FinancialAidApplication
    ) -> FinancialAidApplication:
        stmt = select(FinancialAidModel).where(FinancialAidModel.id == app.id)
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()

        if not model:
            model = FinancialAidModel(
                id=app.id,
                user_id=app.user_id,
                course_id=app.course_id,
                essay_150_words=app.essay_150_words,
                status=app.status,
                review_deadline_days_left=app.review_deadline_days_left,
                created_at=app.created_at,
                approved_at=app.approved_at,
                expires_at=app.expires_at,
                rejected_at=app.rejected_at,
            )
            self._session.add(model)
        else:
            model.essay_150_words = app.essay_150_words
            model.status = app.status
            model.review_deadline_days_left = app.review_deadline_days_left
            model.created_at = app.created_at
            model.approved_at = app.approved_at
            model.expires_at = app.expires_at
            model.rejected_at = app.rejected_at

        await self._session.flush()
        return app

    async def get_certificate(
        self, user_id: str, course_id: str
    ) -> VerifiedCertificate | None:
        stmt = select(CertificateModel).where(
            CertificateModel.user_id == user_id,
            CertificateModel.course_id == course_id,
        )
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return self._to_certificate_entity(model) if model else None

    async def get_certificate_by_id(
        self, certificate_id: str
    ) -> VerifiedCertificate | None:
        stmt = select(CertificateModel).where(
            CertificateModel.certificate_id == certificate_id
        )
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()
        return self._to_certificate_entity(model) if model else None

    async def save_certificate(self, cert: VerifiedCertificate) -> VerifiedCertificate:
        stmt = select(CertificateModel).where(
            CertificateModel.certificate_id == cert.certificate_id
        )
        result = await self._session.execute(stmt)
        model = result.scalar_one_or_none()

        is_spec = cert.certificate_type == CertificateType.SPECIALIZATION or bool(
            cert.specialization_id
        )
        db_course_id = (
            f"{SPECIALIZATION_COURSE_ID_PREFIX}{cert.specialization_id}"
            if is_spec and cert.specialization_id
            else (cert.course_id or "")
        )

        if not model:
            try:
                async with self._session.begin_nested():
                    model = CertificateModel(
                        certificate_id=cert.certificate_id,
                        user_id=cert.user_id,
                        course_id=db_course_id,
                        learner_name=cert.learner_name,
                        course_title=cert.course_title,
                        partner_name=cert.partner_name,
                        partner_logo_url=cert.partner_logo_url,
                        issue_date=cert.issue_date,
                        verification_url=cert.verification_url,
                        qr_code_url=cert.qr_code_url,
                        open_badge_jws=cert.open_badge_jws,
                        is_revoked=cert.is_revoked,
                        revoked_reason=cert.revoked_reason,
                        specialization_id=cert.specialization_id,
                        completed_course_titles=list(
                            cert.completed_course_titles or []
                        ),
                        signer_name=cert.signer_name,
                        signer_title=cert.signer_title,
                        signature_image_url=cert.signature_image_url,
                    )
                    self._session.add(model)
                    await self._session.flush()
            except IntegrityError:
                existing = (
                    await self.get_certificate(cert.user_id, db_course_id)
                    if db_course_id
                    else await self.get_certificate_by_id(cert.certificate_id)
                )
                if existing is not None:
                    return existing
                raise
        else:
            model.is_revoked = cert.is_revoked
            model.revoked_reason = cert.revoked_reason
            model.signer_name = cert.signer_name
            model.signer_title = cert.signer_title
            model.signature_image_url = cert.signature_image_url
            if cert.completed_course_titles:
                model.completed_course_titles = list(cert.completed_course_titles)
            await self._session.flush()
        return cert

    @staticmethod
    def _resolve_certificate_type(model: CertificateModel) -> CertificateType:
        if model.specialization_id or (model.course_id or "").startswith(
            SPECIALIZATION_COURSE_ID_PREFIX
        ):
            return CertificateType.SPECIALIZATION
        return CertificateType.COURSE

    def _to_certificate_entity(self, model: CertificateModel) -> VerifiedCertificate:
        cert_type = self._resolve_certificate_type(model)
        is_spec = cert_type == CertificateType.SPECIALIZATION
        raw_course_id = model.course_id or ""
        spec_id = model.specialization_id or (
            raw_course_id.removeprefix(SPECIALIZATION_COURSE_ID_PREFIX)
            if is_spec
            else None
        )
        return VerifiedCertificate(
            certificate_id=model.certificate_id,
            user_id=model.user_id,
            course_id="" if is_spec else raw_course_id,
            learner_name=model.learner_name,
            course_title=model.course_title,
            partner_name=model.partner_name,
            partner_logo_url=model.partner_logo_url,
            issue_date=model.issue_date,
            verification_url=model.verification_url,
            qr_code_url=model.qr_code_url,
            open_badge_jws=model.open_badge_jws,
            is_revoked=model.is_revoked,
            revoked_reason=model.revoked_reason,
            specialization_id=spec_id,
            certificate_type=cert_type,
            completed_course_titles=list(model.completed_course_titles or []),
            signer_name=model.signer_name,
            signer_title=model.signer_title,
            signature_image_url=model.signature_image_url,
        )

    async def get_certificates_by_user(self, user_id: str) -> list[VerifiedCertificate]:
        """Returns all valid (non-revoked) certificates for a user."""
        stmt = select(CertificateModel).where(
            CertificateModel.user_id == user_id,
            CertificateModel.is_revoked.is_(False),
        )
        result = await self._session.execute(stmt)
        models = result.scalars().all()
        return [self._to_certificate_entity(m) for m in models]

    async def get_course_details_by_id_or_slug(
        self, course_id_or_slug: str
    ) -> tuple[str, str, str, str]:
        from src.modules.catalog.infrastructure.models import CourseModel

        stmt = select(CourseModel).where(
            or_(
                CourseModel.id == course_id_or_slug,
                CourseModel.slug == course_id_or_slug,
            )
        )
        res = await self._session.execute(stmt)
        course = res.scalar_one_or_none()
        if not course:
            return (
                course_id_or_slug,
                "",
                "",
                "",
            )
        return (
            course.id,
            course.title,
            course.partner_name,
            course.partner_logo_url,
        )

    async def get_user_identity_info(self, user_id: str) -> tuple[str, str]:
        identity_repo_factory = __import__(
            "src.modules.identity.infrastructure.repository",
            fromlist=["IdentityRepository"],
        ).IdentityRepository
        identity_repo = identity_repo_factory(self._session)
        user_entity = await identity_repo.get_by_id(user_id)
        if not user_entity:
            return "", ""
        return (
            user_entity.email,
            user_entity.full_name or user_entity.email or user_id,
        )

    async def get_learning_progress_percent(
        self, user_id: str, course_id: str
    ) -> float:
        learning_repo_factory = __import__(
            "src.modules.learning.infrastructure.repository",
            fromlist=["SQLAlchemyLearningRepository"],
        ).SQLAlchemyLearningRepository
        learning_repo = learning_repo_factory(self._session)
        progress = await learning_repo.get_progress(user_id, course_id)
        return progress.overall_progress_percent if progress else 0.0

    async def check_graded_items_and_appeals_eligibility(
        self, user_id: str, course_id: str
    ) -> tuple[bool, str]:
        assessment_models = __import__(
            "src.modules.assessment.infrastructure.models",
            fromlist=[
                "GradeAppealModel",
                "LabSubmissionModel",
                "PeerAssignmentSubmissionModel",
                "PeerReviewReportModel",
                "QuizSubmissionModel",
                "QuizMatrixModel",
            ],
        )
        catalog_models = __import__(
            "src.modules.catalog.infrastructure.models",
            fromlist=["LearningItemModel", "LessonModel", "WeekModuleModel"],
        )

        graded_types = [
            ItemType.GRADED_QUIZ,
            ItemType.AUTO_GRADED_LAB,
            ItemType.PEER_REVIEW,
        ]
        req_stmt = (
            select(catalog_models.LearningItemModel)
            .join(
                catalog_models.LessonModel,
                catalog_models.LearningItemModel.lesson_id
                == catalog_models.LessonModel.id,
            )
            .join(
                catalog_models.WeekModuleModel,
                catalog_models.LessonModel.week_module_id
                == catalog_models.WeekModuleModel.id,
            )
            .where(catalog_models.WeekModuleModel.course_id == course_id)
            .where(catalog_models.LearningItemModel.type.in_(graded_types))
        )
        req_res = await self._session.execute(req_stmt)
        required_items = req_res.scalars().all()
        if not required_items:
            return True, ""

        required_item_ids = [item.id for item in required_items]

        quiz_stmt = select(assessment_models.QuizSubmissionModel).where(
            assessment_models.QuizSubmissionModel.user_id == user_id,
            assessment_models.QuizSubmissionModel.item_id.in_(required_item_ids),
        )
        quiz_res = await self._session.execute(quiz_stmt)

        lab_stmt = select(assessment_models.LabSubmissionModel).where(
            assessment_models.LabSubmissionModel.user_id == user_id,
            assessment_models.LabSubmissionModel.item_id.in_(required_item_ids),
        )
        lab_res = await self._session.execute(lab_stmt)

        peer_stmt = select(assessment_models.PeerAssignmentSubmissionModel).where(
            assessment_models.PeerAssignmentSubmissionModel.user_id == user_id,
            assessment_models.PeerAssignmentSubmissionModel.item_id.in_(
                required_item_ids
            ),
        )
        peer_res = await self._session.execute(peer_stmt)

        item_max_scores: dict[str, float] = {}
        for s in quiz_res.scalars().all():
            item_max_scores[s.item_id] = max(
                item_max_scores.get(s.item_id, 0.0),
                getattr(s, "score_percent", 0.0),
            )
        for s in lab_res.scalars().all():
            item_max_scores[s.item_id] = max(
                item_max_scores.get(s.item_id, 0.0),
                getattr(s, "score_percent", 0.0),
            )

        peer_subs_by_item: dict[str, Any] = {}
        for s in peer_res.scalars().all():
            peer_subs_by_item[s.item_id] = s

        course_peer_sub_ids = [
            peer_subs_by_item[item.id].id
            for item in required_items
            if item.type == ItemType.PEER_REVIEW and item.id in peer_subs_by_item
        ]
        pending_appeal_sub_ids: set[str] = set()
        if course_peer_sub_ids:
            appeal_stmt = select(
                assessment_models.GradeAppealModel.submission_id
            ).where(
                assessment_models.GradeAppealModel.user_id == user_id,
                assessment_models.GradeAppealModel.submission_id.in_(
                    course_peer_sub_ids
                ),
                assessment_models.GradeAppealModel.status.in_(PENDING_APPEAL_STATUSES),
            )
            report_stmt = select(
                assessment_models.PeerReviewReportModel.submission_id
            ).where(
                assessment_models.PeerReviewReportModel.reporter_user_id == user_id,
                assessment_models.PeerReviewReportModel.submission_id.in_(
                    course_peer_sub_ids
                ),
                assessment_models.PeerReviewReportModel.status.in_(
                    PENDING_APPEAL_STATUSES
                ),
            )
            combined_stmt = appeal_stmt.union(report_stmt)
            appeal_res = await self._session.execute(combined_stmt)
            pending_appeal_sub_ids = set(appeal_res.scalars().all())

        # Fetch configured quiz matrices to obtain dynamically configured passing thresholds
        quiz_ids = [
            item.id for item in required_items if item.type == ItemType.GRADED_QUIZ
        ]
        quiz_thresholds = {}
        if quiz_ids:
            qm_stmt = select(assessment_models.QuizMatrixModel).where(
                assessment_models.QuizMatrixModel.item_id.in_(quiz_ids)
            )
            qm_res = await self._session.execute(qm_stmt)
            for qm in qm_res.scalars().all():
                quiz_thresholds[qm.item_id] = qm.passing_threshold_percent

        for req_item in required_items:
            if req_item.type == ItemType.PEER_REVIEW:
                peer_sub = peer_subs_by_item.get(req_item.id)
                if peer_sub is None:
                    return (
                        False,
                        f"Chưa đủ điều kiện nhận chứng chỉ: Bạn chưa hoàn thành bài tập bắt buộc '{req_item.title}'.",
                    )
                is_peer_eligible, peer_err = check_peer_submission_pass_eligibility(
                    item_title=req_item.title,
                    status=peer_sub.status,
                    final_score=peer_sub.final_score,
                    review_duty_status=peer_sub.review_duty_status,
                    has_pending_appeal=peer_sub.id in pending_appeal_sub_ids,
                    passing_threshold=DEFAULT_CERTIFICATE_PASSING_THRESHOLD_PERCENT,
                    previous_best_score=getattr(peer_sub, "previous_best_score", None),
                )
                if not is_peer_eligible:
                    return (
                        False,
                        f"Chưa đủ điều kiện nhận chứng chỉ: {peer_err}",
                    )
                continue

            max_score = item_max_scores.get(req_item.id)
            if max_score is None:
                return (
                    False,
                    f"Chưa đủ điều kiện nhận chứng chỉ: Bạn chưa hoàn thành bài tập bắt buộc '{req_item.title}'.",
                )

            # Determine threshold
            threshold = DEFAULT_CERTIFICATE_PASSING_THRESHOLD_PERCENT
            if req_item.type == ItemType.GRADED_QUIZ:
                threshold = quiz_thresholds.get(
                    req_item.id, DEFAULT_CERTIFICATE_PASSING_THRESHOLD_PERCENT
                )

            if max_score < threshold:
                return (
                    False,
                    f"Chưa đủ điều kiện nhận chứng chỉ: Bài tập '{req_item.title}' chưa đạt điểm tối thiểu >= {int(threshold)}% (Hiện tại {max_score}%).",
                )

        return True, ""

    async def get_specialization_details(
        self, specialization_id: str
    ) -> tuple[str | None, str | None, str | None, list[str]]:
        from src.modules.catalog.infrastructure.models import SpecializationModel

        spec = await self._session.get(SpecializationModel, specialization_id)
        if not spec:
            return None, None, None, []
        return (
            spec.title,
            spec.partner_name,
            spec.partner_logo_url or "",
            list(spec.course_ids or []),
        )

    async def get_specialization_course_titles(
        self, specialization_id: str, course_ids: list[str]
    ) -> list[str]:
        _ = specialization_id
        if not course_ids:
            return []
        from src.modules.catalog.infrastructure.models import CourseModel

        stmt = select(CourseModel.id, CourseModel.title).where(
            CourseModel.id.in_(course_ids)
        )
        rows = (await self._session.execute(stmt)).all()
        title_map = {row.id: row.title for row in rows}
        return [title_map[cid] for cid in course_ids if cid in title_map]

    async def get_course_signer_info(
        self, course_id_or_slug: str
    ) -> tuple[str, str, str]:
        from src.modules.catalog.infrastructure.models import CourseModel

        stmt = select(CourseModel).where(
            or_(
                CourseModel.id == course_id_or_slug,
                CourseModel.slug == course_id_or_slug,
            )
        )
        course = (await self._session.execute(stmt)).scalar_one_or_none()

        issuer_partner_id = getattr(course, "issuer_partner_id", "") if course else ""
        if issuer_partner_id:
            from src.modules.partner.infrastructure.models import PartnerModel

            partner_row = await self._session.get(PartnerModel, issuer_partner_id)
            if partner_row and (
                partner_row.signer_name or partner_row.signature_image_url
            ):
                return (
                    partner_row.signer_name
                    or partner_row.name
                    or (course.partner_name if course else ""),
                    partner_row.signer_title
                    or partner_row.name
                    or (course.partner_name if course else ""),
                    partner_row.signature_image_url
                    or partner_row.logo_url
                    or (course.partner_logo_url if course else ""),
                )

        if not course or not course.owner_id:
            partner = course.partner_name if course else ""
            logo = course.partner_logo_url if course else ""
            return partner, partner, logo

        identity_repo = IdentityRepository(self._session)
        owner_user = await identity_repo.get_by_id(course.owner_id)

        if owner_user and owner_user.signature_image_url:
            return (
                owner_user.full_name or course.partner_name or "Giảng viên",
                owner_user.title or "Giảng viên chính",
                owner_user.signature_image_url,
            )

        from src.modules.identity.domain import INTERNAL_SYSTEM_ORG_ID
        from src.modules.partner.infrastructure.models import PartnerModel

        platform_partner = await self._session.get(PartnerModel, INTERNAL_SYSTEM_ORG_ID)
        if platform_partner and (
            platform_partner.signer_name or platform_partner.signature_image_url
        ):
            return (
                platform_partner.signer_name or platform_partner.name,
                platform_partner.signer_title or platform_partner.name,
                platform_partner.signature_image_url or platform_partner.logo_url or "",
            )

        if not owner_user:
            partner = course.partner_name or ""
            logo = course.partner_logo_url or ""
            return partner, partner, logo

        signer_name = owner_user.full_name or course.partner_name or "Giảng viên"
        signer_title = owner_user.title or "Giảng viên chính"
        signature_image_url = course.partner_logo_url or ""

        return signer_name, signer_title, signature_image_url

    async def get_specialization_signer_info(
        self, specialization_id: str
    ) -> tuple[str, str, str]:
        from src.modules.catalog.infrastructure.models import SpecializationModel

        spec = await self._session.get(SpecializationModel, specialization_id)
        if not spec:
            return "", "", ""

        issuer_partner_id = spec.issuer_partner_id or ""
        if issuer_partner_id:
            from src.modules.partner.infrastructure.models import PartnerModel

            partner_row = await self._session.get(PartnerModel, issuer_partner_id)
            if partner_row and (
                partner_row.signer_name or partner_row.signature_image_url
            ):
                return (
                    partner_row.signer_name or partner_row.name or spec.partner_name,
                    partner_row.signer_title or partner_row.name or spec.partner_name,
                    partner_row.signature_image_url
                    or partner_row.logo_url
                    or spec.partner_logo_url,
                )

        if spec.owner_id:
            identity_repo = IdentityRepository(self._session)
            owner_user = await identity_repo.get_by_id(spec.owner_id)
            if owner_user and owner_user.signature_image_url:
                return (
                    owner_user.full_name or spec.partner_name or "Giảng viên",
                    owner_user.title or "Giảng viên chủ trì lộ trình",
                    owner_user.signature_image_url,
                )

        from src.modules.identity.domain import INTERNAL_SYSTEM_ORG_ID
        from src.modules.partner.infrastructure.models import PartnerModel

        platform_partner = await self._session.get(PartnerModel, INTERNAL_SYSTEM_ORG_ID)
        if platform_partner and (
            platform_partner.signer_name or platform_partner.signature_image_url
        ):
            return (
                platform_partner.signer_name or platform_partner.name,
                platform_partner.signer_title or platform_partner.name,
                platform_partner.signature_image_url or platform_partner.logo_url or "",
            )

        return (
            spec.partner_name or "",
            spec.partner_name or "",
            spec.partner_logo_url or "",
        )

    async def _get_platform_partner(self) -> Any:
        from src.modules.identity.domain import INTERNAL_SYSTEM_ORG_ID
        from src.modules.partner.infrastructure.models import PartnerModel

        return await self._session.get(PartnerModel, INTERNAL_SYSTEM_ORG_ID)

    async def _to_badge_issuer(self, partner: Any) -> BadgeIssuer | None:
        if partner is None or not partner.encrypted_private_key_pem:
            partner = await self._get_platform_partner()
        if partner is None or not partner.encrypted_private_key_pem:
            return None
        return BadgeIssuer(
            name=partner.name,
            slug=partner.slug,
            encrypted_private_key_pem=partner.encrypted_private_key_pem,
        )

    async def _platform_public_keys(self) -> list[str]:
        platform = await self._get_platform_partner()
        if platform is None:
            return []
        return [
            str(k)
            for k in (platform.public_key_pem, *(platform.historical_public_keys or []))
            if k
        ]

    async def get_course_badge_issuer(self, course_id: str) -> BadgeIssuer | None:
        from src.modules.catalog.infrastructure.models import CourseModel
        from src.modules.partner.infrastructure.models import PartnerModel

        stmt = (
            select(PartnerModel)
            .join(CourseModel, CourseModel.issuer_partner_id == PartnerModel.id)
            .where(CourseModel.id == course_id)
        )
        partner = (await self._session.execute(stmt)).scalar_one_or_none()
        return await self._to_badge_issuer(partner)

    async def get_specialization_badge_issuer(
        self, specialization_id: str
    ) -> BadgeIssuer | None:
        from src.modules.catalog.infrastructure.models import SpecializationModel
        from src.modules.partner.infrastructure.models import PartnerModel

        stmt = (
            select(PartnerModel)
            .join(
                SpecializationModel,
                SpecializationModel.issuer_partner_id == PartnerModel.id,
            )
            .where(SpecializationModel.id == specialization_id)
        )
        partner = (await self._session.execute(stmt)).scalar_one_or_none()
        return await self._to_badge_issuer(partner)

    async def get_course_partner_public_keys(self, course_id: str) -> list[str]:
        from src.modules.catalog.infrastructure.models import CourseModel
        from src.modules.partner.infrastructure.models import PartnerModel

        stmt = (
            select(PartnerModel.public_key_pem, PartnerModel.historical_public_keys)
            .join(CourseModel, CourseModel.issuer_partner_id == PartnerModel.id)
            .where(or_(CourseModel.id == course_id, CourseModel.slug == course_id))
        )
        row = (await self._session.execute(stmt)).first()
        keys: list[str] = []
        if row:
            keys = [
                str(k)
                for k in (row.public_key_pem, *(row.historical_public_keys or []))
                if k
            ]
        return list(dict.fromkeys(keys + await self._platform_public_keys()))

    async def get_specialization_partner_public_keys(
        self, specialization_id: str
    ) -> list[str]:
        from src.modules.catalog.infrastructure.models import (
            CourseModel,
            SpecializationModel,
        )
        from src.modules.partner.infrastructure.models import PartnerModel

        spec_row = await self._session.get(SpecializationModel, specialization_id)
        if not spec_row:
            return []

        keys: list[str] = []

        def _collect(pub_pem: str | None, hist: list[str] | None) -> None:
            if pub_pem and str(pub_pem) not in keys:
                keys.append(str(pub_pem))
            for k in hist or []:
                if k and str(k) not in keys:
                    keys.append(str(k))

        if spec_row.issuer_partner_id:
            issuer = await self._session.get(PartnerModel, spec_row.issuer_partner_id)
            if issuer:
                _collect(issuer.public_key_pem, issuer.historical_public_keys)

        # 1. Prefer partner IDs linked via component courses' issuer_partner_id (rename-safe)
        course_ids = list(spec_row.course_ids or [])
        if course_ids:
            course_partner_stmt = (
                select(PartnerModel.public_key_pem, PartnerModel.historical_public_keys)
                .join(CourseModel, CourseModel.issuer_partner_id == PartnerModel.id)
                .where(CourseModel.id.in_(course_ids))
            )
            for row in (await self._session.execute(course_partner_stmt)).all():
                _collect(row.public_key_pem, row.historical_public_keys)

        # 2. Fallback / supplement via specialization partner_name
        if spec_row.partner_name:
            name_stmt = select(
                PartnerModel.public_key_pem, PartnerModel.historical_public_keys
            ).where(PartnerModel.name == spec_row.partner_name)
            row = (await self._session.execute(name_stmt)).first()
            if row:
                _collect(row.public_key_pem, row.historical_public_keys)

        return list(dict.fromkeys(keys + await self._platform_public_keys()))

    async def list_specialization_ids_containing_course(
        self, course_id: str
    ) -> list[str]:
        from src.modules.catalog.infrastructure.models import SpecializationModel

        stmt = select(SpecializationModel.id, SpecializationModel.course_ids)
        rows = (await self._session.execute(stmt)).all()
        return [str(row.id) for row in rows if course_id in (row.course_ids or [])]

    async def get_course_status(self, course_id_or_slug: str) -> str | None:
        from src.modules.catalog.infrastructure.repository import (
            SQLAlchemyCatalogRepository,
        )

        catalog_repo = SQLAlchemyCatalogRepository(self._session)
        course = await catalog_repo.get_course_detail(course_id_or_slug)
        if not course:
            return None
        status = getattr(course, "status", None)
        return (status.value if hasattr(status, "value") else str(status or "")).upper()

    async def is_financial_aid_enabled(self, course_id_or_slug: str) -> bool:
        catalog_repo_factory = __import__(
            "src.modules.catalog.infrastructure.repository",
            fromlist=["SQLAlchemyCatalogRepository"],
        ).SQLAlchemyCatalogRepository
        catalog_repo = catalog_repo_factory(self._session)
        course = await catalog_repo.get_course_detail(course_id_or_slug)
        if not course:
            return False
        return course.financial_aid_enabled

    async def get_admin_certificate_stats(self) -> AdminCertificateStats:
        cert_sq = select(
            func.count(CertificateModel.certificate_id).label("certificates_issued"),
            func.coalesce(
                func.sum(case((CertificateModel.is_revoked.is_(True), 1), else_=0)),
                0,
            ).label("certificates_revoked"),
        ).subquery()

        aid_sq = select(
            func.coalesce(
                func.sum(
                    case(
                        (
                            FinancialAidModel.status.in_(
                                APPROVED_FINANCIAL_AID_STATUSES
                            ),
                            1,
                        ),
                        else_=0,
                    )
                ),
                0,
            ).label("approved_financial_aids"),
            func.coalesce(
                func.sum(
                    case(
                        (
                            FinancialAidModel.status == FinancialAidStatus.PENDING,
                            1,
                        ),
                        else_=0,
                    )
                ),
                0,
            ).label("pending_financial_aids"),
        ).subquery()

        stmt = (
            select(
                cert_sq.c.certificates_issued,
                cert_sq.c.certificates_revoked,
                aid_sq.c.approved_financial_aids,
                aid_sq.c.pending_financial_aids,
            )
            .select_from(cert_sq)
            .join(aid_sq, true())
        )
        row = (await self._session.execute(stmt)).one()
        return AdminCertificateStats(
            certificates_issued=int(row.certificates_issued),
            certificates_revoked=int(row.certificates_revoked),
            approved_financial_aids=int(row.approved_financial_aids),
            pending_financial_aids=int(row.pending_financial_aids),
        )

    async def get_admin_certificate_trend(
        self, window: list[str]
    ) -> list[AdminCertificateTrendPoint]:
        if not window:
            return []

        # ``issue_date`` is written as ``DD/MM/YYYY`` (course certificates, seeds) or
        # ``YYYY-MM-DD`` (specialization certificates); normalize both to ISO days.
        legacy_format = CertificateModel.issue_date.op("~")(r"^\d{2}/\d{2}/\d{4}")
        issued_day = case(
            (
                legacy_format,
                func.concat(
                    func.substr(CertificateModel.issue_date, 7, 4),
                    "-",
                    func.substr(CertificateModel.issue_date, 4, 2),
                    "-",
                    func.substr(CertificateModel.issue_date, 1, 2),
                ),
            ),
            else_=func.substr(CertificateModel.issue_date, 1, TREND_DATE_PREFIX_LEN),
        ).label("day")
        stmt = select(
            issued_day,
            func.count(CertificateModel.certificate_id).label("issued"),
        ).group_by(issued_day)
        issued = {
            row.day: int(row.issued)
            for row in (await self._session.execute(stmt)).all()
        }
        return [
            AdminCertificateTrendPoint(date=day, issued=issued.get(day, 0))
            for day in window
        ]

    async def list_admin_certificates(
        self,
        page: int,
        page_size: int,
        search_query: str = "",
        is_revoked: bool | None = None,
    ) -> AdminCertificatesPage:
        filters = []
        if search_query:
            pattern = escape_like_pattern(search_query)
            filters.append(
                or_(
                    CertificateModel.certificate_id.ilike(pattern, escape="\\"),
                    CertificateModel.learner_name.ilike(pattern, escape="\\"),
                    CertificateModel.course_title.ilike(pattern, escape="\\"),
                )
            )
        if is_revoked is not None:
            filters.append(CertificateModel.is_revoked.is_(is_revoked))

        stmt = (
            select(
                CertificateModel,
                func.count().over().label("total_count"),
            )
            .where(*filters)
            .order_by(
                CertificateModel.is_revoked.asc(),
                CertificateModel.certificate_id.asc(),
            )
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        rows = (await self._session.execute(stmt)).all()
        if rows:
            total_count = int(rows[0].total_count)
        elif page > 1:
            count_stmt = select(func.count(CertificateModel.certificate_id)).where(
                *filters
            )
            total_count = int((await self._session.execute(count_stmt)).scalar_one())
        else:
            total_count = 0

        certificates = tuple(
            AdminCertificateSummary(
                certificate_id=r[0].certificate_id,
                learner_name=r[0].learner_name or "",
                course_title=r[0].course_title or "",
                partner_name=r[0].partner_name or "",
                issue_date=r[0].issue_date or "",
                is_revoked=bool(r[0].is_revoked),
                revoked_reason=r[0].revoked_reason or "",
                certificate_type=self._resolve_certificate_type(r[0]),
            )
            for r in rows
        )
        return AdminCertificatesPage(
            certificates=certificates,
            total_count=total_count,
            page=page,
            page_size=page_size,
        )

    async def get_organization_certificate_stats(
        self, course_ids: list[str]
    ) -> OrganizationCertificateStats:
        if not course_ids:
            return OrganizationCertificateStats()

        stmt = select(
            func.count(CertificateModel.certificate_id).label("certificates_issued"),
            func.coalesce(
                func.sum(case((CertificateModel.is_revoked.is_(True), 1), else_=0)),
                0,
            ).label("certificates_revoked"),
        ).where(CertificateModel.course_id.in_(course_ids))

        row = (await self._session.execute(stmt)).one()
        return OrganizationCertificateStats(
            certificates_issued=int(row.certificates_issued),
            certificates_revoked=int(row.certificates_revoked),
        )

    async def list_organization_certificates(
        self,
        course_ids: list[str],
        page: int,
        page_size: int,
        search_query: str = "",
        is_revoked: bool | None = None,
    ) -> AdminCertificatesPage:
        if not course_ids:
            return AdminCertificatesPage(
                certificates=(),
                total_count=0,
                page=page,
                page_size=page_size,
            )

        filters = [CertificateModel.course_id.in_(course_ids)]
        if search_query:
            pattern = escape_like_pattern(search_query)
            filters.append(
                or_(
                    CertificateModel.certificate_id.ilike(pattern, escape="\\"),
                    CertificateModel.learner_name.ilike(pattern, escape="\\"),
                    CertificateModel.course_title.ilike(pattern, escape="\\"),
                )
            )
        if is_revoked is not None:
            filters.append(CertificateModel.is_revoked.is_(is_revoked))

        stmt = (
            select(
                CertificateModel,
                func.count().over().label("total_count"),
            )
            .where(*filters)
            .order_by(
                CertificateModel.is_revoked.asc(),
                CertificateModel.certificate_id.asc(),
            )
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
        rows = (await self._session.execute(stmt)).all()
        if rows:
            total_count = int(rows[0].total_count)
        elif page > 1:
            count_stmt = select(func.count(CertificateModel.certificate_id)).where(
                *filters
            )
            total_count = int((await self._session.execute(count_stmt)).scalar_one())
        else:
            total_count = 0

        certificates = tuple(
            AdminCertificateSummary(
                certificate_id=r[0].certificate_id,
                learner_name=r[0].learner_name or "",
                course_title=r[0].course_title or "",
                partner_name=r[0].partner_name or "",
                issue_date=r[0].issue_date or "",
                is_revoked=bool(r[0].is_revoked),
                revoked_reason=r[0].revoked_reason or "",
                certificate_type=self._resolve_certificate_type(r[0]),
            )
            for r in rows
        )
        return AdminCertificatesPage(
            certificates=certificates,
            total_count=total_count,
            page=page,
            page_size=page_size,
        )
