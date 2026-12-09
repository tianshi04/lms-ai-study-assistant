import logging

from src.modules.catalog.infrastructure.repository import SQLAlchemyCatalogRepository
from src.modules.certificate.application.certificate_usecase import CertificateUseCase
from src.modules.certificate.domain import CertificateIssuedDomainEvent, CertificateType
from src.modules.learning.domain import CourseCompletedDomainEvent
from src.shared.infrastructure.database import async_session_scope
from src.shared.infrastructure.event_bus import EventBus

logger = logging.getLogger(__name__)


async def handle_course_completed_certificate(
    event: CourseCompletedDomainEvent,
) -> None:
    """Auto-issue a single-course certificate when a learner reaches 100% progress."""
    if not event.user_id or not event.course_id:
        return
    try:
        cert_uc = CertificateUseCase()
        cert, err = await cert_uc.get_verified_certificate(
            user_id=event.user_id,
            course_id=event.course_id,
        )
        if cert:
            logger.info(
                "Auto-issued course certificate %s for user %s in course %s",
                cert.certificate_id,
                event.user_id,
                event.course_id,
            )
        elif err:
            logger.debug(
                "Course certificate auto-issue deferred for user %s in course %s: %s",
                event.user_id,
                event.course_id,
                err,
            )
    except Exception:
        logger.exception(
            "Error handling CourseCompletedDomainEvent for user %s course %s",
            event.user_id,
            event.course_id,
        )


async def handle_course_certificate_issued_specialization(
    event: CertificateIssuedDomainEvent,
) -> None:
    """Auto-issue Specialization certificates when a learner earns the final component course cert."""
    if (
        event.certificate_type != CertificateType.COURSE.value
        or not event.user_id
        or not event.course_id
    ):
        return
    try:
        async with async_session_scope() as session:
            catalog_repo = SQLAlchemyCatalogRepository(session)
            specializations = await catalog_repo.list_specializations_for_course(
                event.course_id,
                include_all_orgs=True,
            )
        if not specializations:
            return

        cert_uc = CertificateUseCase()
        for spec in specializations:
            spec_cert, msg = await cert_uc.issue_specialization_certificate(
                user_id=event.user_id,
                specialization_id=spec.id,
            )
            if spec_cert:
                logger.info(
                    "Auto-issued specialization certificate %s for user %s in spec %s",
                    spec_cert.certificate_id,
                    event.user_id,
                    spec.id,
                )
            elif msg:
                logger.debug(
                    "Specialization certificate %s not yet eligible for user %s: %s",
                    spec.id,
                    event.user_id,
                    msg,
                )
    except Exception:
        logger.exception(
            "Error auto-issuing specialization certificate for user %s course %s",
            event.user_id,
            event.course_id,
        )


def register_certificate_event_handlers() -> None:
    """Registers EventBus subscribers for automatic course and specialization certificates."""
    EventBus.subscribe(CourseCompletedDomainEvent, handle_course_completed_certificate)
    EventBus.subscribe(
        CertificateIssuedDomainEvent,
        handle_course_certificate_issued_specialization,
    )
    logger.info("Registered Certificate EventBus event handlers successfully.")
