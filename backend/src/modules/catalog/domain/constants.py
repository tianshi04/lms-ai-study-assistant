"""Domain constants for the Catalog bounded context."""

DEFAULT_ESSAY_MAX_ATTEMPTS: int = 3
MIN_RATING_STARS: int = 1
MAX_RATING_STARS: int = 5
MAX_REVIEW_COMMENT_LENGTH: int = 2000
MIN_PROGRESS_PERCENT_FOR_REVIEW: float = 50.0
VERIFIED_COMPLETER_PROGRESS_PERCENT: float = 100.0
ERR_MSG_SELF_UPVOTE: str = (
    "Bạn không thể tự đánh giá nhận xét của chính mình là hữu ích."
)

# Course Catalog listing pagination defaults
DEFAULT_COURSE_PAGE_SIZE: int = 24
MAX_COURSE_PAGE_SIZE: int = 50
MAX_COURSE_OFFSET: int = 10_000

# Course Recommendation defaults
DEFAULT_RECOMMENDED_COURSES_COUNT: int = 6
MIN_RECOMMENDATION_SCORE_THRESHOLD: float = 0.55
MAX_FOUNDATIONAL_COURSES_COUNT: int = 10

HYBRID_WEIGHT_VECTOR: float = 0.55
HYBRID_WEIGHT_AUTHOR: float = 0.30
HYBRID_WEIGHT_RATING: float = 0.15
COLD_START_DEFAULT_RATING_SCORE: float = 0.8

FALLBACK_SIMILARITY_SAME_SUBJECT: float = 0.5
FALLBACK_SIMILARITY_DIFF_SUBJECT: float = 0.2


# Human-readable labels for category IDs to enrich vector semantics
CATEGORY_LABEL_MAP: dict[str, str] = {
    "cat-subj-cs": "Khoa học Máy tính",
    "cat-subj-ds": "Khoa học Dữ liệu",
    "cat-subj-biz": "Kinh doanh & Kinh tế",
    "cat-subj-ai": "Trí tuệ Nhân tạo & Machine Learning",
    "cat-subj-it": "Công nghệ Thông tin",
    "cat-lvl-beg": "Cơ bản / Sơ cấp",
    "cat-lvl-int": "Trung cấp",
    "cat-lvl-adv": "Nâng cao",
}

# Specialization Bundle defaults & validation limits
DEFAULT_SPECIALIZATION_DISCOUNT_PERCENT: int = 25
MIN_SPECIALIZATION_BUNDLE_COURSES: int = 2
SPECIALIZATION_PRICE_ROUNDING_UNIT: int = 10000
DEFAULT_SPECIALIZATION_PARTNER_NAME: str = "Hệ thống LMS"
MAX_SPECIALIZATION_TITLE_LENGTH: int = 255
MAX_SPECIALIZATION_PARTNER_NAME_LENGTH: int = 128
MAX_SPECIALIZATION_LOGO_URL_LENGTH: int = 512
MAX_SPECIALIZATION_SLUG_LENGTH: int = 50

# Public S3 Storage Asset Folders & Prefixes (bypass JWT auth)
PUBLIC_ASSET_FOLDERS: set[str] = {"thumbnails", "banners", "avatars"}
PUBLIC_ASSET_PREFIXES: tuple[str, ...] = ("public/",)

MIN_SEARCH_QUERY_LENGTH: int = 2
MAX_SEARCH_QUERY_LENGTH: int = 200
SEARCH_HISTORY_THROTTLE_SECONDS: int = 5
# Instructor Activity Timeline & Heatmap constants
DEFAULT_TIMELINE_DATE_RANGE: str = "7d"
VALID_TIMELINE_DATE_RANGES: set[str] = {
    "today",
    "7d",
    "this_week",
    "last_week",
    "this_month",
    "last_month",
    "custom",
}
VALID_TIMELINE_LEARNER_FILTERS: set[str] = {
    "all",
    "paid",
    "audit",
    "in_progress",
    "completed",
    "paid_in_progress",
    "paid_completed",
}
HEATMAP_DAYS: list[str] = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"]
HEATMAP_TIME_SLOTS: list[str] = [
    "Sáng (06h-12h)",
    "Chiều (12h-18h)",
    "Tối (18h-22h)",
    "Đêm (22h-02h)",
    "Rạng sáng (02h-06h)",
]

# Admin Catalog Moderation & Quality Analytics
ADMIN_LOW_RATING_MAX_STARS: int = 2
ADMIN_LOW_REVIEW_ALERT_LIMIT: int = 20
RATING_ROUND_DECIMALS: int = 2

# Instructor Dashboard Analytics & Student Activity Constants
STUDENT_DAILY_ACTIVITY_DAYS_WINDOW: int = 30
AT_RISK_INACTIVE_DAYS_THRESHOLD: int = 7
SECONDS_PER_HOUR: float = 3600.0
QUIZ_PERCENT_TO_SCORE_DIVISOR: float = 10.0
MIN_COMPLETED_ITEMS_FOR_FAST_PACE_CHECK: int = 3
FAST_PACE_MIN_ESTIMATED_RATIO: float = 0.25
DEFAULT_ESTIMATED_ITEM_MINUTES: int = 10
SECONDS_PER_MINUTE: int = 60
DEFAULT_ASSESSMENT_MAX_SCORE_QUIZ: float = 10.0
DEFAULT_ASSESSMENT_MAX_SCORE_HUNDRED: float = 100.0

# Published Course Lock & LearningItem Revision Constants
PUBLISHED_LOCKED_GRADING_FIELDS: tuple[str, ...] = (
    "type",
    "quiz_matrix_id",
    "language",
    "test_cases_json",
    "rubric_criteria_json",
    "essay_grading_mode",
    "required_peer_reviews",
    "cold_start_hours",
    "essay_max_attempts",
)
PUBLISHED_EDITABLE_CONTENT_FIELDS: tuple[str, ...] = (
    "title",
    "estimated_minutes",
    "video_url",
    "vtt_subtitle_url",
    "reading_markdown",
    "starter_code",
    "in_video_quizzes",
)
DEFAULT_REVISION_PAGE_SIZE: int = 20
MAX_REVISION_PAGE_SIZE: int = 100

# Document Import to Markdown (DOCX & Digital PDF)
ALLOWED_DOC_IMPORT_EXTENSIONS: frozenset[str] = frozenset({".docx", ".pdf"})
MAX_DOC_IMPORT_BYTES: int = 10 * 1024 * 1024  # 10 MB
MAX_DOCX_UNCOMPRESSED_BYTES: int = 40 * 1024 * 1024  # 40 MB (Zip Bomb guard)
MAX_DOCX_ZIP_ENTRIES: int = 500
MAX_DOCX_COMPRESSION_RATIO: float = 100.0
MAX_PDF_IMPORT_PAGES: int = 40
MIN_TEXT_CHARS_PER_PDF_PAGE: int = 25
MAX_SCAN_PAGE_RATIO_REJECT: float = 0.85
MIN_TOTAL_DOC_TEXT_CHARS: int = 15
MAX_GARBLED_CHAR_RATIO_WARN: float = 0.02
MAX_IMPORTED_MARKDOWN_CHARS: int = 80_000
LONG_READING_WARNING_CHARS: int = 15_000
DOC_CONVERSION_TIMEOUT_SECONDS: float = 25.0

DOCX_MAGIC_BYTES: bytes = b"PK\x03\x04"
LEGACY_DOC_MAGIC_BYTES: bytes = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
PDF_MAGIC_BYTES: bytes = b"%PDF-"
RTF_MAGIC_BYTES: bytes = b"{\\rtf"
DOCX_REQUIRED_ENTRIES: frozenset[str] = frozenset(
    {"[Content_Types].xml", "word/document.xml"}
)
