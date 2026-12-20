"""Isolated 20-learner E2E Demo Cohort Seeder (Zero-Data-Loss, Idempotent).

Seeds a realistic, diverse 20-learner Vietnamese cohort (`demo-e2e-student-01`
through `demo-e2e-student-20`) studying `demo-e2e-course-published`
("Ứng dụng AI & Prompt Engineering Thực chiến"), plus cross-peer reviews for
`demo-e2e-user-learner` and 4 course forum Q&A threads.

All primary keys are deterministic (`demo-e2e-*` / `CERT-DEMOE2E-*`) and every
write uses `await session.merge(...)` so re-running never duplicates or wipes
existing data.
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.modules.assessment.infrastructure.models import (
    LabSubmissionModel,
    PeerAssignmentSubmissionModel,
    PeerReviewModel,
    QuizSubmissionModel,
)
from src.modules.catalog.infrastructure.models import CourseModel, CourseReviewModel
from src.modules.certificate.application.certificate_usecase import (
    _build_and_sign_open_badges,
    _generate_qr_svg_data_uri,
)
from src.modules.certificate.domain import CERTIFICATE_ISSUE_DATE_FORMAT
from src.modules.certificate.infrastructure.models import CertificateModel
from src.modules.forum.infrastructure.models import ForumReplyORM, ForumThreadORM
from src.modules.identity.application import hash_password
from src.modules.identity.domain import UserRole
from src.modules.identity.infrastructure.models import (
    EnterpriseLicenseModel,
    UserModel,
)
from src.modules.learning.infrastructure.models import (
    DailyCourseItemRecordModel,
    DailyLearningRecordModel,
    LearningItemProgressModel,
    LearningProgressModel,
    PersonalNoteModel,
    UserLearningStreakModel,
)
from src.modules.payment.domain.constants import DEFAULT_SINGLE_COURSE_PRICE_VND
from src.modules.payment.infrastructure.models import (
    CoursePurchaseModel,
    PaymentOrderModel,
    PaymentTransactionModel,
)

logger = logging.getLogger(__name__)

# Shared deterministic IDs matching demo_e2e.py
DEMO_PARTNER_ID = "demo-e2e-partner"
DEMO_SEAT_KEY = "DEMO-E2E-SEAT-2026"
DEMO_PASSWORD_PLAIN = "123456"

DEMO_INSTRUCTOR_ID = "demo-e2e-user-instructor"
DEMO_INSTRUCTOR_NAME = "ThS. Trần Hoàng Nam"
DEMO_LEARNER_ID = "demo-e2e-user-learner"

DEMO_COURSE_PUBLISHED_ID = "demo-e2e-course-published"
DEMO_COURSE_PUBLISHED_TITLE = "Ứng dụng AI & Prompt Engineering Thực chiến"
COURSE_PRICE_VND = DEFAULT_SINGLE_COURSE_PRICE_VND

PUB_VIDEO_ID = "demo-e2e-pub-item-video"
PUB_READING_ID = "demo-e2e-pub-item-reading"
PUB_PRACTICE_ID = "demo-e2e-pub-item-practice"
PUB_LAB_ID = "demo-e2e-pub-item-lab"
PUB_ESSAY_ID = "demo-e2e-pub-item-essay"
PUB_PEER_REVIEW_ID = "demo-e2e-pub-item-peer-review"
PUB_GRADED_ID = "demo-e2e-pub-item-graded-quiz"

ALL_SEVEN_ITEMS = [
    PUB_VIDEO_ID,
    PUB_READING_ID,
    PUB_PRACTICE_ID,
    PUB_LAB_ID,
    PUB_ESSAY_ID,
    PUB_PEER_REVIEW_ID,
    PUB_GRADED_ID,
]

ESSAY_RUBRIC_TITLES = (
    "Cấu trúc Prompt rõ vai trò & ngữ cảnh",
    "Kỹ thuật Few-shot & Chain-of-Thought",
    "Tính ứng dụng thực tiễn",
)

PEER_RUBRIC_CRITERIA = (
    ("practicality", "Tính thực tiễn của tình huống ứng dụng", 10.0),
    ("prompt_structure", "Áp dụng cấu trúc Prompt & Few-shot", 10.0),
    ("evaluation_improvement", "Đánh giá kết quả & đề xuất cải tiến", 10.0),
)


@dataclass(frozen=True)
class _StudentSpec:
    index: int
    full_name: str
    avatar_seed: str
    enrolled_days_ago: int
    last_active_days_ago: int
    streak_days: int

    @property
    def user_id(self) -> str:
        return f"demo-e2e-student-{self.index:02d}"

    @property
    def email(self) -> str:
        return f"hv{self.index:02d}@demo.vn"


_STUDENTS: tuple[_StudentSpec, ...] = (
    # Segment 1: 01–06 Completers (100%, 7/7)
    _StudentSpec(1, "Nguyễn Hoàng Minh", "stu01.minh", 14, 1, 6),
    _StudentSpec(2, "Trần Thị Thu Trang", "stu02.trang", 13, 0, 7),
    _StudentSpec(3, "Phạm Đức Anh", "stu03.ducanh", 13, 1, 5),
    _StudentSpec(4, "Lê Ngọc Khánh Linh", "stu04.khanhlinh", 12, 0, 6),
    _StudentSpec(5, "Vũ Quang Huy", "stu05.quanghuy", 12, 2, 4),
    _StudentSpec(6, "Đặng Mai Phương", "stu06.maiphuong", 11, 1, 5),
    # Segment 2: 07–12 Active Late-Stage (57–86%)
    _StudentSpec(7, "Bùi Thanh Tùng", "stu07.thanhtung", 10, 0, 4),
    _StudentSpec(8, "Hoàng Bảo Ngọc", "stu08.baongoc", 10, 1, 4),
    _StudentSpec(9, "Đỗ Gia Bảo", "stu09.giabao", 9, 0, 3),
    _StudentSpec(10, "Ngô Thị Lan Anh", "stu10.lananh", 9, 1, 3),
    _StudentSpec(11, "Dương Quốc Khánh", "stu11.quockhanh", 8, 0, 3),
    _StudentSpec(12, "Lý Thảo Vy", "stu12.thaovy", 8, 1, 4),
    # Segment 3: 13–17 Mid-Course (29–57%)
    _StudentSpec(13, "Phan Mạnh Cường", "stu13.manhcuong", 7, 1, 2),
    _StudentSpec(14, "Võ Thị Mỹ Duyên", "stu14.myduyen", 6, 2, 2),
    _StudentSpec(15, "Trịnh Công Thành", "stu15.congthanh", 6, 1, 3),
    _StudentSpec(16, "Tô Hải Yến", "stu16.haiyen", 5, 2, 2),
    _StudentSpec(17, "Chu Văn Kiên", "stu17.vankien", 5, 3, 1),
    # Segment 4: 18–20 New / Audit Learners (14–29%)
    _StudentSpec(18, "Mai Nhật Hạ", "stu18.nhatha", 4, 1, 2),
    _StudentSpec(19, "Đinh Trọng Nghĩa", "stu19.trongnghia", 3, 1, 1),
    _StudentSpec(20, "Hà Phương Thảo", "stu20.phuongthao", 2, 0, 1),
)

_PASSING_LAB_SOLUTIONS: tuple[str, ...] = (
    'def format_prompt(role: str, task: str) -> str:\n    return f"[{role.strip()}] {task.strip()}"\n',
    'def format_prompt(role: str, task: str) -> str:\n    clean_role = role.strip()\n    clean_task = task.strip()\n    return f"[{clean_role}] {clean_task}"\n',
    'def format_prompt(role: str, task: str) -> str:\n    return "[" + role.strip() + "] " + task.strip()\n',
    'def format_prompt(role: str, task: str) -> str:\n    r, t = role.strip(), task.strip()\n    return "[{}] {}".format(r, t)\n',
)

_PARTIAL_LAB_SOLUTION = (
    "def format_prompt(role: str, task: str) -> str:\n"
    '    """Quên gọi .strip() nên test ẩn có khoảng trắng thừa sẽ không đạt."""\n'
    '    return f"[{role}] {task}"\n'
)

_INSTRUCTOR_ESSAYS: dict[int, tuple[str, float, dict[str, float], str]] = {
    1: (
        (
            "Bộ Prompt ôn thi môn Học máy theo mô hình R-C-T-F:\n"
            "- Role: Giảng viên AI chuyên sâu về đánh giá mô hình và chống overfitting.\n"
            "- Context: Sinh viên năm 3 đang ôn tập chương Hồi quy tuyến tính, Cross-Validation và Regularization.\n"
            "- Task: Sinh 5 câu hỏi tình huống kèm 2 ví dụ Few-shot về cách phân tích Bias-Variance.\n"
            "- Format: Bảng Markdown gồm 4 cột (Câu hỏi, Gợi ý tư duy, Đáp án chuẩn, Lỗi thường gặp)."
        ),
        96.7,
        {
            ESSAY_RUBRIC_TITLES[0]: 10.0,
            ESSAY_RUBRIC_TITLES[1]: 9.5,
            ESSAY_RUBRIC_TITLES[2]: 9.5,
        },
        "Xuất sắc! Cấu trúc R-C-T-F sắc nét, ví dụ Few-shot bám sát lỗi sai thực tế của sinh viên.",
    ),
    2: (
        (
            "Thiết kế bộ câu lệnh hỗ trợ ôn thi Cơ sở dữ liệu quan hệ:\n"
            "- Role: Trợ giảng Database có 5 năm kinh nghiệm tối ưu hóa truy vấn SQL.\n"
            "- Context: Giáo trình chuẩn hóa 1NF–BCNF và đánh chỉ mục B-Tree trong PostgreSQL.\n"
            "- Task: Chuyển hóa đề bài thực tế thành 4 bài tập ngắn, yêu cầu AI giải thích từng bước Chain-of-Thought trước khi chốt đáp án.\n"
            "- Format: Danh sách đánh số có khối code SQL minh họa và bảng so sánh độ phức tạp."
        ),
        93.3,
        {
            ESSAY_RUBRIC_TITLES[0]: 9.5,
            ESSAY_RUBRIC_TITLES[1]: 9.0,
            ESSAY_RUBRIC_TITLES[2]: 9.5,
        },
        "Bài làm mạch lạc, áp dụng Chain-of-Thought hợp lý giúp người học hiểu bản chất thay vì học thuộc.",
    ),
    3: (
        (
            "Bộ Prompt ôn thi Mạng máy tính áp dụng R-C-T-F:\n"
            "- Role: Kỹ sư hệ thống mạng chuyên giảng dạy mô hình OSI và giao thức TCP/IP.\n"
            "- Context: Sinh viên chuẩn bị thi giữa kỳ, thường nhầm lẫn giữa TCP 3-way handshake và UDP.\n"
            "- Task: Tạo 3 kịch bản debug gói tin thực tế kèm 1 ví dụ mẫu phân tích tiêu đề gói tin.\n"
            "- Format: JSON gồm các trường scenario, hints, expected_answer và explanation."
        ),
        90.0,
        {
            ESSAY_RUBRIC_TITLES[0]: 9.0,
            ESSAY_RUBRIC_TITLES[1]: 9.0,
            ESSAY_RUBRIC_TITLES[2]: 9.0,
        },
        "Định dạng JSON đầu ra rất tiện tích hợp vào ứng dụng flashcard tự động. Có thể bổ sung thêm 1 ví dụ Few-shot nữa.",
    ),
    4: (
        (
            "Bộ Prompt trợ lý ôn thi Cấu trúc dữ liệu & Giải thuật:\n"
            "- Role: Huấn luyện viên lập trình thi đấu chuyên hướng dẫn phân tích độ phức tạp Big-O.\n"
            "- Context: Học viên cần phân biệt BFS, DFS và Dijkstra trên đồ thị có trọng số.\n"
            "- Task: Đưa ra bài toán ngắn, hỏi ngược lại từng bước suy luận và chỉ gợi ý khi học viên trả lời sai.\n"
            "- Format: Hội thoại Socratic ngắn gọn tối đa 120 từ mỗi lượt, kết thúc bằng bảng tổng kết điểm yếu."
        ),
        95.0,
        {
            ESSAY_RUBRIC_TITLES[0]: 9.5,
            ESSAY_RUBRIC_TITLES[1]: 9.5,
            ESSAY_RUBRIC_TITLES[2]: 9.5,
        },
        "Ý tưởng kết hợp phương pháp Socratic với ràng buộc độ dài câu trả lời rất thực tế và hiệu quả.",
    ),
    5: (
        (
            "Bộ Prompt ôn tập môn Kỹ thuật Phần mềm:\n"
            "- Role: Kiến trúc sư phần mềm chuyên review Clean Architecture và DDD.\n"
            "- Context: Sinh viên chuẩn bị bảo vệ đồ án môn học về kiến trúc Modular Monolith.\n"
            "- Task: Đặt 5 câu hỏi phản biện bảo vệ đồ án kèm 2 mẫu trả lời chuẩn theo cấu trúc STAR.\n"
            "- Format: Danh sách câu hỏi phân nhóm theo mức độ Dễ/Trung bình/Khó kèm tiêu chí chấm."
        ),
        86.7,
        {
            ESSAY_RUBRIC_TITLES[0]: 9.0,
            ESSAY_RUBRIC_TITLES[1]: 8.5,
            ESSAY_RUBRIC_TITLES[2]: 8.5,
        },
        "Áp dụng tốt ngữ cảnh bảo vệ đồ án. Nên nêu rõ thêm ràng buộc chống bịa đặt thông tin khi trích dẫn tài liệu.",
    ),
    6: (
        (
            "Bộ Prompt ôn thi Xác suất Thống kê ứng dụng:\n"
            "- Role: Gia sư thống kê kiên nhẫn, chuyên giải thích trực quan các phân phối xác suất.\n"
            "- Context: Sinh viên khối kinh tế cần phân biệt kiểm định giả thuyết t-test và chi-square.\n"
            "- Task: Cung cấp 2 ví dụ Few-shot minh họa bài toán thực tế, sau đó sinh 3 bài tập tương tự có lời giải từng bước.\n"
            "- Format: Markdown rõ ràng gồm Đề bài, Dữ kiện, Công thức áp dụng và Kết luận diễn giải."
        ),
        91.7,
        {
            ESSAY_RUBRIC_TITLES[0]: 9.0,
            ESSAY_RUBRIC_TITLES[1]: 9.5,
            ESSAY_RUBRIC_TITLES[2]: 9.0,
        },
        "Trình bày rõ ràng, ví dụ Few-shot phù hợp với đối tượng sinh viên không chuyên toán.",
    ),
    7: (
        (
            "Bộ Prompt hỗ trợ ôn thi An toàn thông tin:\n"
            "- Role: Chuyên gia bảo mật ứng dụng web OWASP Top 10.\n"
            "- Context: Sinh viên CNTT ôn tập lỗ hổng SQL Injection, XSS và CSRF trước kỳ thi thực hành.\n"
            "- Task: Sinh 4 đoạn code lỗi ngắn kèm hướng dẫn vá lỗi từng bước và câu hỏi kiểm tra hiểu biết.\n"
            "- Format: Bảng 3 cột (Đoạn code lỗi, Nguyên nhân, Cách khắc phục an toàn)."
        ),
        88.3,
        {
            ESSAY_RUBRIC_TITLES[0]: 9.0,
            ESSAY_RUBRIC_TITLES[1]: 8.5,
            ESSAY_RUBRIC_TITLES[2]: 9.0,
        },
        "Tình huống bảo mật sát thực tế. Nên bổ sung thêm giới hạn chỉ sử dụng ví dụ phòng thủ trong môi trường học tập.",
    ),
    8: (
        (
            "Bộ Prompt ôn tập Hệ điều hành:\n"
            "- Role: Giảng viên môn Hệ điều hành chuyên sâu về lập lịch CPU và đồng bộ tiến trình.\n"
            "- Context: Sinh viên cần luyện giải bài tập Round-Robin, Deadlock và Semaphore.\n"
            "- Task: Cho 2 ví dụ giải mẫu có bảng Gantt, sau đó tạo đề tương tự để sinh viên tự tính toán.\n"
            "- Format: Markdown với bảng biểu Gantt bằng ký tự và phần kiểm tra kết quả cuối bài."
        ),
        90.0,
        {
            ESSAY_RUBRIC_TITLES[0]: 9.0,
            ESSAY_RUBRIC_TITLES[1]: 9.0,
            ESSAY_RUBRIC_TITLES[2]: 9.0,
        },
        "Cấu trúc rõ ràng và dễ tái sử dụng cho nhiều chương học khác nhau.",
    ),
    12: (
        (
            "Bộ Prompt ôn thi Phân tích Dữ liệu với Python:\n"
            "- Role: Data Analyst hướng dẫn sử dụng Pandas và trực quan hóa dữ liệu.\n"
            "- Context: Học viên ôn tập xử lý dữ liệu thiếu, groupby và pivot table trên tập dữ liệu bán lẻ.\n"
            "- Task: Tạo 3 tình huống làm sạch dữ liệu kèm 2 mẫu lệnh Pandas chuẩn và giải thích lỗi thường gặp.\n"
            "- Format: Danh sách từng tình huống kèm khối code Python và đầu ra mong đợi."
        ),
        85.0,
        {
            ESSAY_RUBRIC_TITLES[0]: 8.5,
            ESSAY_RUBRIC_TITLES[1]: 8.5,
            ESSAY_RUBRIC_TITLES[2]: 8.5,
        },
        "Đáp ứng đầy đủ tiêu chí R-C-T-F. Có thể bổ sung thêm tiêu chí tự chấm điểm cho sinh viên.",
    ),
}

_PENDING_INSTRUCTOR_ESSAYS: dict[int, str] = {
    10: (
        "Bộ Prompt hỗ trợ ôn thi môn Nhập môn Trí tuệ nhân tạo:\n"
        "- Role: Giảng viên hướng dẫn chuyên sâu về thuật toán tìm kiếm Heuristic (A*, Greedy Best-First).\n"
        "- Context: Sinh viên đang ôn thi cuối kỳ, cần nắm chắc điều kiện hàm heuristic chấp nhận được (admissible).\n"
        "- Task: Đưa ra 2 ví dụ mẫu so sánh cây tìm kiếm, sau đó tạo 3 bài tập trắc nghiệm tình huống và giải thích từng bước.\n"
        "- Format: Bảng Markdown kèm sơ đồ liệt kê thứ tự mở rộng nút và phần ghi nhớ nhanh."
    ),
    11: (
        "Bộ Prompt ôn tập lập trình hướng đối tượng (OOP) bằng Python:\n"
        "- Role: Kỹ sư phần mềm Senior chuyên đào tạo thiết kế lớp và nguyên lý SOLID.\n"
        "- Context: Nhóm thực tập sinh chuẩn bị bài kiểm tra năng lực đầu vào về kế thừa, đa hình và đóng gói.\n"
        "- Task: Cung cấp 2 ví dụ tái cấu trúc code (Few-shot) rồi yêu cầu học viên tự cải tiến 2 đoạn code mẫu.\n"
        "- Format: Gồm 3 mục cố định: Đoạn code gốc, Gợi ý theo nguyên lý SOLID, và Bảng kiểm tự đánh giá."
    ),
}

_PEER_SUBMISSION_ESSAYS: dict[int, str] = {
    1: (
        "Giải pháp ứng dụng Prompt Engineering trong quy trình tóm tắt biên bản họp kỹ thuật:\n"
        "1. Tình huống: Nhóm phát triển phần mềm có 4 cuộc họp sprint/tuần, thường mất 45 phút để tổng hợp action items.\n"
        "2. Cấu trúc R-C-T-F + Few-shot: Thiết lập Role (Scrum Master), Context (bản ghi âm transcript họp), "
        "Task (trích xuất quyết định, người phụ trách, hạn chót), kèm 2 ví dụ chuẩn hóa JSON.\n"
        "3. Đánh giá & cải tiến: Độ chính xác đạt 92% trên 15 biên bản thử nghiệm; cải tiến bằng cách thêm quy tắc "
        "gắn nhãn 'CHƯA RÕ NGƯỜI PHỤ TRÁCH' thay vì để AI tự suy đoán tên thành viên."
    ),
    2: (
        "Ứng dụng Prompt Engineering xây dựng trợ lý phản hồi CV cho sinh viên năm cuối:\n"
        "1. Tình huống: Trung tâm hướng nghiệp cần rà soát hơn 300 CV thực tập sinh mỗi học kỳ.\n"
        "2. Cấu trúc Prompt: Áp dụng R-C-T-F kết hợp Few-shot gồm 2 cặp (Đoạn mô tả dự án yếu -> Bản viết lại theo công thức XYZ của Google) "
        "và yêu cầu xuất kết quả dạng bảng điểm 5 tiêu chí.\n"
        "3. Đánh giá & cải tiến: Giảm 60% thời gian biên tập sơ bộ; khắc phục lỗi AI khen chung chung bằng ràng buộc "
        "mỗi góp ý phải trích dẫn chính xác câu gốc trong CV."
    ),
    3: (
        "Chuẩn hóa Prompt phân loại phản hồi khách hàng cho nền tảng học trực tuyến:\n"
        "1. Tình huống: Đội vận hành nhận hàng trăm ticket mỗi ngày liên quan đến thanh toán, video và chứng chỉ.\n"
        "2. Cấu trúc Prompt: Sử dụng Role (Chuyên viên CSKH), Context (danh mục 5 nhóm sự cố), Task (phân loại + đánh giá mức độ khẩn cấp) "
        "và 3 ví dụ Few-shot cho các ca giao thoa.\n"
        "3. Đánh giá & cải tiến: Đạt F1-score 89% trên 100 ticket mẫu; đề xuất thêm bước kiểm tra JSON schema tự động "
        "và chuyển về nhân viên khi điểm tự tin dưới ngưỡng."
    ),
    4: (
        "Thiết kế hệ thống Prompt tự động tạo câu hỏi kiểm tra đọc hiểu từ giáo trình PDF:\n"
        "1. Tình huống: Giảng viên cần bổ sung ngân hàng câu hỏi luyện tập theo 3 mức độ nhận thức Bloom.\n"
        "2. Cấu trúc Prompt: Kết hợp R-C-T-F, ngữ cảnh trích xuất từ từng chương tài liệu, kèm 2 mẫu câu hỏi chuẩn "
        "có giải thích rõ vì sao các phương án nhiễu sai.\n"
        "3. Đánh giá & cải tiến: Rút ngắn thời gian soạn đề từ 3 giờ xuống 35 phút; cải tiến bằng ràng buộc bắt buộc "
        "trích dẫn số trang tài liệu gốc để chống ảo giác kiến thức."
    ),
    5: (
        "Ứng dụng Prompt Engineering hỗ trợ review Pull Request cho nhóm sinh viên làm đồ án:\n"
        "1. Tình huống: Nhóm 5 sinh viên thường bỏ sót lỗi xử lý ngoại lệ và đặt tên biến thiếu nhất quán.\n"
        "2. Cấu trúc Prompt: Role (Tech Lead Python), Context (git diff và quy ước Ruff/Clean Code), Task (liệt kê lỗi nghiêm trọng trước), "
        "Format (danh sách theo mức độ Critical/Warning/Suggestion kèm 2 ví dụ mẫu).\n"
        "3. Đánh giá & cải tiến: Phát hiện sớm 80% lỗi cơ bản trước khi giảng viên chấm; tối ưu thêm bằng cách giới hạn "
        "phạm vi diff từng file để tránh quá tải ngữ cảnh."
    ),
    6: (
        "Xây dựng bộ Prompt dịch thuật và chuẩn hóa thuật ngữ chuyên ngành AI song ngữ Anh–Việt:\n"
        "1. Tình huống: Sinh viên đọc tài liệu nghiên cứu tiếng Anh thường gặp dịch máy thiếu nhất quán thuật ngữ.\n"
        "2. Cấu trúc Prompt: Cung cấp bảng từ điển thuật ngữ cố định trong Context (ví dụ: Hallucination -> Ảo giác thông tin), "
        "kèm 2 đoạn dịch mẫu Few-shot giữ nguyên công thức toán và tên riêng.\n"
        "3. Đánh giá & cải tiến: Bản dịch tự nhiên và giữ nguyên cấu trúc Markdown; đề xuất bổ sung vòng tự kiểm tra "
        "(self-critique) để rà soát lỗi sót thuật ngữ sau khi dịch."
    ),
    7: (
        "Ứng dụng Prompt Engineering tạo kế hoạch học tập cá nhân hóa trong 4 tuần:\n"
        "1. Tình huống: Người đi làm chuyển ngành cần lộ trình học Python & AI với quỹ thời gian 1.5 giờ/ngày.\n"
        "2. Cấu trúc Prompt: Role (Cố vấn học tập), Context (trình độ hiện tại + lịch rảnh), Task (lập kế hoạch theo từng ngày kèm mốc kiểm tra), "
        "Format (bảng Markdown 4 tuần + 1 ví dụ mẫu Tuần 1).\n"
        "3. Đánh giá & cải tiến: Kế hoạch bám sát lịch thực tế, tuy nhiên cần bổ sung thêm ràng buộc về ngày nghỉ dự phòng "
        "để tránh học viên bị quá tải giữa chừng."
    ),
    8: (
        "Ứng dụng Prompt Engineering để chuyển đổi mô tả nghiệp vụ thành kịch bản kiểm thử E2E:\n"
        "1. Tình huống: Đội QA cần viết test case Playwright từ tài liệu đặc tả người dùng bằng tiếng Việt.\n"
        "2. Cấu trúc Prompt: Áp dụng R-C-T-F cùng 2 ví dụ Few-shot chuyển đổi User Story thành bảng Given-When-Then "
        "bao phủ cả luồng chuẩn và biên lỗi.\n"
        "3. Đánh giá & cải tiến: Giúp tăng 40% độ phủ ca kiểm thử biên; cần tiếp tục tinh chỉnh prompt để loại bỏ "
        "các kịch bản trùng lặp giữa các màn hình."
    ),
    9: (
        "Thiết kế Prompt hỗ trợ tóm tắt bài báo khoa học cho nhóm nghiên cứu sinh viên:\n"
        "1. Tình huống: Nhóm cần sàng lọc nhanh 20 bài báo về RAG mỗi tuần để chọn tài liệu đọc sâu.\n"
        "2. Cấu trúc Prompt: Role (Trợ lý nghiên cứu), Context (Abstract + Conclusion của bài báo), "
        "Task (rút trích bài toán, phương pháp, tập dữ liệu và hạn chế chính), Format (JSON chuẩn hóa kèm 1 mẫu ví dụ).\n"
        "3. Đánh giá & cải tiến: Tiết kiệm đáng kể thời gian lọc tài liệu; bước cải tiến tiếp theo là yêu cầu AI "
        "đánh dấu rõ phần nào không được đề cập trong bài báo."
    ),
    10: (
        "Ứng dụng Prompt Engineering tự động chuẩn hóa mô tả sản phẩm thương mại điện tử:\n"
        "1. Tình huống: Cửa hàng sách giáo trình cần viết mô tả thống nhất cho 150 đầu sách kỹ thuật.\n"
        "2. Cấu trúc Prompt: Áp dụng R-C-T-F với 2 mẫu mô tả chuẩn gồm đối tượng phù hợp, nội dung nổi bật và lợi ích sau khi đọc.\n"
        "3. Đánh giá & cải tiến: Giọng văn đồng bộ và rõ ràng hơn 70%; đề xuất thêm kiểm tra độ dài tối đa 180 từ "
        "để hiển thị đẹp trên thiết bị di động."
    ),
    12: (
        "Ứng dụng Prompt Engineering xây dựng trợ lý giải thích lỗi SQL cho người mới học:\n"
        "1. Tình huống: Học viên thường bối rối trước thông báo lỗi cú pháp và kiểu dữ liệu của PostgreSQL.\n"
        "2. Cấu trúc Prompt: Role (Trợ giảng SQL), Context (câu truy vấn + thông báo lỗi gốc + lược đồ bảng), "
        "Task (chỉ ra nguyên nhân và gợi ý sửa không đưa ngay đáp án đầy đủ), kèm 2 ví dụ Few-shot.\n"
        "3. Đánh giá & cải tiến: Giúp học viên tự sửa lỗi hiệu quả hơn; cải tiến bằng cách yêu cầu giải thích "
        "bằng tiếng Việt dễ hiểu, tránh thuật ngữ quá hàn lâm."
    ),
}

_REVIEWS: dict[int, tuple[int, str, bool, int]] = {
    1: (
        5,
        "Khóa học rất thực chiến! Công thức R-C-T-F và bài lab Python giúp mình chuẩn hóa ngay bộ prompt dùng cho công việc hằng ngày.",
        True,
        11,
    ),
    2: (
        5,
        "Nội dung cô đọng, dễ hiểu, phần chấm chéo đồng cấp giúp mình học thêm nhiều cách viết prompt sáng tạo từ các bạn học khác.",
        True,
        9,
    ),
    3: (
        4,
        "Bài giảng chất lượng và có hệ thống kiểm tra tự động rõ ràng. Mong khóa học bổ sung thêm bài thực hành về RAG nâng cao.",
        True,
        6,
    ),
    4: (
        5,
        "Trợ lý học tập AI kèm phụ đề tiếng Việt rất mượt. Mình hoàn thành chứng chỉ sau 1 tuần và đã đưa ngay vào hồ sơ LinkedIn.",
        True,
        14,
    ),
    5: (
        4,
        "Cấu trúc tuần học hợp lý, phần bài tập tự luận được giảng viên nhận xét rất chi tiết theo từng tiêu chí Rubric.",
        True,
        5,
    ),
    6: (
        5,
        "Từ người chưa từng học Prompt Engineering mình đã biết cách kết hợp Few-shot và ràng buộc định dạng để giảm ảo giác AI rõ rệt.",
        True,
        8,
    ),
    7: (
        5,
        "Đang học đến bài chấm chéo nhưng phải đánh giá 5 sao vì bài đọc R-C-T-F và bài lab Python thiết kế cực kỳ trực quan.",
        False,
        4,
    ),
    8: (
        4,
        "Khóa học rất sát thực tế công việc QA và phân tích dữ liệu, video ngắn gọn đi thẳng vào trọng tâm.",
        False,
        3,
    ),
}

_PERSONAL_NOTES: list[tuple[int, str, str, str, int]] = [
    (
        1,
        PUB_READING_ID,
        "Role (Vai trò) - Context (Ngữ cảnh) - Task (Nhiệm vụ) - Format (Định dạng)",
        "Ghi nhớ luôn tách rõ 4 khối khi viết system prompt cho trợ lý học tập.",
        0,
    ),
    (
        2,
        PUB_VIDEO_ID,
        "Kỹ thuật Few-shot Prompting giúp mô hình bám sát tiêu chuẩn chuyên môn",
        "Đưa 2–3 ví dụ input/output chuẩn giúp giảm lỗi định dạng JSON đáng kể.",
        16,
    ),
    (
        7,
        PUB_LAB_ID,
        "loại bỏ khoảng trắng thừa và trả về chuỗi định dạng [<role>] <task>",
        "Nhớ dùng .strip() cho cả role và task để vượt qua hidden test case.",
        0,
    ),
    (
        13,
        PUB_LAB_ID,
        "format_prompt(role: str, task: str) -> str",
        "Cần kiểm tra lại test ẩn vì lần nộp đầu chỉ đạt 2/3 test case.",
        0,
    ),
    (
        14,
        PUB_READING_ID,
        "Format (Định dạng): Bảng biểu, JSON, hoặc danh sách gạch đầu dòng",
        "Thử áp dụng mẫu Format bằng bảng Markdown cho báo cáo thực tập tuần tới.",
        0,
    ),
    (
        15,
        PUB_VIDEO_ID,
        "cấu trúc câu lệnh rõ ngữ cảnh, vai trò và định dạng đầu ra",
        "Đoạn giải thích 00:06–00:14 rất súc tích, cần xem lại trước khi làm bài tự luận.",
        10,
    ),
    (
        16,
        PUB_READING_ID,
        "Context (Ngữ cảnh): Cung cấp dữ liệu đầu vào và đối tượng người đọc",
        "Nêu rõ đối tượng người đọc giúp AI tự điều chỉnh độ khó từ vựng phù hợp.",
        0,
    ),
    (
        17,
        PUB_VIDEO_ID,
        "giảm ảo giác thông tin",
        "Luôn yêu cầu AI nói rõ 'không có thông tin trong tài liệu' thay vì đoán.",
        18,
    ),
    (
        18,
        PUB_READING_ID,
        "Một câu lệnh chất lượng cao cho AI nên hội tụ đủ 4 yếu tố",
        "Đã ghi chú lại checklist 4 bước để áp dụng ngay cho đồ án môn học.",
        0,
    ),
    (
        19,
        PUB_VIDEO_ID,
        "Chào mừng bạn đến với khóa học Ứng dụng AI và Prompt Engineering Thực chiến",
        "Bắt đầu học từ tuần này, mục tiêu hoàn thành toàn bộ khóa trong 7 ngày.",
        5,
    ),
    (
        20,
        PUB_VIDEO_ID,
        "cách cấu trúc câu lệnh rõ ngữ cảnh",
        "Mới xem được hơn nửa video, tối nay sẽ xem tiếp phần Few-shot và làm bài đọc.",
        12,
    ),
]


def _iso_days_ago(
    now_dt: datetime, days_ago: int, *, hour: int = 10, minute: int = 0
) -> str:
    dt = (now_dt - timedelta(days=days_ago)).replace(
        hour=hour, minute=minute, second=0, microsecond=0
    )
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def _build_peer_review_criteria(
    scores: tuple[float, float, float],
    comments: tuple[str, str, str],
) -> tuple[dict[str, Any], float]:
    items = []
    total_given = 0.0
    max_possible = 0.0
    for idx, (cid, title, max_score) in enumerate(PEER_RUBRIC_CRITERIA):
        score_given = float(scores[idx])
        total_given += score_given
        max_possible += max_score
        items.append(
            {
                "criteria_id": cid,
                "title": title,
                "max_score": max_score,
                "score_given": score_given,
                "feedback": str(comments[idx]),
            }
        )
    total_percent = round((total_given / max_possible) * 100.0, 2)
    return {"items": items}, total_percent


async def _upsert_vnpay_purchase(
    session: AsyncSession,
    *,
    student: _StudentSpec,
    paid_at_iso: str,
    pay_date_str: str,
) -> None:
    order_id = f"demo-e2e-order-stu-{student.index:02d}"
    txn_ref = f"DEMOE2ECOHORT{student.index:02d}"
    txn_no = f"148921{student.index:02d}"
    bank_codes = ("NCB", "VCB", "TCB", "MBBANK", "BIDV")
    bank_code = bank_codes[student.index % len(bank_codes)]

    await session.merge(
        PaymentOrderModel(
            id=order_id,
            user_id=student.user_id,
            target_type="COURSE",
            target_id=DEMO_COURSE_PUBLISHED_ID,
            plan_type="NONE",
            amount=COURSE_PRICE_VND,
            currency="VND",
            status="COMPLETED",
            vnp_txn_ref=txn_ref,
            created_at=paid_at_iso,
            updated_at=paid_at_iso,
            transaction_id=txn_no,
            paid_at=paid_at_iso,
            error_message="",
        )
    )
    await session.flush()
    await session.merge(
        PaymentTransactionModel(
            id=f"demo-e2e-tx-stu-{student.index:02d}",
            order_id=order_id,
            vnp_transaction_no=txn_no,
            vnp_response_code="00",
            vnp_bank_code=bank_code,
            vnp_pay_date=pay_date_str,
            raw_payload=json.dumps(
                {
                    "vnp_TxnRef": txn_ref,
                    "vnp_TransactionNo": txn_no,
                    "vnp_ResponseCode": "00",
                    "vnp_Amount": str(int(COURSE_PRICE_VND) * 100),
                    "vnp_BankCode": bank_code,
                }
            ),
            created_at=paid_at_iso,
        )
    )
    await session.merge(
        CoursePurchaseModel(
            id=f"demo-e2e-purchase-stu-{student.index:02d}",
            user_id=student.user_id,
            course_id=DEMO_COURSE_PUBLISHED_ID,
            amount=COURSE_PRICE_VND,
            currency="VND",
            status="COMPLETED",
            payment_method="VNPAY",
            created_at=paid_at_iso,
        )
    )


async def _upsert_study_activity(
    session: AsyncSession,
    *,
    now_dt: datetime,
    student: _StudentSpec,
    item_durations: list[tuple[str, int]],
    video_max_watched: int,
) -> None:
    """Seed LearningItemProgressModel, daily study records, and streak for a student."""
    today: date = now_dt.date()
    total_seconds = sum(sec for _, sec in item_durations)
    num_days = max(1, min(student.streak_days, len(item_durations)))

    daily_totals: dict[date, int] = {}
    for pos, (item_id, secs) in enumerate(item_durations):
        # Spread items backward from last_active_days_ago across active study days
        day_offset = student.last_active_days_ago + (num_days - 1 - (pos % num_days))
        study_day = today - timedelta(days=day_offset)
        studied_iso = _iso_days_ago(
            now_dt, day_offset, hour=9 + (pos % 10), minute=(student.index * 7) % 60
        )

        is_video = item_id == PUB_VIDEO_ID
        await session.merge(
            LearningItemProgressModel(
                user_id=student.user_id,
                item_id=item_id,
                course_id=DEMO_COURSE_PUBLISHED_ID,
                time_spent_seconds=secs,
                last_studied_at=studied_iso,
                last_position_seconds=video_max_watched if is_video else 0,
                max_watched_seconds=video_max_watched if is_video else 0,
                video_duration_seconds=300 if is_video else 0,
                position_updated_at=studied_iso if is_video else "",
            )
        )
        await session.merge(
            DailyCourseItemRecordModel(
                user_id=student.user_id,
                course_id=DEMO_COURSE_PUBLISHED_ID,
                study_date=study_day,
                item_id=item_id,
                seconds_spent=secs,
                last_studied_at=studied_iso,
            )
        )
        daily_totals[study_day] = daily_totals.get(study_day, 0) + secs

    for study_day, day_secs in daily_totals.items():
        await session.merge(
            DailyLearningRecordModel(
                user_id=student.user_id,
                study_date=study_day,
                total_seconds=day_secs,
                is_streak_qualified=day_secs >= 300,
            )
        )

    last_active_date = today - timedelta(days=student.last_active_days_ago)
    await session.merge(
        UserLearningStreakModel(
            user_id=student.user_id,
            current_streak=student.streak_days
            if student.last_active_days_ago <= 1
            else 0,
            longest_streak=max(student.streak_days, len(daily_totals)),
            last_active_date=last_active_date,
            total_study_seconds=total_seconds,
            updated_at=_iso_days_ago(now_dt, student.last_active_days_ago, hour=20),
        )
    )


async def seed_demo_e2e_cohort(
    session: AsyncSession,
    *,
    partner_name: str,
    partner_logo_url: str,
    signer_name: str,
    signer_title: str,
    signature_image_url: str,
    encrypted_private_key_pem: str,
) -> None:
    """Idempotently seed 20 realistic Vietnamese learners + cohort data for demo-e2e-course-published."""
    now_dt = datetime.now(UTC)
    pw_hash = hash_password(DEMO_PASSWORD_PLAIN)

    # 1. Upsert all 20 learner accounts (students 11 & 12 hold Enterprise Seat DEMO-E2E-SEAT-2026)
    for student in _STUDENTS:
        has_seat = student.index in (11, 12)
        seat_assigned_iso = (
            _iso_days_ago(now_dt, student.enrolled_days_ago, hour=8, minute=30)
            if has_seat
            else None
        )
        await session.merge(
            UserModel(
                id=student.user_id,
                email=student.email,
                full_name=student.full_name,
                role=UserRole.LEARNER,
                avatar_url=f"https://api.dicebear.com/7.x/avataaars/svg?seed={student.avatar_seed}",
                enterprise_seat_key=DEMO_SEAT_KEY if has_seat else None,
                seat_assigned_at=seat_assigned_iso,
                password_hash=pw_hash,
            )
        )

    await session.flush()

    # Recompute Enterprise License used_seats dynamically from actual assigned users
    actual_used_seats = (
        await session.execute(
            select(func.count(UserModel.id)).where(
                UserModel.enterprise_seat_key == DEMO_SEAT_KEY
            )
        )
    ).scalar_one()
    await session.merge(
        EnterpriseLicenseModel(
            key=DEMO_SEAT_KEY,
            organization_id=DEMO_PARTNER_ID,
            partner_name=partner_name,
            total_seats=50,
            used_seats=int(actual_used_seats),
            is_active=True,
            scope_type="ALL_COURSES",
            allowed_course_ids=[],
        )
    )
    await session.flush()

    # 2. Purchases (VNPay) for students 01–10 and 13–15
    vnpay_student_indices = set(range(1, 11)) | {13, 14, 15}
    for student in _STUDENTS:
        if student.index in vnpay_student_indices:
            paid_dt = now_dt - timedelta(days=student.enrolled_days_ago)
            await _upsert_vnpay_purchase(
                session,
                student=student,
                paid_at_iso=_iso_days_ago(
                    now_dt, student.enrolled_days_ago, hour=8, minute=15 + student.index
                ),
                pay_date_str=paid_dt.strftime("%Y%m%d081500"),
            )
    await session.flush()

    # 3. Learning progress, item time tracking, quizzes, labs, essays, certificates
    for student in _STUDENTS:
        idx = student.index
        enrolled_iso = _iso_days_ago(now_dt, student.enrolled_days_ago, hour=9)
        last_access_iso = _iso_days_ago(now_dt, student.last_active_days_ago, hour=19)
        var = idx * 17

        # Determine completed items & item study durations per segment
        if 1 <= idx <= 6:
            # Completers: 7/7 (100%)
            completed_items = list(ALL_SEVEN_ITEMS)
            progress_pct = 100.0
            completed_at_iso: str | None = last_access_iso
            last_item_id = PUB_GRADED_ID
            video_watched = 300
            item_durations = [
                (PUB_VIDEO_ID, 300 + (var % 65)),
                (PUB_READING_ID, 195 + (var % 55)),
                (PUB_PRACTICE_ID, 165 + (var % 45)),
                (PUB_LAB_ID, 340 + (var % 110)),
                (PUB_ESSAY_ID, 640 + (var % 140)),
                (PUB_PEER_REVIEW_ID, 780 + (var % 160)),
                (PUB_GRADED_ID, 420 + (var % 120)),
            ]
        elif idx in (7, 8):
            # Active late-stage: 5/7 (71.4%), submitted peer review (waiting for peer reviews)
            completed_items = [
                PUB_VIDEO_ID,
                PUB_READING_ID,
                PUB_PRACTICE_ID,
                PUB_LAB_ID,
                PUB_ESSAY_ID,
            ]
            progress_pct = 71.4
            completed_at_iso = None
            last_item_id = PUB_PEER_REVIEW_ID
            video_watched = 300
            item_durations = [
                (PUB_VIDEO_ID, 310 + (var % 40)),
                (PUB_READING_ID, 210 + (var % 35)),
                (PUB_PRACTICE_ID, 190 + (var % 30)),
                (PUB_LAB_ID, 360 + (var % 80)),
                (PUB_ESSAY_ID, 620 + (var % 90)),
                (PUB_PEER_REVIEW_ID, 540 + (var % 75)),
            ]
        elif idx == 9:
            # Active late-stage: 4/7 (57.1%), submitted peer review (0 reviews so far)
            completed_items = [
                PUB_VIDEO_ID,
                PUB_READING_ID,
                PUB_PRACTICE_ID,
                PUB_LAB_ID,
            ]
            progress_pct = 57.1
            completed_at_iso = None
            last_item_id = PUB_PEER_REVIEW_ID
            video_watched = 300
            item_durations = [
                (PUB_VIDEO_ID, 305),
                (PUB_READING_ID, 200),
                (PUB_PRACTICE_ID, 175),
                (PUB_LAB_ID, 410),
                (PUB_PEER_REVIEW_ID, 490),
            ]
        elif idx == 10:
            # Active late-stage: 5/7 (71.4%), submitted instructor essay (waiting in Instructor Queue)
            completed_items = [
                PUB_VIDEO_ID,
                PUB_READING_ID,
                PUB_PRACTICE_ID,
                PUB_LAB_ID,
                PUB_PEER_REVIEW_ID,
            ]
            progress_pct = 71.4
            completed_at_iso = None
            last_item_id = PUB_ESSAY_ID
            video_watched = 300
            item_durations = [
                (PUB_VIDEO_ID, 320),
                (PUB_READING_ID, 215),
                (PUB_PRACTICE_ID, 180),
                (PUB_LAB_ID, 390),
                (PUB_PEER_REVIEW_ID, 710),
                (PUB_ESSAY_ID, 580),
            ]
        elif idx == 11:
            # Enterprise Seat, 4/7 (57.1%), submitted instructor essay (waiting in Instructor Queue)
            completed_items = [
                PUB_VIDEO_ID,
                PUB_READING_ID,
                PUB_PRACTICE_ID,
                PUB_LAB_ID,
            ]
            progress_pct = 57.1
            completed_at_iso = None
            last_item_id = PUB_ESSAY_ID
            video_watched = 300
            item_durations = [
                (PUB_VIDEO_ID, 300),
                (PUB_READING_ID, 190),
                (PUB_PRACTICE_ID, 160),
                (PUB_LAB_ID, 355),
                (PUB_ESSAY_ID, 520),
            ]
        elif idx == 12:
            # Enterprise Seat, 6/7 (85.7%), failed graded quiz attempt 1 (66.7%)
            completed_items = [
                PUB_VIDEO_ID,
                PUB_READING_ID,
                PUB_PRACTICE_ID,
                PUB_LAB_ID,
                PUB_ESSAY_ID,
                PUB_PEER_REVIEW_ID,
            ]
            progress_pct = 85.7
            completed_at_iso = None
            last_item_id = PUB_GRADED_ID
            video_watched = 300
            item_durations = [
                (PUB_VIDEO_ID, 315),
                (PUB_READING_ID, 205),
                (PUB_PRACTICE_ID, 185),
                (PUB_LAB_ID, 370),
                (PUB_ESSAY_ID, 610),
                (PUB_PEER_REVIEW_ID, 735),
                (PUB_GRADED_ID, 395),
            ]
        elif idx in (13, 14):
            # Mid-course (VNPay): 3/7 (42.9%), partial-pass Lab (66.7%, missing .strip())
            completed_items = [PUB_VIDEO_ID, PUB_READING_ID, PUB_PRACTICE_ID]
            progress_pct = 42.9
            completed_at_iso = None
            last_item_id = PUB_LAB_ID
            video_watched = 300
            item_durations = [
                (PUB_VIDEO_ID, 300 + (var % 30)),
                (PUB_READING_ID, 185 + (var % 40)),
                (PUB_PRACTICE_ID, 170 + (var % 30)),
                (PUB_LAB_ID, 290 + (var % 60)),
            ]
        elif idx == 15:
            # Mid-course (VNPay): 4/7 (57.1%), passed Lab
            completed_items = [
                PUB_VIDEO_ID,
                PUB_READING_ID,
                PUB_PRACTICE_ID,
                PUB_LAB_ID,
            ]
            progress_pct = 57.1
            completed_at_iso = None
            last_item_id = PUB_LAB_ID
            video_watched = 300
            item_durations = [
                (PUB_VIDEO_ID, 312),
                (PUB_READING_ID, 220),
                (PUB_PRACTICE_ID, 195),
                (PUB_LAB_ID, 420),
            ]
        elif idx == 16:
            # Mid-course (Audit): 3/7 (42.9%)
            completed_items = [PUB_VIDEO_ID, PUB_READING_ID, PUB_PRACTICE_ID]
            progress_pct = 42.9
            completed_at_iso = None
            last_item_id = PUB_PRACTICE_ID
            video_watched = 300
            item_durations = [
                (PUB_VIDEO_ID, 300),
                (PUB_READING_ID, 195),
                (PUB_PRACTICE_ID, 165),
            ]
        elif idx == 17:
            # Mid-course (Audit): 2/7 (28.6%)
            completed_items = [PUB_VIDEO_ID, PUB_READING_ID]
            progress_pct = 28.6
            completed_at_iso = None
            last_item_id = PUB_READING_ID
            video_watched = 300
            item_durations = [
                (PUB_VIDEO_ID, 305),
                (PUB_READING_ID, 180),
            ]
        elif idx == 18:
            # New / Audit: 2/7 (28.6%), finished Video + Reading
            completed_items = [PUB_VIDEO_ID, PUB_READING_ID]
            progress_pct = 28.6
            completed_at_iso = None
            last_item_id = PUB_READING_ID
            video_watched = 300
            item_durations = [
                (PUB_VIDEO_ID, 300),
                (PUB_READING_ID, 165),
            ]
        elif idx == 19:
            # New / Audit: 1/7 (14.3%), finished Video
            completed_items = [PUB_VIDEO_ID]
            progress_pct = 14.3
            completed_at_iso = None
            last_item_id = PUB_VIDEO_ID
            video_watched = 300
            item_durations = [(PUB_VIDEO_ID, 300)]
        else:
            # Student 20 — New / Audit: 1/7 (14.3%), partially watched Video (180/300s) + finished Reading
            completed_items = [PUB_READING_ID]
            progress_pct = 14.3
            completed_at_iso = None
            last_item_id = PUB_VIDEO_ID
            video_watched = 180
            item_durations = [
                (PUB_VIDEO_ID, 180),
                (PUB_READING_ID, 175),
            ]

        await session.merge(
            LearningProgressModel(
                id=f"{student.user_id}:{DEMO_COURSE_PUBLISHED_ID}",
                user_id=student.user_id,
                course_id=DEMO_COURSE_PUBLISHED_ID,
                overall_progress_percent=progress_pct,
                completed_item_ids=completed_items,
                enrolled_at=enrolled_iso,
                last_accessed_at=last_access_iso,
                last_accessed_item_id=last_item_id,
                completed_at=completed_at_iso,
            )
        )
        await _upsert_study_activity(
            session,
            now_dt=now_dt,
            student=student,
            item_durations=item_durations,
            video_max_watched=video_watched,
        )

        # Practice Quiz submissions for students 01–16
        if idx <= 16:
            await session.merge(
                QuizSubmissionModel(
                    id=f"demo-e2e-sub-practice-stu-{idx:02d}",
                    user_id=student.user_id,
                    item_id=PUB_PRACTICE_ID,
                    selected_option_indexes=[0, 0],
                    score_percent=100.0,
                    passed=True,
                    attempt_number=1,
                    created_at=_iso_days_ago(
                        now_dt, max(1, student.enrolled_days_ago - 2), hour=11
                    ),
                )
            )

        # Graded Quiz submissions for Completers (01–06) + Student 12 (failed 66.7%)
        if 1 <= idx <= 6:
            if idx in (3, 5):
                # Attempt 1 failed (66.7%) -> Attempt 2 passed (100.0%) for realistic analytics variance
                await session.merge(
                    QuizSubmissionModel(
                        id=f"demo-e2e-sub-graded-stu-{idx:02d}-a1",
                        user_id=student.user_id,
                        item_id=PUB_GRADED_ID,
                        selected_option_indexes=[0, 0, 1],
                        score_percent=66.7,
                        passed=False,
                        attempt_number=1,
                        created_at=_iso_days_ago(
                            now_dt, student.last_active_days_ago + 1, hour=14
                        ),
                    )
                )
                await session.merge(
                    QuizSubmissionModel(
                        id=f"demo-e2e-sub-graded-stu-{idx:02d}-a2",
                        user_id=student.user_id,
                        item_id=PUB_GRADED_ID,
                        selected_option_indexes=[0, 0, 0],
                        score_percent=100.0,
                        passed=True,
                        attempt_number=2,
                        created_at=_iso_days_ago(
                            now_dt, student.last_active_days_ago, hour=16
                        ),
                    )
                )
            else:
                await session.merge(
                    QuizSubmissionModel(
                        id=f"demo-e2e-sub-graded-stu-{idx:02d}-a1",
                        user_id=student.user_id,
                        item_id=PUB_GRADED_ID,
                        selected_option_indexes=[0, 0, 0],
                        score_percent=100.0,
                        passed=True,
                        attempt_number=1,
                        created_at=_iso_days_ago(
                            now_dt, student.last_active_days_ago, hour=15
                        ),
                    )
                )
        elif idx == 12:
            await session.merge(
                QuizSubmissionModel(
                    id="demo-e2e-sub-graded-stu-12-a1",
                    user_id=student.user_id,
                    item_id=PUB_GRADED_ID,
                    selected_option_indexes=[0, 1, 0],
                    score_percent=66.7,
                    passed=False,
                    attempt_number=1,
                    created_at=_iso_days_ago(now_dt, 1, hour=17, minute=30),
                )
            )

        # Lab submissions: 01–12 & 15 passed (100%), 13–14 partial pass (66.7%, missing .strip())
        if idx <= 12 or idx == 15:
            solution = _PASSING_LAB_SOLUTIONS[idx % len(_PASSING_LAB_SOLUTIONS)]
            await session.merge(
                LabSubmissionModel(
                    id=f"demo-e2e-sub-lab-stu-{idx:02d}",
                    user_id=student.user_id,
                    item_id=PUB_LAB_ID,
                    source_code=solution,
                    language="python",
                    score_percent=100.0,
                    passed=True,
                    total_test_cases=3,
                    passed_test_cases=3,
                    test_logs="[PASS] Test Case #1\n[PASS] Test Case #2\n[PASS] Test Case #3: [Hidden]",
                    created_at=_iso_days_ago(
                        now_dt, max(1, student.enrolled_days_ago - 3), hour=14
                    ),
                )
            )
        elif idx in (13, 14):
            await session.merge(
                LabSubmissionModel(
                    id=f"demo-e2e-sub-lab-stu-{idx:02d}",
                    user_id=student.user_id,
                    item_id=PUB_LAB_ID,
                    source_code=_PARTIAL_LAB_SOLUTION,
                    language="python",
                    score_percent=66.7,
                    passed=False,
                    total_test_cases=3,
                    passed_test_cases=2,
                    test_logs=(
                        "[PASS] Test Case #1\n"
                        "[PASS] Test Case #2\n"
                        "[FAIL] Test Case #3: [Hidden] Expected '[AI] Tom tat', got '[  AI  ]   Tom tat  '"
                    ),
                    created_at=_iso_days_ago(
                        now_dt, student.last_active_days_ago, hour=16
                    ),
                )
            )

        # Instructor-graded Essay submissions (PUB_ESSAY_ID)
        if idx in _INSTRUCTOR_ESSAYS:
            essay_text, score, rubric_scores, staff_fb = _INSTRUCTOR_ESSAYS[idx]
            submitted_iso = _iso_days_ago(
                now_dt, max(2, student.enrolled_days_ago - 4), hour=15
            )
            published_iso = _iso_days_ago(
                now_dt, max(1, student.enrolled_days_ago - 5), hour=10
            )
            await session.merge(
                PeerAssignmentSubmissionModel(
                    id=f"demo-e2e-sub-essay-stu-{idx:02d}",
                    user_id=student.user_id,
                    item_id=PUB_ESSAY_ID,
                    submission_url=f"https://lmsaiplatform.click/portfolio/stu-{idx:02d}-essay",
                    text_content=essay_text,
                    created_at=submitted_iso,
                    final_score=score,
                    graded_by_staff=True,
                    attempt_number=1,
                    staff_feedback=staff_fb,
                    graded_by_user_id=DEMO_INSTRUCTOR_ID,
                    grader_role="INSTRUCTOR",
                    grade_source="INSTRUCTOR",
                    rubric_scores_json=rubric_scores,
                    published_at=published_iso,
                    status="PUBLISHED",
                    review_duty_status="NOT_APPLICABLE",
                )
            )
        elif idx in _PENDING_INSTRUCTOR_ESSAYS:
            # Students 10 & 11: SUBMITTED waiting in Instructor Grading Queue for live Studio grading demo
            await session.merge(
                PeerAssignmentSubmissionModel(
                    id=f"demo-e2e-sub-essay-stu-{idx:02d}",
                    user_id=student.user_id,
                    item_id=PUB_ESSAY_ID,
                    submission_url=f"https://lmsaiplatform.click/portfolio/stu-{idx:02d}-essay",
                    text_content=_PENDING_INSTRUCTOR_ESSAYS[idx],
                    created_at=_iso_days_ago(
                        now_dt, student.last_active_days_ago, hour=13
                    ),
                    final_score=None,
                    graded_by_staff=False,
                    attempt_number=1,
                    staff_feedback=None,
                    graded_by_user_id=None,
                    grader_role=None,
                    grade_source="INSTRUCTOR",
                    rubric_scores_json={},
                    published_at=None,
                    status="SUBMITTED",
                    review_duty_status="NOT_APPLICABLE",
                )
            )

        # Verified Certificates for Completers (01–06) with real ECDSA-signed OpenBadges v2
        if 1 <= idx <= 6:
            cert_id = f"CERT-DEMOE2E-{idx:02d}"
            issue_dt = now_dt - timedelta(days=student.last_active_days_ago)
            issue_date = issue_dt.strftime(CERTIFICATE_ISSUE_DATE_FORMAT)
            verification_url = f"/verify/{cert_id}"
            qr_code_url = _generate_qr_svg_data_uri(verification_url)
            open_badges = _build_and_sign_open_badges(
                cert_id=cert_id,
                email=student.email,
                title=DEMO_COURSE_PUBLISHED_TITLE,
                description=f"Chứng nhận xác thực hoàn thành khóa học {DEMO_COURSE_PUBLISHED_TITLE}",
                criteria_path=f"/courses/{DEMO_COURSE_PUBLISHED_ID}",
                partner_name=partner_name,
                qr_code_url=qr_code_url,
                encrypted_private_key_pem=encrypted_private_key_pem,
                badge_label="Verified Certificate",
            )
            await session.merge(
                CertificateModel(
                    certificate_id=cert_id,
                    user_id=student.user_id,
                    course_id=DEMO_COURSE_PUBLISHED_ID,
                    learner_name=student.full_name,
                    course_title=DEMO_COURSE_PUBLISHED_TITLE,
                    partner_name=partner_name,
                    partner_logo_url=partner_logo_url,
                    issue_date=issue_date,
                    verification_url=verification_url,
                    qr_code_url=qr_code_url,
                    open_badges_json_ld=open_badges,
                    is_revoked=False,
                    revoked_reason="",
                    specialization_id=None,
                    completed_course_titles=[],
                    signer_name=signer_name,
                    signer_title=signer_title,
                    signature_image_url=signature_image_url,
                )
            )

    await session.flush()

    # 4. Peer-Review Assignment Submissions (PUB_PEER_REVIEW_ID) & Peer Reviews
    # 4a. Completers 01–06 + Students 10 & 12 (PUBLISHED)
    published_peer_scores: dict[int, float] = {
        1: 93.3,
        2: 91.7,
        3: 88.3,
        4: 95.0,
        5: 86.7,
        6: 90.0,
        10: 88.3,
        12: 85.0,
    }
    for idx, final_score in published_peer_scores.items():
        student = _STUDENTS[idx - 1]
        sub_iso = _iso_days_ago(now_dt, max(2, student.enrolled_days_ago - 5), hour=11)
        pub_iso = _iso_days_ago(
            now_dt, max(1, student.last_active_days_ago + 1), hour=18
        )
        await session.merge(
            PeerAssignmentSubmissionModel(
                id=f"demo-e2e-sub-peer-stu-{idx:02d}",
                user_id=student.user_id,
                item_id=PUB_PEER_REVIEW_ID,
                submission_url=f"https://lmsaiplatform.click/portfolio/stu-{idx:02d}-peer",
                text_content=_PEER_SUBMISSION_ESSAYS[idx],
                created_at=sub_iso,
                final_score=final_score,
                graded_by_staff=False,
                attempt_number=1,
                grade_source="PEER_REVIEW",
                rubric_scores_json={},
                published_at=pub_iso,
                status="PUBLISHED",
                review_duty_status="COMPLETED",
            )
        )

    # 4b. Students 07–09: SUBMITTED in peer-review pool (waiting for peer reviews)
    for idx in (7, 8, 9):
        student = _STUDENTS[idx - 1]
        await session.merge(
            PeerAssignmentSubmissionModel(
                id=f"demo-e2e-sub-peer-stu-{idx:02d}",
                user_id=student.user_id,
                item_id=PUB_PEER_REVIEW_ID,
                submission_url=f"https://lmsaiplatform.click/portfolio/stu-{idx:02d}-peer",
                text_content=_PEER_SUBMISSION_ESSAYS[idx],
                created_at=_iso_days_ago(
                    now_dt, student.last_active_days_ago + 1, hour=14
                ),
                final_score=None,
                graded_by_staff=False,
                attempt_number=1,
                grade_source="PEER_REVIEW",
                rubric_scores_json={},
                published_at=None,
                status="SUBMITTED",
                review_duty_status="PENDING",
            )
        )

    # 4c. Cross-peer submission for demo-e2e-user-learner (Lê Minh Anh)
    await session.merge(
        PeerAssignmentSubmissionModel(
            id="demo-e2e-sub-peer-learner",
            user_id=DEMO_LEARNER_ID,
            item_id=PUB_PEER_REVIEW_ID,
            submission_url="https://lmsaiplatform.click/portfolio/demo-learner-peer",
            text_content=(
                "Ứng dụng Prompt Engineering xây dựng trợ lý tổng hợp ghi chú bài giảng:\n"
                "1. Tình huống: Sinh viên cần tóm tắt nhanh nội dung chính và danh sách câu hỏi tự kiểm tra sau mỗi buổi học.\n"
                "2. Cấu trúc R-C-T-F + Few-shot: Thiết lập Role (Trợ giảng đại học), Context (nội dung phụ đề bài giảng), "
                "Task (tóm tắt 5 ý cốt lõi + 3 câu hỏi ôn tập kèm 2 ví dụ chuẩn), Format (Markdown phân mục rõ ràng).\n"
                "3. Đánh giá & cải tiến: Thử nghiệm trên 10 bài giảng cho thấy tỷ lệ bám sát giáo trình đạt 94%; "
                "bổ sung quy tắc chỉ trích dẫn kiến thức có trong tài liệu để loại bỏ ảo giác thông tin."
            ),
            created_at=_iso_days_ago(now_dt, 3, hour=10),
            final_score=91.7,
            graded_by_staff=False,
            attempt_number=1,
            grade_source="PEER_REVIEW",
            rubric_scores_json={},
            published_at=_iso_days_ago(now_dt, 2, hour=16),
            status="PUBLISHED",
            review_duty_status="COMPLETED",
        )
    )
    await session.flush()

    # 4d. PeerReviewModel entries (all feedbacks >= 30 chars, realistic rubric scores)
    peer_reviews_spec: list[
        tuple[str, str, str, tuple[float, float, float], tuple[str, str, str], str, int]
    ] = [
        # Reviews ON demo-e2e-sub-peer-learner FROM students 01 & 02 (avg = 91.65 -> 91.7)
        (
            "demo-e2e-prev-stu01-on-learner",
            "demo-e2e-sub-peer-learner",
            "demo-e2e-student-01",
            (9.0, 9.0, 9.0),
            (
                "Tình huống tổng hợp ghi chú bài giảng rất sát nhu cầu thực tế của sinh viên.",
                "Áp dụng đầy đủ 4 thành phần R-C-T-F và có ví dụ Few-shot rõ ràng.",
                "Có số liệu thử nghiệm cụ thể và đề xuất chống ảo giác thông tin hợp lý.",
            ),
            "Bài làm trình bày mạch lạc, quy trình ứng dụng rõ ràng và có số liệu kiểm chứng thuyết phục.",
            2,
        ),
        (
            "demo-e2e-prev-stu02-on-learner",
            "demo-e2e-sub-peer-learner",
            "demo-e2e-student-02",
            (9.5, 9.5, 9.0),
            (
                "Bài toán thực tế, có đầu vào từ phụ đề bài giảng và đầu ra đo lường được.",
                "Cấu trúc prompt chặt chẽ, định dạng Markdown giúp dễ đọc và tái sử dụng.",
                "Phần đánh giá tỷ lệ bám sát 94% rất ấn tượng, có thể nêu thêm trường hợp lỗi biên.",
            ),
            "Giải pháp rất thực tiễn và dễ áp dụng ngay cho việc học hằng ngày. Bố cục rõ ràng, lập luận thuyết phục.",
            2,
        ),
        # Reviews FROM demo-e2e-user-learner ON students 01 & 02
        (
            "demo-e2e-prev-learner-on-stu01",
            "demo-e2e-sub-peer-stu-01",
            DEMO_LEARNER_ID,
            (9.5, 9.5, 9.0),
            (
                "Bài toán tóm tắt biên bản họp sprint rất thiết thực và tiết kiệm nhiều thời gian.",
                "Kết hợp R-C-T-F với chuẩn JSON giúp dễ tích hợp vào công cụ quản lý công việc.",
                "Quy tắc gắn nhãn khi thiếu người phụ trách là cách giảm ảo giác rất thông minh.",
            ),
            "Giải pháp tóm tắt biên bản họp rất thực tế, đặc biệt ấn tượng với cơ chế chống AI tự đoán tên thành viên.",
            2,
        ),
        (
            "demo-e2e-prev-learner-on-stu02",
            "demo-e2e-sub-peer-stu-02",
            DEMO_LEARNER_ID,
            (9.0, 9.5, 9.0),
            (
                "Tình huống rà soát 300 CV thực tập sinh có quy mô rõ ràng và tính ứng dụng cao.",
                "Ví dụ Few-shot theo công thức XYZ rất chuẩn, giúp AI hiểu rõ tiêu chuẩn viết lại CV.",
                "Yêu cầu trích dẫn câu gốc trong CV khắc phục rất tốt nhược điểm nhận xét chung chung.",
            ),
            "Ý tưởng trợ lý góp ý CV rất hữu ích cho sinh viên năm cuối, phần ví dụ Few-shot được thiết kế rất chỉn chu.",
            2,
        ),
        # Cross-peer reviews among Completers 01–06 (each gets 2 reviews total)
        (
            "demo-e2e-prev-stu03-on-stu01",
            "demo-e2e-sub-peer-stu-01",
            "demo-e2e-student-03",
            (9.5, 9.0, 9.5),
            (
                "Tình huống họp sprint quen thuộc với mọi nhóm phần mềm, mục tiêu đo lường rõ.",
                "Định dạng JSON và ví dụ mẫu rõ ràng, dễ kiểm thử tự động.",
                "Kết quả 92% trên 15 biên bản cho thấy tác giả đã kiểm chứng thực tế kỹ lưỡng.",
            ),
            "Bài làm đạt độ hoàn thiện cao, có kiểm thử thực tế trên 15 biên bản và hướng xử lý lỗi biên rõ ràng.",
            3,
        ),
        (
            "demo-e2e-prev-stu04-on-stu02",
            "demo-e2e-sub-peer-stu-02",
            "demo-e2e-student-04",
            (9.0, 9.0, 9.5),
            (
                "Giải quyết đúng bài toán quá tải review CV tại trung tâm hướng nghiệp.",
                "Cấu trúc R-C-T-F đầy đủ, tiêu chí đánh giá 5 cột rất trực quan.",
                "Phân tích rõ hạn chế khen chung chung và đưa ra giải pháp trích dẫn gốc hiệu quả.",
            ),
            "Cách tiếp cận rất bài bản, ví dụ công thức XYZ minh họa rõ sự khác biệt trước và sau khi tối ưu prompt.",
            3,
        ),
        (
            "demo-e2e-prev-stu01-on-stu03",
            "demo-e2e-sub-peer-stu-03",
            "demo-e2e-student-01",
            (9.0, 9.0, 8.5),
            (
                "Bài toán phân loại ticket CSKH rất thực tế cho hệ thống LMS quy mô lớn.",
                "3 ví dụ Few-shot cho ca giao thoa giúp mô hình phân biệt ranh giới rõ hơn.",
                "Có F1-score 89% và đề xuất fallback về nhân viên khi độ tự tin thấp rất hợp lý.",
            ),
            "Hệ thống phân loại ticket rõ ràng, có tư duy kỹ thuật tốt khi kết hợp kiểm tra JSON schema và ngưỡng tin cậy.",
            3,
        ),
        (
            "demo-e2e-prev-stu05-on-stu03",
            "demo-e2e-sub-peer-stu-03",
            "demo-e2e-student-05",
            (9.0, 8.5, 9.0),
            (
                "Ngữ cảnh vận hành thực tế, phân nhóm 5 loại sự cố dễ hiểu.",
                "Cấu trúc prompt đầy đủ, có thể bổ sung thêm ví dụ trường hợp đa ngôn ngữ.",
                "Hướng cải tiến kiểm tra schema tự động giúp giảm lỗi tích hợp hệ thống.",
            ),
            "Bài viết súc tích, chỉ số đánh giá rõ ràng và có hướng tối ưu khả thi cho môi trường vận hành thực tế.",
            2,
        ),
        (
            "demo-e2e-prev-stu02-on-stu04",
            "demo-e2e-sub-peer-stu-04",
            "demo-e2e-student-02",
            (9.5, 9.5, 9.5),
            (
                "Bài toán sinh câu hỏi trắc nghiệm từ PDF theo thang Bloom có giá trị sư phạm cao.",
                "R-C-T-F kết hợp giải thích phương án nhiễu giúp chất lượng câu hỏi vượt trội.",
                "Ràng buộc trích dẫn số trang tài liệu gốc là điểm cộng lớn về độ tin cậy.",
            ),
            "Một trong những bài làm xuất sắc nhất, kết hợp hài hòa giữa kiến thức sư phạm và kỹ thuật chống ảo giác.",
            2,
        ),
        (
            "demo-e2e-prev-stu06-on-stu04",
            "demo-e2e-sub-peer-stu-04",
            "demo-e2e-student-06",
            (9.5, 9.5, 9.5),
            (
                "Giảm thời gian soạn đề từ 3 giờ xuống 35 phút là hiệu quả đo lường rất rõ.",
                "Prompt có đầy đủ vai trò, ngữ cảnh chương học và mẫu câu hỏi chuẩn.",
                "Đề xuất trích dẫn số trang giúp giảng viên kiểm duyệt lại cực kỳ nhanh chóng.",
            ),
            "Nội dung sắc nét, hiệu quả đo lường rõ ràng và có giải pháp kiểm chứng nguồn tài liệu rất đáng học hỏi.",
            2,
        ),
        (
            "demo-e2e-prev-stu03-on-stu05",
            "demo-e2e-sub-peer-stu-05",
            "demo-e2e-student-03",
            (8.5, 9.0, 8.5),
            (
                "Tình huống review Pull Request cho nhóm đồ án rất quen thuộc và hữu ích.",
                "Phân mức Critical/Warning/Suggestion giúp sinh viên biết ưu tiên sửa lỗi nào trước.",
                "Ý tưởng chia nhỏ diff theo từng file là giải pháp thực tế tránh tràn ngữ cảnh.",
            ),
            "Bài làm thực tế với sinh viên CNTT, cách phân loại mức độ lỗi rất dễ theo dõi khi làm việc nhóm.",
            3,
        ),
        (
            "demo-e2e-prev-stu04-on-stu05",
            "demo-e2e-sub-peer-stu-05",
            "demo-e2e-student-04",
            (9.0, 8.5, 8.5),
            (
                "Giải quyết đúng nỗi đau bỏ sót xử lý ngoại lệ trong đồ án sinh viên.",
                "Có áp dụng R-C-T-F và ví dụ mẫu, nên minh họa thêm 1 đoạn diff cụ thể.",
                "Phân tích giới hạn ngữ cảnh khi diff quá lớn rất sát thực tế triển khai.",
            ),
            "Cấu trúc prompt hợp lý và dễ áp dụng ngay trong GitHub PR workflow. Bổ sung thêm ví dụ diff sẽ hoàn hảo hơn.",
            3,
        ),
        (
            "demo-e2e-prev-stu05-on-stu06",
            "demo-e2e-sub-peer-stu-06",
            "demo-e2e-student-05",
            (9.0, 9.0, 9.0),
            (
                "Bài toán chuẩn hóa thuật ngữ AI song ngữ rất thiết thực cho sinh viên đọc paper.",
                "Đưa bảng glossary cố định vào Context kết hợp Few-shot mang lại độ nhất quán cao.",
                "Đề xuất vòng self-critique để tự rà sót thuật ngữ rất sáng tạo và hiệu quả.",
            ),
            "Ý tưởng kết hợp bảng từ điển thuật ngữ với vòng tự kiểm tra giúp bản dịch chuyên ngành chuẩn xác hơn nhiều.",
            2,
        ),
        (
            "demo-e2e-prev-stu06-on-stu10",
            "demo-e2e-sub-peer-stu-10",
            "demo-e2e-student-06",
            (9.0, 9.0, 8.5),
            (
                "Chuẩn hóa 150 mô tả sách kỹ thuật là bài toán thực tế có thể ứng dụng ngay.",
                "Cấu trúc mẫu 3 phần rõ ràng, giọng văn đồng nhất nhờ ví dụ Few-shot.",
                "Ràng buộc độ dài 180 từ cho giao diện di động cho thấy tư duy trải nghiệm người dùng tốt.",
            ),
            "Giải pháp gọn gàng, bám sát yêu cầu thương mại điện tử và có đề xuất tối ưu hiển thị di động rất hợp lý.",
            2,
        ),
        (
            "demo-e2e-prev-stu01-on-stu06",
            "demo-e2e-sub-peer-stu-06",
            "demo-e2e-student-01",
            (9.0, 9.0, 9.0),
            (
                "Tình huống dịch tài liệu nghiên cứu AI đáp ứng đúng nhu cầu học thuật.",
                "Giữ nguyên công thức toán và tên riêng qua 2 đoạn Few-shot rất chuẩn mực.",
                "Vòng self-critique là kỹ thuật nâng cao giúp cải thiện chất lượng đầu ra rõ rệt.",
            ),
            "Bài làm có chiều sâu, xử lý tốt vấn đề nhất quán thuật ngữ chuyên ngành vốn rất hay gặp khi dùng LLM.",
            2,
        ),
        # Reviews for Student 10 & 12 (completed peer review)
        (
            "demo-e2e-prev-stu02-on-stu10",
            "demo-e2e-sub-peer-stu-10",
            "demo-e2e-student-02",
            (9.0, 8.5, 9.0),
            (
                "Bài toán biên tập mô tả sản phẩm hàng loạt rất phù hợp với Prompt Engineering.",
                "Áp dụng R-C-T-F rõ ràng, có thể bổ sung thêm ví dụ sách thuộc nhiều cấp độ khác nhau.",
                "Tiêu chí kiểm tra độ dài 180 từ rất cụ thể và dễ tự động hóa.",
            ),
            "Bài viết rõ ràng, tính ứng dụng cao trong vận hành nội dung và có hướng cải tiến thực tế.",
            2,
        ),
        (
            "demo-e2e-prev-stu03-on-stu12",
            "demo-e2e-sub-peer-stu-12",
            "demo-e2e-student-03",
            (8.5, 8.5, 8.5),
            (
                "Trợ lý giải thích lỗi SQL rất hữu ích cho sinh viên mới làm quen PostgreSQL.",
                "Gợi ý sửa mà không lộ đáp án ngay giúp người học tự tư duy hiệu quả hơn.",
                "Yêu cầu giải thích bằng tiếng Việt tự nhiên rất phù hợp với đối tượng mới bắt đầu.",
            ),
            "Cách thiết kế trợ giảng gợi mở thay vì đưa đáp án sẵn rất hay, phù hợp với triết lý học tập chủ động.",
            2,
        ),
        (
            "demo-e2e-prev-stu04-on-stu12",
            "demo-e2e-sub-peer-stu-12",
            "demo-e2e-student-04",
            (8.5, 8.5, 8.5),
            (
                "Ngữ cảnh cung cấp cả truy vấn, thông báo lỗi và lược đồ bảng rất đầy đủ.",
                "2 ví dụ Few-shot đủ để định hình phong cách giải thích từng bước.",
                "Nên bổ sung thêm cách xử lý khi truy vấn có nhiều lỗi lồng nhau.",
            ),
            "Bài làm có định hướng sư phạm tốt, ngữ cảnh đầu vào đầy đủ giúp AI chẩn đoán lỗi SQL chính xác.",
            2,
        ),
        # Partial reviews (1 review each) on Students 07 & 08 so they remain SUBMITTED in peer pool;
        # Student 09 intentionally has 0 reviews so live peer-review queue has fresh unreviewed work!
        (
            "demo-e2e-prev-stu06-on-stu07",
            "demo-e2e-sub-peer-stu-07",
            "demo-e2e-student-06",
            (9.0, 8.5, 8.5),
            (
                "Lộ trình học 1.5 giờ/ngày cho người đi làm rất thực tế và dễ theo dõi.",
                "Cấu trúc bảng 4 tuần rõ ràng, nên thêm 1 ví dụ Few-shot nữa cho tuần ôn tập.",
                "Ý tưởng thêm ngày nghỉ dự phòng rất hợp lý để duy trì chuỗi học tập bền vững.",
            ),
            "Kế hoạch cá nhân hóa rất sát thực tế người đi làm, đề xuất ngày dự phòng giúp tránh bỏ cuộc giữa chừng.",
            1,
        ),
        (
            "demo-e2e-prev-stu05-on-stu08",
            "demo-e2e-sub-peer-stu-08",
            "demo-e2e-student-05",
            (9.0, 9.0, 8.5),
            (
                "Chuyển đặc tả tiếng Việt sang kịch bản Playwright là bài toán rất thực chiến.",
                "Mẫu Given-When-Then rõ ràng và bao phủ được cả luồng biên lỗi.",
                "Đề xuất khử trùng lặp test case giữa các màn hình là điểm cần ưu tiên tiếp theo.",
            ),
            "Giải pháp QA rất bài bản, mức tăng 40% độ phủ ca biên chứng minh giá trị rõ rệt của Few-shot.",
            1,
        ),
    ]

    for (
        rev_id,
        sub_id,
        reviewer_id,
        scores,
        crit_fb,
        overall_fb,
        days_ago,
    ) in peer_reviews_spec:
        rubric_json, total_score = _build_peer_review_criteria(scores, crit_fb)
        await session.merge(
            PeerReviewModel(
                id=rev_id,
                submission_id=sub_id,
                reviewer_user_id=reviewer_id,
                item_id=PUB_PEER_REVIEW_ID,
                submission_attempt_number=1,
                rubric_criteria_json=rubric_json,
                feedback=overall_fb,
                total_score=total_score,
                is_outlier=False,
                created_at=_iso_days_ago(now_dt, days_ago, hour=15, minute=20),
            )
        )

    # 5. Personal Notes for realistic learner engagement
    for note_idx, (stu_idx, item_id, highlighted, comment, ts_sec) in enumerate(
        _PERSONAL_NOTES, start=1
    ):
        student = _STUDENTS[stu_idx - 1]
        note_iso = _iso_days_ago(now_dt, max(0, student.last_active_days_ago), hour=16)
        await session.merge(
            PersonalNoteModel(
                id=f"demo-e2e-note-stu-{note_idx:02d}",
                user_id=student.user_id,
                course_id=DEMO_COURSE_PUBLISHED_ID,
                item_id=item_id,
                highlighted_text=highlighted,
                note_comment=comment,
                timestamp_seconds=ts_sec,
                created_at=note_iso,
                updated_at=note_iso,
            )
        )

    # 6. Course Reviews (Students 01–06 verified completers + Students 07–08 active learners)
    for stu_idx, (stars, comment, is_verified, helpful) in _REVIEWS.items():
        student = _STUDENTS[stu_idx - 1]
        await session.merge(
            CourseReviewModel(
                id=f"demo-e2e-review-stu-{stu_idx:02d}",
                user_id=student.user_id,
                user_name=student.full_name,
                course_id=DEMO_COURSE_PUBLISHED_ID,
                rating_stars=stars,
                comment_text=comment,
                created_at=_iso_days_ago(now_dt, student.last_active_days_ago, hour=18),
                is_verified_completer=is_verified,
                helpful_count=helpful,
            )
        )
    await session.flush()

    # 7. Forum Q&A Threads (4 authentic Vietnamese discussions + replies)
    forum_threads = [
        (
            "demo-e2e-forum-thread-1",
            PUB_READING_ID,
            "Khi áp dụng công thức R-C-T-F, nên đặt Context dài bao nhiêu là tối ưu?",
            (
                "Chào thầy và các bạn, khi mình viết prompt ôn thi theo công thức R-C-T-F, "
                "mình có xu hướng dán nguyên cả chương giáo trình vào phần Context. "
                "Làm như vậy có khiến AI bị loãng thông tin không ạ? Nên tóm lược Context theo cách nào hiệu quả nhất?"
            ),
            _STUDENTS[0].full_name,
            "Student",
            _STUDENTS[0].user_id,
            7,
            12,
            True,
            True,
            [
                (
                    "demo-e2e-forum-reply-1-1",
                    _STUDENTS[3].full_name,
                    "Student",
                    _STUDENTS[3].user_id,
                    (
                        "Kinh nghiệm của mình là chỉ giữ lại 3–5 đoạn liên quan trực tiếp đến câu hỏi và đánh tiêu đề rõ ràng "
                        "(ví dụ: ### Định nghĩa, ### Ví dụ). AI bám sát nội dung tốt hơn hẳn so với dán cả tài liệu dài."
                    ),
                    False,
                    5,
                    6,
                ),
                (
                    "demo-e2e-forum-reply-1-2",
                    DEMO_INSTRUCTOR_NAME,
                    "Instructor",
                    DEMO_INSTRUCTOR_ID,
                    (
                        "Câu hỏi rất hay! Nguyên tắc vàng là **Context vừa đủ và có cấu trúc**: hãy ưu tiên đoạn tài liệu "
                        "chứa trực tiếp dữ kiện cần dùng (khoảng 300–800 từ cho bài tập đơn lẻ), phân tách bằng dấu phân cách "
                        "`---` hoặc thẻ XML `<context>...</context>`. Với tài liệu dài hàng chục trang, hãy kết hợp RAG để truy xuất đúng đoạn liên quan."
                    ),
                    True,
                    9,
                    6,
                ),
            ],
        ),
        (
            "demo-e2e-forum-thread-2",
            PUB_LAB_ID,
            "Bài Lab 1.4: Vì sao chạy qua 2 test công khai nhưng vẫn trượt test ẩn số 3?",
            (
                "Mình viết `return f'[{role}] {task}'` thì vượt qua 2 test case hiển thị nhưng bị báo FAIL ở Test Case #3 (Hidden). "
                "Có bạn nào gặp tình huống tương tự cho mình xin gợi ý với ạ?"
            ),
            _STUDENTS[12].full_name,
            "Student",
            _STUDENTS[12].user_id,
            4,
            8,
            False,
            True,
            [
                (
                    "demo-e2e-forum-reply-2-1",
                    _STUDENTS[1].full_name,
                    "Student",
                    _STUDENTS[1].user_id,
                    (
                        "Bạn đọc kỹ lại đề bài nhé: hàm cần **loại bỏ khoảng trắng thừa** ở đầu và cuối của cả `role` và `task`! "
                        "Chỉ cần dùng `role.strip()` và `task.strip()` là vượt qua cả 3 test case luôn."
                    ),
                    False,
                    6,
                    4,
                ),
                (
                    "demo-e2e-forum-reply-2-2",
                    DEMO_INSTRUCTOR_NAME,
                    "Instructor",
                    DEMO_INSTRUCTOR_ID,
                    (
                        "Chính xác như bạn Thu Trang đã chia sẻ. Trong thực tế xử lý đầu vào cho LLM, "
                        "việc chuẩn hóa chuỗi bằng `.strip()` giúp tránh tốn token thừa và ngăn lỗi khớp mẫu định dạng."
                    ),
                    True,
                    4,
                    3,
                ),
            ],
        ),
        (
            "demo-e2e-forum-thread-3",
            PUB_PEER_REVIEW_ID,
            "Kinh nghiệm viết nhận xét Chấm chéo Đồng cấp (Peer Review) đạt chuẩn Rubric",
            (
                "Mình chuẩn bị chấm bài cho 2 bạn học ở mục Chấm chéo 2.2. "
                "Mọi người có mẹo nào để nhận xét vừa khách quan theo 3 tiêu chí Rubric vừa thực sự hữu ích cho tác giả không?"
            ),
            _STUDENTS[6].full_name,
            "Student",
            _STUDENTS[6].user_id,
            3,
            7,
            False,
            True,
            [
                (
                    "demo-e2e-forum-reply-3-1",
                    _STUDENTS[4].full_name,
                    "Student",
                    _STUDENTS[4].user_id,
                    (
                        "Mình hay áp dụng cấu trúc 3 ý cho mỗi tiêu chí: (1) Điểm làm tốt nhất trong bài, "
                        "(2) Một ví dụ cụ thể còn thiếu hoặc chưa rõ, và (3) Gợi ý cải tiến có thể thử ngay."
                    ),
                    False,
                    5,
                    2,
                ),
                (
                    "demo-e2e-forum-reply-3-2",
                    DEMO_INSTRUCTOR_NAME,
                    "Instructor",
                    DEMO_INSTRUCTOR_ID,
                    (
                        "Rất khuyến khích cách nhận xét mang tính xây dựng như trên! Các bạn hãy đối chiếu trực tiếp "
                        "với 3 tiêu chí Rubric (tính thực tiễn, áp dụng R-C-T-F + Few-shot, đánh giá & cải tiến) "
                        "và ghi nhận xét cụ thể tối thiểu 1–2 câu để bạn học biết chính xác cách nâng cấp bộ prompt."
                    ),
                    True,
                    7,
                    2,
                ),
            ],
        ),
        (
            "demo-e2e-forum-thread-4",
            PUB_VIDEO_ID,
            "Làm sao giảm ảo giác (hallucination) khi dùng AI giải đáp giáo trình chuyên ngành?",
            (
                "Khi mình thử hỏi AI về một số thuật ngữ mới trong bài giảng, thỉnh thoảng mô hình vẫn trả lời rất tự tin "
                "nhưng lại sai so với giáo trình. Ngoài Few-shot thì có kỹ thuật prompt nào hạn chế tình trạng này không ạ?"
            ),
            _STUDENTS[7].full_name,
            "Student",
            _STUDENTS[7].user_id,
            2,
            10,
            False,
            True,
            [
                (
                    "demo-e2e-forum-reply-4-1",
                    _STUDENTS[5].full_name,
                    "Student",
                    _STUDENTS[5].user_id,
                    (
                        "Mình luôn thêm dòng ràng buộc: 'Chỉ trả lời dựa trên ngữ cảnh được cung cấp. Nếu tài liệu không đề cập, "
                        "hãy nói rõ Không tìm thấy trong giáo trình và tuyệt đối không suy đoán'."
                    ),
                    False,
                    6,
                    1,
                ),
                (
                    "demo-e2e-forum-reply-4-2",
                    DEMO_INSTRUCTOR_NAME,
                    "Instructor",
                    DEMO_INSTRUCTOR_ID,
                    (
                        "Kết hợp 3 lớp phòng thủ sẽ cho hiệu quả cao nhất: (1) Cung cấp ngữ cảnh gốc qua RAG, "
                        "(2) Yêu cầu trích dẫn đoạn nguồn cho từng khẳng định, và (3) Hạ `temperature` xuống thấp (0.0–0.2) "
                        "kèm chỉ thị cho phép mô hình từ chối khi thiếu dữ kiện."
                    ),
                    True,
                    8,
                    1,
                ),
            ],
        ),
    ]

    for (
        thread_id,
        item_id,
        title,
        content,
        author_name,
        author_role,
        author_user_id,
        days_ago,
        upvotes,
        is_pinned,
        is_solved,
        replies,
    ) in forum_threads:
        await session.merge(
            ForumThreadORM(
                id=thread_id,
                course_id=DEMO_COURSE_PUBLISHED_ID,
                item_id=item_id,
                title=title,
                content=content,
                author_name=author_name,
                author_role=author_role,
                author_user_id=author_user_id,
                created_at=_iso_days_ago(now_dt, days_ago, hour=10, minute=15),
                upvote_count=upvotes,
                is_staff_pinned=is_pinned,
                is_solved=is_solved,
                is_edited=False,
                edited_at="",
            )
        )
        await session.flush()
        for (
            reply_id,
            r_author_name,
            r_author_role,
            r_author_user_id,
            r_content,
            is_staff_answer,
            r_upvotes,
            r_days_ago,
        ) in replies:
            await session.merge(
                ForumReplyORM(
                    id=reply_id,
                    thread_id=thread_id,
                    author_name=r_author_name,
                    author_role=r_author_role,
                    author_user_id=r_author_user_id,
                    content=r_content,
                    is_staff_answer=is_staff_answer,
                    upvote_count=r_upvotes,
                    created_at=_iso_days_ago(now_dt, r_days_ago, hour=14, minute=30),
                    is_edited=False,
                    edited_at="",
                )
            )
    await session.flush()

    # 8. Accurately update CourseModel aggregate rating (average_rating & review_count)
    ratings_result = await session.execute(
        select(CourseReviewModel.rating_stars).where(
            CourseReviewModel.course_id == DEMO_COURSE_PUBLISHED_ID
        )
    )
    all_ratings = [int(r) for r in ratings_result.scalars().all()]
    course = await session.get(CourseModel, DEMO_COURSE_PUBLISHED_ID)
    if course is not None:
        course.review_count = len(all_ratings)
        course.average_rating = (
            round(sum(all_ratings) / len(all_ratings), 2) if all_ratings else 0.0
        )
        await session.merge(course)

    await session.flush()
    logger.info(
        "[SEED-DEMO-COHORT] Upserted 20-learner cohort, %d course reviews (avg=%.2f), "
        "cross-peer reviews, 6 ECDSA certificates, and 4 forum threads for %s.",
        len(all_ratings),
        round(sum(all_ratings) / len(all_ratings), 2) if all_ratings else 0.0,
        DEMO_COURSE_PUBLISHED_ID,
    )
