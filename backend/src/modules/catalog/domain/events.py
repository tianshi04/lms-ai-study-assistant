from dataclasses import dataclass, field

from src.shared.domain.events import DomainEvent


@dataclass
class CourseAnnouncementCreatedDomainEvent(DomainEvent):
    course_id: str = ""
    announcement_id: str = ""
    title: str = ""
    content: str = ""
    author_name: str = ""
    student_ids: list[str] = field(default_factory=list)


@dataclass
class StudentReminderSentDomainEvent(DomainEvent):
    course_id: str = ""
    instructor_id: str = ""
    instructor_name: str = ""
    student_ids: list[str] = field(default_factory=list)
    title: str = ""
    content: str = ""


@dataclass
class LearningItemRevisionReviewedDomainEvent(DomainEvent):
    revision_id: str = ""
    course_id: str = ""
    course_title: str = ""
    item_id: str = ""
    item_title: str = ""
    instructor_id: str = ""
    approved: bool = False
    rejection_reason: str = ""
