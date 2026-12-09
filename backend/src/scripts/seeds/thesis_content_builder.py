"""Builders for full 3-week web-curated course curricula, transcripts, quizzes, labs, and rubrics."""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.modules.assessment.infrastructure.models import (
    QuestionBankModel,
    QuestionModel,
    QuestionOptionModel,
    QuizMatrixModel,
)
from src.modules.catalog.infrastructure.models import (
    CourseModel,
    InteractiveTranscriptModel,
    InVideoQuizModel,
    ItemType,
    LearningItemModel,
    LessonModel,
    WeekModuleModel,
)
from src.scripts.seeds.thesis_catalog_specs import CourseSpec
from src.scripts.seeds.thesis_domain_exemplars import (
    DomainExemplar,
    get_domain_exemplar,
)

logger = logging.getLogger(__name__)

MANIFEST_PATH = Path(__file__).resolve().parent / "curated_web_manifest.json"
_MANIFEST_CACHE: dict[str, dict[str, Any]] | None = None

_GENERIC_LAB_MARKERS = (
    "solve_metrics",
    "safe_accumulate",
    "index_bucket_sum",
    "portfolio_total",
    "count_keywords",
    "apply_discount",
    "route_cost",
    "positive_sum",
    "mask_bits",
)


def _get_manifest() -> dict[str, dict[str, Any]]:
    global _MANIFEST_CACHE
    if _MANIFEST_CACHE is None:
        if MANIFEST_PATH.exists():
            try:
                _MANIFEST_CACHE = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
            except Exception as exc:  # noqa: BLE001
                logger.warning(
                    "[SEED] Failed to load curated_web_manifest.json: %s", exc
                )
                _MANIFEST_CACHE = {}
        else:
            _MANIFEST_CACHE = {}
    return _MANIFEST_CACHE


def _get_curated_media(
    spec: CourseSpec,
) -> tuple[dict[str, str], dict[str, str], list[dict[str, str]]]:
    entry = _get_manifest().get(spec.id, {})
    videos = list(entry.get("videos", []))
    fallback = [
        {
            "video_id": url.split("v=")[-1][:11],
            "url": url,
            "title": f"{spec.concepts[idx]} — {spec.source_label}",
            "channel": spec.source_label,
        }
        for idx, url in enumerate(spec.video_urls)
    ]
    v1 = videos[0] if len(videos) >= 1 else fallback[0]
    v2 = videos[1] if len(videos) >= 2 else fallback[1]
    articles = list(entry.get("articles", []))
    return v1, v2, articles


def _select_lab(
    spec: CourseSpec, exemplar: DomainExemplar
) -> tuple[str, str, tuple[tuple[str, str, bool], ...]]:
    if any(marker in spec.lab_starter for marker in _GENERIC_LAB_MARKERS):
        return exemplar.lab_title, exemplar.lab_starter, exemplar.lab_tests
    return spec.lab_title, spec.lab_starter, spec.lab_tests


def _build_reading_markdown(
    spec: CourseSpec,
    part: int,
    exemplar: DomainExemplar,
    v1: dict[str, str],
    v2: dict[str, str],
    articles: list[dict[str, str]],
) -> str:
    """Generate curated academic Markdown combining web reference extracts and native exemplars."""
    c1, c2, c3, c4 = spec.concepts
    art0 = articles[0] if len(articles) >= 1 else None
    art1 = articles[1] if len(articles) >= 2 else art0

    if part == 1:
        wiki_block = (
            f"## 1. Tổng quan Học thuật ([Wikipedia: {art0['title']}]({art0['url']}))\n\n"
            f"{art0['extract']}\n\n"
            if art0
            else f"## 1. Nguyên lý Cốt lõi: {c1}\n\n{spec.description}\n\n"
        )
        return (
            f"# {spec.title} — Chuyên đề Nền tảng & Nguyên lý Cốt lõi\n\n"
            f"**Tài liệu tham khảo chính:** [{spec.source_label}]({spec.source_url})  \n"
            f"**Bài giảng đối chiếu:** [{v1['title']}]({v1['url']}) *(Kênh: {v1['channel']})*\n\n"
            f"{wiki_block}"
            f"## 2. Trọng tâm Chuyên môn Tuần 1\n"
            f"| Thành phần kiến thức | Mục tiêu phân tích | Tiêu chuẩn kiểm chứng |\n"
            f"| :--- | :--- | :--- |\n"
            f"| **{c1}** | Xây dựng mô hình hình thức và điều kiện tiên quyết | Chứng minh tính đúng đắn và độ phức tạp biên |\n"
            f"| **{c2}** | Thiết kế giải pháp xử lý trường hợp tổng quát và ngoại lệ | Vượt qua toàn bộ bộ test chuẩn và test biên |\n\n"
            f"## 3. Minh họa Chuyên ngành: {exemplar.reading_caption}\n"
            f"```{exemplar.lang_tag}\n{exemplar.reading_code.strip()}\n```\n"
        )

    if part == 2:
        wiki_block = (
            f"## 1. Cơ sở Kiến trúc & Thuật toán ([Wikipedia: {art1['title']}]({art1['url']}))\n\n"
            f"{art1['extract']}\n\n"
            if art1
            else f"## 1. Liên kết Chuyên đề: {c2} & {c3}\n\n{spec.description}\n\n"
        )
        return (
            f"# {spec.title} — Thiết kế Thực thi, Tối ưu hóa & Kiểm soát Rủi ro\n\n"
            f"**Bài giảng thực hành:** [{v2['title']}]({v2['url']}) *(Kênh: {v2['channel']})*\n\n"
            f"{wiki_block}"
            f"## 2. Quy chuẩn Thực hành Kỹ thuật ({c2} → {c3})\n"
            f"1. **Kiểm soát điều kiện biên:** Xác thực dữ liệu đầu vào (tập rỗng, giá trị cực trị, tràn số hoặc tranh chấp đồng thời) trước khi xử lý.\n"
            f"2. **Đảm bảo tính bất biến (Invariants) & Idempotency:** Kết quả tính toán hoặc thay đổi trạng thái phải nhất quán khi thực thi lặp lại.\n"
            f"3. **Tối ưu hiệu năng & tài nguyên:** Tránh thuật toán `O(N^2)` hoặc truy vấn tuần tự N+1 trên tập dữ liệu lớn; tận dụng chỉ mục và bộ nhớ đệm.\n"
            f"4. **Đối chiếu đặc tả chuẩn:** Tham khảo tài liệu gốc tại [{spec.source_label}]({spec.source_url}).\n"
        )

    return (
        f"# {spec.title} — Tổng hợp Kiến trúc Hệ thống & Đề cương Đồ án\n\n"
        f"**Nguồn học liệu đối chiếu:** [{spec.source_label}]({spec.source_url})\n\n"
        f"## 1. Tích hợp Bốn Trụ cột Học phần\n"
        f"- **Trụ cột 1 ({c1}):** Nền tảng lý thuyết, định nghĩa hình thức và điều kiện áp dụng.\n"
        f"- **Trụ cột 2 ({c2}):** Triển khai giải pháp chuẩn xác và kiểm soát trường hợp biên.\n"
        f"- **Trụ cột 3 ({c3}):** Cấu trúc dữ liệu, giao thức đồng bộ và mô-đun hóa thành phần.\n"
        f"- **Trụ cột 4 ({c4}):** Tối ưu hiệu năng, đánh giá định lượng và vận hành ổn định.\n\n"
        f"## 2. Minh họa Tham chiếu ({exemplar.reading_caption})\n"
        f"```{exemplar.lang_tag}\n{exemplar.reading_code.strip()}\n```\n\n"
        f"## 3. Tiêu chí Đánh giá Đồ án Peer Review (Thang 100 điểm)\n"
        f"- **Cơ sở Lý thuyết & Kiến trúc (40 điểm):** Giải thích chính xác nguyên lý liên quan tới {c1} và {c4}.\n"
        f"- **Triển khai & Kiểm thử Thực nghiệm (30 điểm):** Mã nguồn/mô hình sạch, bao phủ đầy đủ test chuẩn và test biên.\n"
        f"- **Báo cáo Kỹ thuật & Dẫn chứng (30 điểm):** Phân tích đánh đổi hiệu năng rõ ràng, trích dẫn đúng [{spec.source_label}]({spec.source_url}).\n"
    )


def _build_transcripts(
    spec: CourseSpec,
    video_idx: int,
    video: dict[str, str],
    articles: list[dict[str, str]],
) -> list[tuple[int, str]]:
    c1, c2, c3, c4 = spec.concepts
    focus_a, focus_b = (c1, c2) if video_idx == 1 else (c3, c4)
    art_snippet = ""
    if articles:
        first_sentence = articles[0]["extract"].split(".")[0].strip()
        if len(first_sentence) > 25:
            art_snippet = f" Khái niệm nền tảng: {first_sentence[:180]}."
    return [
        (0, f"Bài giảng: {video['title']} (Nguồn: {video['channel']})."),
        (
            15,
            f"Trong học phần {spec.title}, phần này tập trung vào {focus_a}.{art_snippet}",
        ),
        (
            40,
            f"Bước đầu tiên là xác định rõ giả thiết, điều kiện biên và phạm vi áp dụng của {focus_a}.",
        ),
        (
            75,
            f"Tiếp theo, ta liên kết {focus_a} với {focus_b} để giải quyết bài toán quy mô lớn.",
        ),
        (
            110,
            f"Một sai lầm kỹ thuật phổ biến khi triển khai {focus_b} là thiếu kiểm chứng ngoại lệ và đánh giá độ phức tạp.",
        ),
        (
            145,
            f"Theo tài liệu tham chiếu {spec.source_label}, cần tách biệt rõ lớp mô hình lý thuyết và lớp kiểm thử thực nghiệm.",
        ),
        (
            180,
            f"Hãy đối chiếu ví dụ mã nguồn/công thức minh họa trong tài liệu đọc trước khi thực hiện bài tập đánh giá cho {focus_b}.",
        ),
        (
            220,
            "Hoàn thành câu hỏi kiểm tra nhanh In-Video Quiz để xác nhận mức độ nắm vững kiến thức trọng tâm.",
        ),
    ]


def _build_in_video_quizzes(
    spec: CourseSpec, video_idx: int
) -> list[tuple[int, str, list[str], int, str]]:
    c1, c2, c3, c4 = spec.concepts
    if video_idx == 1:
        return [
            (
                35,
                f"Trong Tuần 1 của học phần {spec.title}, nội dung nào tạo nền tảng cho các mô hình kế tiếp?",
                [
                    c1,
                    "Tối ưu vi mô trước khi xác định bài toán và giả thiết",
                    "Loại bỏ hoàn toàn kiểm thử đơn vị (Unit Test)",
                    "Bỏ qua đánh giá độ phức tạp và tính đúng đắn",
                ],
                0,
                f"Chính xác: {c1} cung cấp cơ sở hình thức để triển khai các thành phần nâng cao.",
            ),
            (
                105,
                f"Khi triển khai {c2}, yếu tố nào giúp ngăn ngừa lỗi sai ở dữ liệu thực tế?",
                [
                    "Chỉ kiểm thử với một bộ dữ liệu mẫu cố định",
                    f"Kiểm chứng điều kiện biên, tính bất biến và độ phức tạp của {c2}",
                    "Gom toàn bộ logic xử lý vào một khối không tách hàm",
                    "Tắt ghi nhận ngoại lệ để bỏ qua cảnh báo",
                ],
                1,
                "Đúng: kiểm chứng điều kiện biên và tính bất biến giúp phát hiện lỗi logic ngay từ sớm.",
            ),
        ]
    return [
        (
            35,
            f"Ở giai đoạn thiết kế hệ thống, {c3} giải quyết trực tiếp bài toán kỹ thuật nào?",
            [
                f"Chuẩn hóa cấu trúc, hiệu năng và độ tin cậy cho {c3}",
                "Tăng độ phức tạp tiệm cận lên hàm mũ",
                "Loại bỏ cơ chế đồng bộ giữa các thành phần",
                "Lưu trữ dữ liệu thiếu chỉ mục và không kiểm soát phiên bản",
            ],
            0,
            f"Chính xác: {c3} đảm bảo cấu trúc hệ thống vận hành nhất quán và có khả năng mở rộng.",
        ),
        (
            115,
            f"Trước khi hoàn thiện đánh giá chuyên sâu về {c4}, quy trình nào là bắt buộc?",
            [
                "Bỏ qua bước đối chiếu với dữ liệu kiểm thử độc lập",
                f"Kiểm định kết quả trên cả tập test chuẩn, test biên và tài liệu {spec.source_label}",
                "Chỉ kiểm tra kết quả trực quan mà không đo lường định lượng",
                "Triển khai trực tiếp mà không có kế hoạch kiểm soát lỗi",
            ],
            1,
            f"Chính xác: luôn kiểm định định lượng và đối chiếu chuẩn từ {spec.source_label}.",
        ),
    ]


def _build_questions_for_course(
    spec: CourseSpec, bank_id: str
) -> list[tuple[QuestionModel, list[tuple[str, str, bool]]]]:
    """Build 13 domain-grounded questions (5 EASY, 5 MEDIUM, 3 HARD) with plausible technical distractors."""
    c1, c2, c3, c4 = spec.concepts
    ts = "2026-11-15T08:00:00Z"

    raw_specs: list[tuple[str, str, str, str, list[tuple[str, bool]], str]] = [
        # 5 EASY
        (
            "EASY",
            "SINGLE_CHOICE",
            c1,
            f"[{spec.slug}] Mục tiêu trọng tâm của chuyên đề '{c1}' là gì?",
            [
                (
                    f"Nắm vững bản chất hình thức, điều kiện áp dụng và kiểm chứng tính đúng đắn của {c1}",
                    True,
                ),
                (
                    "Bỏ qua giai đoạn phân tích giả thiết đầu vào để ưu tiên tối ưu cục bộ sớm",
                    False,
                ),
                (
                    "Sử dụng kết quả xấp xỉ ngẫu nhiên mà không cần chứng minh hội tụ hay bất biến",
                    False,
                ),
                (
                    "Ghi đè toàn bộ tham số mặc định bằng giá trị tĩnh không phụ thuộc dữ liệu",
                    False,
                ),
            ],
            f"Theo {spec.source_label}, bước đầu tiên luôn là hiểu đúng bản chất hình thức và điều kiện áp dụng của {c1}.",
        ),
        (
            "EASY",
            "SINGLE_CHOICE",
            c2,
            f"[{spec.slug}] Khi thiết kế lời giải hoặc mô hình cho '{c2}', thao tác kiểm chứng nào cần thực hiện trước tiên?",
            [
                (
                    "Kiểm tra đầy đủ bộ test biên (dữ liệu rỗng, phần tử đơn lẻ, giá trị cực đại/cực tiểu)",
                    True,
                ),
                (
                    "Giả định dữ liệu đầu vào luôn đồng nhất và không bao giờ phát sinh ngoại lệ",
                    False,
                ),
                (
                    "Tắt kiểm tra kiểu dữ liệu tĩnh để tránh phát sinh cảnh báo biên dịch",
                    False,
                ),
                (
                    "Chỉ xác thực trên trường hợp trung bình rồi bỏ qua trường hợp suy biến",
                    False,
                ),
            ],
            f"Kiểm thử trường hợp biên là quy tắc nền tảng để đảm bảo độ tin cậy của {c2}.",
        ),
        (
            "EASY",
            "TRUE_FALSE",
            c1,
            f"[{spec.slug}] Đúng hay Sai: Chuẩn kiến thức của học phần này được biên soạn và đối chiếu theo '{spec.source_label}'?",
            [
                (
                    "Đúng — Nội dung bài giảng, tài liệu đọc và đánh giá đều bám sát chuẩn tham chiếu công bố",
                    True,
                ),
                (
                    "Sai — Học phần không sử dụng bất kỳ tài liệu tham chiếu học thuật hay đặc tả kỹ thuật nào",
                    False,
                ),
            ],
            f"Nguồn tham chiếu chính thức của học phần là {spec.source_label} ({spec.source_url}).",
        ),
        (
            "EASY",
            "SINGLE_CHOICE",
            c3,
            f"[{spec.slug}] Vì sao chuyên đề '{c3}' được bố trí sau khi người học đã hoàn thành '{c1}' và '{c2}'?",
            [
                (
                    f"Do '{c3}' kế thừa trực tiếp mô hình hình thức từ '{c1}' và kỹ thuật kiểm soát biên của '{c2}'",
                    True,
                ),
                (
                    "Vì hai chuyên đề trước không có bất kỳ mối liên hệ lý thuyết nào với nhau",
                    False,
                ),
                (
                    "Để hạn chế việc sử dụng các cấu trúc trừu tượng trong Tuần 1",
                    False,
                ),
                (
                    "Nhằm thay thế hoàn toàn nhu cầu kiểm thử và phân tích độ phức tạp ở các tuần sau",
                    False,
                ),
            ],
            f"Tiến trình {c1} → {c2} → {c3} đảm bảo tính liên thông logic từ nền tảng đến kiến trúc.",
        ),
        (
            "EASY",
            "SINGLE_CHOICE",
            c4,
            f"[{spec.slug}] Điều kiện học thuật tối thiểu để hoàn thành đánh giá Graded Assessment và cấp Chứng chỉ Xác thực là gì?",
            [
                (
                    "Hoàn thành 100% học liệu bắt buộc và đạt tối thiểu 80% điểm ở các bài kiểm tra tính điểm",
                    True,
                ),
                (
                    "Chỉ cần hoàn thành 50% bài tập thực hành và không cần làm bài kiểm tra tổng kết",
                    False,
                ),
                (
                    "Chỉ cần đạt điểm tối thiểu 30% trên một bài Practice Quiz bất kỳ",
                    False,
                ),
                (
                    "Không có ngưỡng đánh giá định lượng cho chứng chỉ xác thực",
                    False,
                ),
            ],
            "Quy chế học thuật LMS yêu cầu hoàn thành 100% học liệu và đạt >= 80% trên các Graded Assessments.",
        ),
        # 5 MEDIUM
        (
            "MEDIUM",
            "SINGLE_CHOICE",
            c2,
            f"[{spec.slug}] Khi quy mô đầu vào tăng lên 100 lần trong bài toán '{c2}', nguyên nhân phổ biến nhất gây vượt ngưỡng thời gian thực thi (TLE / High Latency) là gì?",
            [
                (
                    "Thuật toán có độ phức tạp bậc cao O(N^2) hoặc truy xuất thiếu chỉ mục / bộ nhớ đệm tối ưu",
                    True,
                ),
                (
                    "Sử dụng cấu trúc dữ liệu hàm băm O(1) thay vì duyệt tuần tự mảng",
                    False,
                ),
                (
                    "Áp dụng chia để trị O(N log N) khiến độ sâu đệ quy tăng theo logarit",
                    False,
                ),
                (
                    "Tách logic xử lý thành các hàm thuần túy không có hiệu ứng phụ",
                    False,
                ),
            ],
            f"Trong {c2}, thuật toán O(N^2) hoặc truy vấn tuần tự thiếu chỉ mục là nguyên nhân hàng đầu gây suy giảm hiệu năng khi N tăng.",
        ),
        (
            "MEDIUM",
            "MULTIPLE_CHOICE",
            c3,
            f"[{spec.slug}] Chọn TẤT CẢ thực hành kỹ thuật chuẩn mực khi thiết kế và kiểm thử thành phần '{c3}':",
            [
                (
                    "Phân tách trách nhiệm mô-đun rõ ràng giữa đầu vào, xử lý nghiệp vụ và tầng lưu trữ",
                    True,
                ),
                (
                    "Bao phủ kiểm thử tự động cho cả dữ liệu hợp lệ lẫn trường hợp biên và ngoại lệ",
                    True,
                ),
                (
                    "Nhúng trực tiếp khóa bí mật hoặc chuỗi kết nối cố định vào mã nguồn nghiệp vụ",
                    False,
                ),
                (
                    "Bỏ qua kiểm soát phiên bản lược đồ hợp đồng dữ liệu khi nâng cấp dịch vụ",
                    False,
                ),
            ],
            f"Thiết kế mô-đun hóa và bao phủ kiểm thử toàn diện là tiêu chuẩn kỹ thuật cho {c3}.",
        ),
        (
            "MEDIUM",
            "SINGLE_CHOICE",
            c1,
            f"[{spec.slug}] Sự khác biệt cốt lõi về vai trò giữa '{c1}' và '{c4}' trong toàn bộ chu trình xây dựng giải pháp là gì?",
            [
                (
                    f"'{c1}' xác lập mô hình lý thuyết và tính đúng đắn nền tảng, còn '{c4}' tập trung vào tối ưu, đánh giá định lượng và khả năng vận hành thực tế",
                    True,
                ),
                (
                    "Hai giai đoạn đảm nhiệm vai trò hoàn toàn trùng lặp và có thể thay thế lẫn nhau",
                    False,
                ),
                (
                    f"'{c4}' luôn phải hoàn tất trước khi định nghĩa mô hình hình thức ở '{c1}'",
                    False,
                ),
                (
                    f"'{c1}' chỉ mang tính minh họa lý thuyết và không ảnh hưởng tới kết quả thực thi của '{c4}'",
                    False,
                ),
            ],
            f"Nền tảng đúng đắn từ {c1} là điều kiện cần để {c4} đạt hiệu năng và độ tin cậy cao.",
        ),
        (
            "MEDIUM",
            "SINGLE_CHOICE",
            c2,
            f"[{spec.slug}] Khi lời giải cho '{c2}' vượt qua bộ test mẫu công khai nhưng thất bại ở test ẩn (Hidden Test Case), hướng chẩn đoán chính xác nhất là gì?",
            [
                (
                    "Kiểm tra lại giả định đầu vào chưa tổng quát: kích thước biên, tràn kiểu số nguyên, độ chính xác số thực hoặc thứ tự ổn định",
                    True,
                ),
                (
                    "Thay đổi chữ ký tên hàm trong starter code để tránh trình chấm gọi hàm",
                    False,
                ),
                (
                    "Lọc riêng giá trị đầu vào của test mẫu bằng nhánh điều kiện cố định",
                    False,
                ),
                (
                    "Giảm số lượng phép tính kiểm tra ràng buộc nhằm rút ngắn thời gian chạy",
                    False,
                ),
            ],
            "Hidden test case kiểm định tính tổng quát trên biên dữ liệu, tràn số hoặc sai số tính toán.",
        ),
        (
            "MEDIUM",
            "SINGLE_CHOICE",
            c4,
            f"[{spec.slug}] Trong Đồ án Peer Review về '{c4}', tiêu chí nào chiếm trọng số cao nhất (40/100 điểm)?",
            [
                (
                    f"Tính chính xác của cơ sở lý thuyết, kiến trúc giải pháp và khả năng giải quyết bài toán {c4}",
                    True,
                ),
                (
                    "Độ dài văn bản báo cáo bất kể chất lượng lập luận và số liệu kiểm chứng",
                    False,
                ),
                (
                    "Hình thức trình bày tiêu đề thay vì kết quả thực nghiệm đối chiếu",
                    False,
                ),
                (
                    "Số lượng hình ảnh trang trí không kèm phân tích kỹ thuật",
                    False,
                ),
            ],
            "Rubric chuẩn phân bổ 40đ cho tính đúng đắn lý thuyết/kiến trúc, 30đ cho triển khai & test biên, 30đ cho báo cáo đối chiếu.",
        ),
        # 3 HARD
        (
            "HARD",
            "SINGLE_CHOICE",
            c3,
            f"[{spec.slug}] Tình huống nâng cao: Khi áp dụng '{c3}' trong môi trường có hai luồng hoặc yêu cầu đồng thời cùng cập nhật trạng thái chia sẻ, giải pháp nào đảm bảo tính nhất quán triệt để?",
            [
                (
                    "Sử dụng thao tác nguyên tử (atomic lock / SELECT FOR UPDATE / Compare-And-Swap) kết hợp khóa chống trùng lặp (idempotency key)",
                    True,
                ),
                (
                    "Chèn độ trễ ngẫu nhiên ở phía giao diện người dùng để tách thời điểm gửi yêu cầu",
                    False,
                ),
                (
                    "Chuyển toàn bộ kiểm tra tính hợp lệ sang bộ nhớ đệm không đồng bộ phía client",
                    False,
                ),
                (
                    "Cho phép ghi đè dữ liệu cuối cùng (Last-Write-Wins) mà không kiểm tra phiên bản trạng thái",
                    False,
                ),
            ],
            "Điều kiện tranh chấp (Race Condition) chỉ được giải quyết triệt để bằng cơ chế đồng bộ nguyên tử và idempotency ở tầng hệ thống/CSDL.",
        ),
        (
            "HARD",
            "MULTIPLE_CHOICE",
            c4,
            f"[{spec.slug}] Để bảo vệ giải pháp ứng dụng '{c4}' đạt chuẩn khoa học và kỹ thuật trước hội đồng phản biện, cần cung cấp những bằng chứng thực nghiệm nào?",
            [
                (
                    "Kết quả kiểm thử tự động bao phủ cả bộ test tiêu chuẩn lẫn các kịch bản biên và ngoại lệ",
                    True,
                ),
                (
                    "Phân tích đánh đổi định lượng (trade-off) về thời gian thực thi, bộ nhớ sử dụng hoặc chi phí vận hành",
                    True,
                ),
                (
                    "Tài liệu đối chiếu trực tiếp với chuẩn tham chiếu chính thống và sơ đồ luồng xử lý rõ ràng",
                    True,
                ),
                (
                    "Đánh giá cảm tính chỉ dựa trên một lần chạy thành công duy nhất mà không có log kiểm chứng",
                    False,
                ),
            ],
            "Phản biện kỹ thuật đòi hỏi số liệu đo kiểm lặp lại được, phân tích trade-off và dẫn nguồn minh bạch.",
        ),
        (
            "HARD",
            "SINGLE_CHOICE",
            c2,
            f"[{spec.slug}] Khi tích hợp '{c2}' cùng '{c3}' dưới ràng buộc độ trễ và tài nguyên nghiêm ngặt, chiến lược tối ưu kiến trúc nào phù hợp nhất?",
            [
                (
                    "Đo đạc điểm nghẽn thực tế (profiling / EXPLAIN), xử lý bất đồng bộ tác vụ nặng và phân lô (batching) có kiểm soát",
                    True,
                ),
                (
                    "Nạp toàn bộ dữ liệu lịch sử thô vào bộ nhớ chính mỗi khi khởi tạo một phiên xử lý mới",
                    False,
                ),
                (
                    "Thực thi tuần tự hàng nghìn truy vấn phụ thuộc theo mô hình N+1 để đơn giản hóa mã nguồn",
                    False,
                ),
                (
                    "Vô hiệu hóa bộ nhớ đệm và giới hạn kết nối đồng thời xuống mức tối thiểu cố định",
                    False,
                ),
            ],
            "Đo đạc điểm nghẽn trước khi tối ưu, tránh truy vấn N+1 và xử lý batch bất đồng bộ là chuẩn kiến trúc hiệu năng cao.",
        ),
    ]

    built: list[tuple[QuestionModel, list[tuple[str, str, bool]]]] = []
    for idx, (diff, qtype, topic, qtext, opts, expl) in enumerate(raw_specs, start=1):
        qid = f"{bank_id}-q{idx:02d}"
        q_model = QuestionModel(
            id=qid,
            bank_id=bank_id,
            question_type=qtype,
            difficulty=diff,
            text=qtext,
            explanation=expl,
            topic=topic[:120],
            created_at=ts,
        )
        opt_tuples = [
            (f"{qid}-opt{o_idx}", o_text, is_corr)
            for o_idx, (o_text, is_corr) in enumerate(opts, start=1)
        ]
        built.append((q_model, opt_tuples))
    return built


async def _upsert_question_bank(
    session: AsyncSession, spec: CourseSpec, cid: str
) -> str:
    bank_id = f"qb-{cid}"
    bank = QuestionBankModel(
        id=bank_id,
        course_id=cid,
        title=f"Ngân hàng Đề thi Chuẩn: {spec.title[:180]}",
        category="MODULE_EXAM",
        description=f"Bộ đề 13 câu chuẩn hóa (5 Dễ, 5 Trung bình, 3 Khó) đối chiếu theo {spec.source_label}.",
        created_at="2026-11-15T08:00:00Z",
    )
    await session.merge(bank)
    for q_model, opt_tuples in _build_questions_for_course(spec, bank_id):
        await session.merge(q_model)
        keep_opt_ids = [opt_id for opt_id, _, _ in opt_tuples]
        await session.execute(
            delete(QuestionOptionModel).where(
                QuestionOptionModel.question_id == q_model.id,
                QuestionOptionModel.id.not_in(keep_opt_ids),
            )
        )
        for opt_id, opt_text, is_corr in opt_tuples:
            await session.merge(
                QuestionOptionModel(
                    id=opt_id,
                    question_id=q_model.id,
                    option_text=opt_text,
                    is_correct=is_corr,
                    order_index=int(opt_id.rsplit("opt", maxsplit=1)[-1]) - 1,
                )
            )
    return bank_id


async def _upsert_video_annotations(
    session: AsyncSession,
    vid_id: str,
    spec: CourseSpec,
    video_idx: int,
    video: dict[str, str],
    articles: list[dict[str, str]],
) -> None:
    await session.execute(
        delete(InteractiveTranscriptModel).where(
            InteractiveTranscriptModel.item_id == vid_id
        )
    )
    await session.execute(
        delete(InVideoQuizModel).where(InVideoQuizModel.item_id == vid_id)
    )
    for ts_sec, txt in _build_transcripts(spec, video_idx, video, articles):
        session.add(
            InteractiveTranscriptModel(
                item_id=vid_id, timestamp_seconds=ts_sec, text=txt
            )
        )
    for ts_sec, q_txt, opts, corr_idx, expl in _build_in_video_quizzes(spec, video_idx):
        session.add(
            InVideoQuizModel(
                item_id=vid_id,
                timestamp_seconds=ts_sec,
                question=q_txt,
                options=opts,
                correct_option_index=corr_idx,
                explanation=expl,
            )
        )


def _build_rubric(spec: CourseSpec) -> list[dict[str, Any]]:
    c1, c2, c3, _ = spec.concepts
    return [
        {
            "criterion": f"1. Cơ sở Lý thuyết & Kiến trúc ({c1})",
            "max_points": 40,
            "description": f"Phân tích chính xác nguyên lý {c1} và phương pháp áp dụng vào bài toán thực tế.",
        },
        {
            "criterion": f"2. Triển khai & Kiểm thử Biên ({c2}, {c3})",
            "max_points": 30,
            "description": "Mã nguồn hoặc mô hình sạch, bao phủ đầy đủ test chuẩn và trường hợp biên.",
        },
        {
            "criterion": f"3. Báo cáo & Đối chiếu Nguồn ({spec.source_label[:40]})",
            "max_points": 30,
            "description": "Trình bày khoa học, có phân tích độ phức tạp và dẫn chứng đối chiếu rõ ràng.",
        },
    ]


async def _upgrade_legacy_course(
    session: AsyncSession,
    spec: CourseSpec,
    cid: str,
    bank_id: str,
    exemplar: DomainExemplar,
    v1: dict[str, str],
    v2: dict[str, str],
    articles: list[dict[str, str]],
) -> list[str]:
    """Upgrade base/demo courses and [INT1306] in-place to full 3-week, >=10-item depth."""
    weeks_res = await session.execute(
        select(WeekModuleModel)
        .where(WeekModuleModel.course_id == cid)
        .order_by(WeekModuleModel.week_number.asc())
    )
    existing_weeks = list(weeks_res.scalars().all())

    items_res = await session.execute(
        select(LearningItemModel)
        .join(LessonModel, LearningItemModel.lesson_id == LessonModel.id)
        .join(WeekModuleModel, LessonModel.week_module_id == WeekModuleModel.id)
        .where(WeekModuleModel.course_id == cid)
        .order_by(
            WeekModuleModel.week_number.asc(),
            LessonModel.order_index.asc(),
            LearningItemModel.order_index.asc(),
        )
    )
    existing_items = list(items_res.scalars().all())
    item_ids: list[str] = []

    vid_idx = 0
    read_idx = 0
    has_lab = False
    has_peer = False
    has_practice = False
    graded_count = 0

    for it in existing_items:
        item_ids.append(it.id)
        if it.type == ItemType.VIDEO:
            vid_idx += 1
            chosen = v1 if vid_idx % 2 == 1 else v2
            it.video_url = chosen["url"]
            it.vtt_subtitle_url = ""
            await _upsert_video_annotations(
                session, it.id, spec, 1 if vid_idx % 2 == 1 else 2, chosen, articles
            )
        elif it.type == ItemType.READING:
            read_idx += 1
            if len(it.reading_markdown or "") < 700:
                part = 1 if read_idx == 1 else (2 if read_idx == 2 else 3)
                it.reading_markdown = _build_reading_markdown(
                    spec, part, exemplar, v1, v2, articles
                )
        elif it.type == ItemType.AUTO_GRADED_LAB:
            has_lab = True
            if (
                "solve_metrics" in (it.starter_code or "")
                or not (it.starter_code or "").strip()
            ):
                lab_title, lab_starter, lab_tests = _select_lab(spec, exemplar)
                it.title = lab_title[:250]
                it.starter_code = lab_starter
                it.language = "python"
                it.test_cases_json = json.dumps(
                    [
                        {"input": inp, "expected_output": exp, "is_hidden": hid}
                        for inp, exp, hid in lab_tests
                    ]
                )
        elif it.type == ItemType.PEER_REVIEW:
            has_peer = True
        elif it.type == ItemType.PRACTICE_QUIZ:
            has_practice = True
            qm = await session.get(QuizMatrixModel, it.id)
            if qm is None:
                await session.merge(
                    QuizMatrixModel(
                        item_id=it.id,
                        bank_id=bank_id,
                        time_limit_minutes=15,
                        passing_threshold_percent=70.0,
                        easy_count=4,
                        medium_count=4,
                        hard_count=2,
                        shuffle_options=True,
                        max_attempts=3,
                        cooldown_hours=8,
                    )
                )
        elif it.type == ItemType.GRADED_QUIZ:
            graded_count += 1
            qm = await session.get(QuizMatrixModel, it.id)
            if qm is None:
                await session.merge(
                    QuizMatrixModel(
                        item_id=it.id,
                        bank_id=bank_id,
                        time_limit_minutes=15,
                        passing_threshold_percent=80.0,
                        easy_count=4,
                        medium_count=4,
                        hard_count=2,
                        shuffle_options=True,
                        max_attempts=3,
                        cooldown_hours=8,
                    )
                )

    week_by_num = {w.week_number: w for w in existing_weeks}
    _, c2, c3, c4 = spec.concepts

    # Ensure Weeks 2 & 3 exist
    for w_num, w_title, w_sum in (
        (2, spec.week_titles[1], f"Thực hành chuyên sâu về {c2} và {c3}."),
        (
            3,
            spec.week_titles[2],
            f"Tổng hợp kiến trúc {c4}, kiểm định và đồ án cuối khóa.",
        ),
    ):
        if w_num not in week_by_num:
            wid = f"{cid}-w{w_num}"
            w_model = WeekModuleModel(
                id=wid,
                course_id=cid,
                week_number=w_num,
                title=w_title,
                summary=w_sum,
            )
            await session.merge(w_model)
            week_by_num[w_num] = w_model

    await session.flush()

    w2_id = week_by_num[2].id
    w3_id = week_by_num[3].id
    l_w2_id = f"{cid}-ext-l2"
    l_w3_id = f"{cid}-ext-l3"

    lab_title, lab_starter, lab_tests = _select_lab(spec, exemplar)
    candidates_to_add: list[tuple[str, int, LearningItemModel]] = []
    existing_id_set = set(item_ids)

    if (
        vid_idx < 2
        and f"{cid}-ext-v1" not in existing_id_set
        and (vid_idx == 0 or f"{cid}-ext-v2" in existing_id_set)
    ):
        v1_ext_id = f"{cid}-ext-v1"
        candidates_to_add.append(
            (
                week_by_num[1].id,
                1,
                LearningItemModel(
                    id=v1_ext_id,
                    lesson_id=f"{cid}-ext-l1",
                    title=f"Video 1.1: {v1['title'][:110]} ({v1['channel'][:35]})",
                    type=ItemType.VIDEO,
                    estimated_minutes=15,
                    video_url=v1["url"],
                    order_index=5,
                ),
            )
        )
    if vid_idx < 2 and f"{cid}-ext-v2" not in existing_id_set:
        v_ext_id = f"{cid}-ext-v2"
        candidates_to_add.append(
            (
                w2_id,
                2,
                LearningItemModel(
                    id=v_ext_id,
                    lesson_id=l_w2_id,
                    title=f"Video 2.1: {v2['title'][:110]} ({v2['channel'][:35]})",
                    type=ItemType.VIDEO,
                    estimated_minutes=16,
                    video_url=v2["url"],
                    order_index=0,
                ),
            )
        )
    if (
        read_idx < 3
        and f"{cid}-ext-r1" not in existing_id_set
        and (read_idx == 0 or f"{cid}-ext-r2" in existing_id_set)
    ):
        candidates_to_add.append(
            (
                week_by_num[1].id,
                1,
                LearningItemModel(
                    id=f"{cid}-ext-r1",
                    lesson_id=f"{cid}-ext-l1",
                    title=f"Tài liệu Đọc 1.1: Lý thuyết Nền tảng ({spec.concepts[0][:55]})",
                    type=ItemType.READING,
                    estimated_minutes=18,
                    reading_markdown=_build_reading_markdown(
                        spec, 1, exemplar, v1, v2, articles
                    ),
                    order_index=4,
                ),
            )
        )
    if (
        graded_count < 2
        and f"{cid}-ext-gq1" not in existing_id_set
        and (graded_count == 0 or f"{cid}-ext-gq2" in existing_id_set)
    ):
        gq1_ext_id = f"{cid}-ext-gq1"
        candidates_to_add.append(
            (
                week_by_num[1].id,
                1,
                LearningItemModel(
                    id=gq1_ext_id,
                    lesson_id=f"{cid}-ext-l1",
                    title=f"Graded Quiz 1: Đánh giá Nền tảng Tuần 1 ({spec.concepts[0][:50]})",
                    type=ItemType.GRADED_QUIZ,
                    estimated_minutes=15,
                    quiz_matrix_id=gq1_ext_id,
                    order_index=6,
                ),
            )
        )
    if not has_practice:
        pq_ext_id = f"{cid}-ext-pq1"
        candidates_to_add.append(
            (
                w2_id,
                2,
                LearningItemModel(
                    id=pq_ext_id,
                    lesson_id=l_w2_id,
                    title=f"Practice Quiz: Kiểm tra Kiến thức {c2[:70]}",
                    type=ItemType.PRACTICE_QUIZ,
                    estimated_minutes=10,
                    quiz_matrix_id=pq_ext_id,
                    order_index=1,
                ),
            )
        )
    if not has_lab:
        lab_ext_id = f"{cid}-ext-lab1"
        candidates_to_add.append(
            (
                w2_id,
                2,
                LearningItemModel(
                    id=lab_ext_id,
                    lesson_id=l_w2_id,
                    title=lab_title[:250],
                    type=ItemType.AUTO_GRADED_LAB,
                    estimated_minutes=30,
                    language="python",
                    starter_code=lab_starter,
                    test_cases_json=json.dumps(
                        [
                            {"input": inp, "expected_output": exp, "is_hidden": hid}
                            for inp, exp, hid in lab_tests
                        ]
                    ),
                    order_index=2,
                ),
            )
        )
    if read_idx < 2:
        candidates_to_add.append(
            (
                w2_id,
                2,
                LearningItemModel(
                    id=f"{cid}-ext-r2",
                    lesson_id=l_w2_id,
                    title=f"Tài liệu Đọc Chuyên sâu: Thực hành & Tối ưu {c2[:55]}",
                    type=ItemType.READING,
                    estimated_minutes=18,
                    reading_markdown=_build_reading_markdown(
                        spec, 2, exemplar, v1, v2, articles
                    ),
                    order_index=3,
                ),
            )
        )

    candidates_to_add.append(
        (
            w3_id,
            3,
            LearningItemModel(
                id=f"{cid}-ext-r3",
                lesson_id=l_w3_id,
                title=f"Tài liệu Đọc Tổng kết: {c4[:60]} & Đề cương Đồ án",
                type=ItemType.READING,
                estimated_minutes=20,
                reading_markdown=_build_reading_markdown(
                    spec, 3, exemplar, v1, v2, articles
                ),
                order_index=0,
            ),
        )
    )
    if graded_count < 2:
        gq_ext_id = f"{cid}-ext-gq2"
        candidates_to_add.append(
            (
                w3_id,
                3,
                LearningItemModel(
                    id=gq_ext_id,
                    lesson_id=l_w3_id,
                    title=f"Graded Quiz 2: Tổng kết {c3[:55]} & {c4[:55]}",
                    type=ItemType.GRADED_QUIZ,
                    estimated_minutes=15,
                    quiz_matrix_id=gq_ext_id,
                    order_index=1,
                ),
            )
        )
    if not has_peer:
        candidates_to_add.append(
            (
                w3_id,
                3,
                LearningItemModel(
                    id=f"{cid}-ext-peer1",
                    lesson_id=l_w3_id,
                    title=f"Đồ án Cuối khóa (Peer Review): {spec.title[:130]}",
                    type=ItemType.PEER_REVIEW,
                    estimated_minutes=45,
                    rubric_criteria_json=json.dumps(_build_rubric(spec)),
                    essay_grading_mode="PEER_REVIEW",
                    required_peer_reviews=3,
                    order_index=2,
                ),
            )
        )

    # Ensure Week 2 and Week 3 have extension lessons if needed
    used_lessons: set[str] = set()
    existing_id_set = set(item_ids)
    for target_wid, w_num, item_model in candidates_to_add:
        if item_model.id in existing_id_set and len(item_ids) >= 10:
            continue
        if item_model.lesson_id not in used_lessons:
            used_lessons.add(item_model.lesson_id)
            if w_num == 1:
                l_title = (
                    f"Bài 1.2: Bài giảng & Đánh giá Nền tảng {spec.concepts[0][:50]}"
                )
            elif w_num == 2:
                l_title = f"Bài 2.2: Thực hành Chuyên sâu {c2[:50]} & {c3[:45]}"
            else:
                l_title = f"Bài 3.1: Tổng kết {c4[:55]} & Đồ án Cuối khóa"
            await session.merge(
                LessonModel(
                    id=item_model.lesson_id,
                    week_module_id=target_wid,
                    title=l_title,
                    estimated_minutes=45,
                    order_index=5,
                )
            )
            await session.flush()

        await session.merge(item_model)
        if item_model.id not in existing_id_set:
            item_ids.append(item_model.id)
            existing_id_set.add(item_model.id)

        if item_model.type == ItemType.VIDEO:
            await session.flush()
            v_is_first = item_model.id.endswith("-v1")
            await _upsert_video_annotations(
                session,
                item_model.id,
                spec,
                1 if v_is_first else 2,
                v1 if v_is_first else v2,
                articles,
            )
        elif item_model.type in (ItemType.PRACTICE_QUIZ, ItemType.GRADED_QUIZ):
            await session.flush()
            await session.merge(
                QuizMatrixModel(
                    item_id=item_model.id,
                    bank_id=bank_id,
                    time_limit_minutes=15,
                    passing_threshold_percent=(
                        70.0 if item_model.type == ItemType.PRACTICE_QUIZ else 80.0
                    ),
                    easy_count=4,
                    medium_count=4,
                    hard_count=2,
                    shuffle_options=True,
                    max_attempts=3,
                    cooldown_hours=8,
                )
            )

    await session.flush()
    return item_ids


async def build_or_upgrade_course_content(
    session: AsyncSession,
    spec: CourseSpec,
    existing_course: CourseModel | None,
) -> list[str]:
    """Populate/upgrade full 3-week, >=10-item web-curated curriculum and 13-question bank in-place."""
    cid = existing_course.id if existing_course else spec.id
    exemplar = get_domain_exemplar(spec)
    v1, v2, articles = _get_curated_media(spec)
    bank_id = await _upsert_question_bank(session, spec, cid)

    # Check if course uses legacy week/item IDs (base 7 courses + INT1306)
    if existing_course is not None:
        w1_canonical = await session.get(WeekModuleModel, f"{cid}-w1")
        if w1_canonical is None:
            existing_weeks_res = await session.execute(
                select(WeekModuleModel.id).where(WeekModuleModel.course_id == cid)
            )
            if list(existing_weeks_res.scalars().all()):
                return await _upgrade_legacy_course(
                    session, spec, cid, bank_id, exemplar, v1, v2, articles
                )

    w1_title, w2_title, w3_title = spec.week_titles
    c1, c2, c3, c4 = spec.concepts
    rubric = _build_rubric(spec)
    lab_title, lab_starter, lab_tests = _select_lab(spec, exemplar)

    w1_id = f"{cid}-w1"
    w2_id = f"{cid}-w2"
    w3_id = f"{cid}-w3"
    for w in (
        WeekModuleModel(
            id=w1_id,
            course_id=cid,
            week_number=1,
            title=w1_title,
            summary=f"Phân tích nguyên lý {c1} và {c2} theo tài liệu {spec.source_label}.",
        ),
        WeekModuleModel(
            id=w2_id,
            course_id=cid,
            week_number=2,
            title=w2_title,
            summary=f"Thực hành lập trình và kiểm thử chuyên sâu về {c2} và {c3}.",
        ),
        WeekModuleModel(
            id=w3_id,
            course_id=cid,
            week_number=3,
            title=w3_title,
            summary=f"Tối ưu {c4}, hoàn thành bài kiểm tra tổng kết và đồ án Rubric.",
        ),
    ):
        await session.merge(w)

    for lesson in (
        LessonModel(
            id=f"{cid}-l1",
            week_module_id=w1_id,
            title=f"Bài 1.1: Tổng quan & Nguyên lý {c1[:60]}",
            estimated_minutes=40,
            order_index=0,
        ),
        LessonModel(
            id=f"{cid}-l2",
            week_module_id=w1_id,
            title=f"Bài 1.2: Phân tích Chuyên sâu & Kiểm tra {c2[:55]}",
            estimated_minutes=35,
            order_index=1,
        ),
        LessonModel(
            id=f"{cid}-l3",
            week_module_id=w2_id,
            title=f"Bài 2.1: Bài giảng & Thực hành {c3[:55]}",
            estimated_minutes=45,
            order_index=0,
        ),
        LessonModel(
            id=f"{cid}-l4",
            week_module_id=w2_id,
            title="Bài 2.2: Đánh giá Năng lực Giữa khóa",
            estimated_minutes=20,
            order_index=1,
        ),
        LessonModel(
            id=f"{cid}-l5",
            week_module_id=w3_id,
            title=f"Bài 3.1: Tổng kết {c4[:55]} & Đồ án Cuối khóa",
            estimated_minutes=65,
            order_index=0,
        ),
    ):
        await session.merge(lesson)

    v1_id = f"{cid}-v1"
    v2_id = f"{cid}-v2"
    pq_id = f"{cid}-pq1"
    gq1_id = f"{cid}-gq1"
    gq2_id = f"{cid}-gq2"
    lab_id = f"{cid}-lab1"
    peer_id = f"{cid}-peer1"

    items = [
        LearningItemModel(
            id=v1_id,
            lesson_id=f"{cid}-l1",
            title=f"Video 1.1: {v1['title'][:110]} ({v1['channel'][:35]})",
            type=ItemType.VIDEO,
            estimated_minutes=15,
            video_url=v1["url"],
            order_index=0,
        ),
        LearningItemModel(
            id=f"{cid}-r1",
            lesson_id=f"{cid}-l1",
            title=f"Tài liệu Đọc 1.1: Lý thuyết Nền tảng ({c1[:58]})",
            type=ItemType.READING,
            estimated_minutes=18,
            reading_markdown=_build_reading_markdown(
                spec, 1, exemplar, v1, v2, articles
            ),
            order_index=1,
        ),
        LearningItemModel(
            id=pq_id,
            lesson_id=f"{cid}-l1",
            title="Practice Quiz: Kiểm tra Kiến thức Nền tảng",
            type=ItemType.PRACTICE_QUIZ,
            estimated_minutes=10,
            quiz_matrix_id=pq_id,
            order_index=2,
        ),
        LearningItemModel(
            id=f"{cid}-r2",
            lesson_id=f"{cid}-l2",
            title=f"Tài liệu Đọc 1.2: Thực hành & Kiểm soát Rủi ro ({c2[:48]})",
            type=ItemType.READING,
            estimated_minutes=18,
            reading_markdown=_build_reading_markdown(
                spec, 2, exemplar, v1, v2, articles
            ),
            order_index=0,
        ),
        LearningItemModel(
            id=gq1_id,
            lesson_id=f"{cid}-l2",
            title="Graded Quiz 1: Đánh giá Nền tảng Tuần 1",
            type=ItemType.GRADED_QUIZ,
            estimated_minutes=15,
            quiz_matrix_id=gq1_id,
            order_index=1,
        ),
        LearningItemModel(
            id=v2_id,
            lesson_id=f"{cid}-l3",
            title=f"Video 2.1: {v2['title'][:110]} ({v2['channel'][:35]})",
            type=ItemType.VIDEO,
            estimated_minutes=16,
            video_url=v2["url"],
            order_index=0,
        ),
        LearningItemModel(
            id=lab_id,
            lesson_id=f"{cid}-l3",
            title=lab_title[:250],
            type=ItemType.AUTO_GRADED_LAB,
            estimated_minutes=30,
            language="python",
            starter_code=lab_starter,
            test_cases_json=json.dumps(
                [
                    {"input": inp, "expected_output": exp, "is_hidden": hid}
                    for inp, exp, hid in lab_tests
                ]
            ),
            order_index=1,
        ),
        LearningItemModel(
            id=gq2_id,
            lesson_id=f"{cid}-l4",
            title="Graded Quiz 2: Tổng kết Thuật toán & Kiến trúc",
            type=ItemType.GRADED_QUIZ,
            estimated_minutes=15,
            quiz_matrix_id=gq2_id,
            order_index=0,
        ),
        LearningItemModel(
            id=f"{cid}-r3",
            lesson_id=f"{cid}-l5",
            title=f"Tài liệu Đọc 3.1: Tổng kết {c4[:52]} & Đề cương Đồ án",
            type=ItemType.READING,
            estimated_minutes=20,
            reading_markdown=_build_reading_markdown(
                spec, 3, exemplar, v1, v2, articles
            ),
            order_index=0,
        ),
        LearningItemModel(
            id=peer_id,
            lesson_id=f"{cid}-l5",
            title=f"Đồ án Cuối khóa (Peer Review): {spec.title[:140]}",
            type=ItemType.PEER_REVIEW,
            estimated_minutes=45,
            rubric_criteria_json=json.dumps(rubric),
            essay_grading_mode="PEER_REVIEW",
            required_peer_reviews=3,
            order_index=1,
        ),
    ]
    for item in items:
        await session.merge(item)
    await session.flush()

    for qm_id, pass_pct in ((pq_id, 70.0), (gq1_id, 80.0), (gq2_id, 80.0)):
        await session.merge(
            QuizMatrixModel(
                item_id=qm_id,
                bank_id=bank_id,
                time_limit_minutes=15,
                passing_threshold_percent=pass_pct,
                easy_count=4,
                medium_count=4,
                hard_count=2,
                shuffle_options=True,
                max_attempts=3,
                cooldown_hours=8,
            )
        )

    await _upsert_video_annotations(session, v1_id, spec, 1, v1, articles)
    await _upsert_video_annotations(session, v2_id, spec, 2, v2, articles)

    return [it.id for it in items]
