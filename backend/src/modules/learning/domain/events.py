from dataclasses import dataclass

from src.shared.domain.events import DomainEvent


@dataclass
class CourseCompletedDomainEvent(DomainEvent):
    user_id: str = ""
    course_id: str = ""
