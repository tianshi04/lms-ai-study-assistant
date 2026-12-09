"""Authentic domain code/math exemplars and domain-specific Python labs for all 151 courses."""

from __future__ import annotations

from dataclasses import dataclass

from src.scripts.seeds.thesis_catalog_specs import CourseSpec


@dataclass(frozen=True)
class DomainExemplar:
    """Native language/notation example (for Readings) + compatible Python Auto-Graded Lab."""

    lang_tag: str
    reading_code: str
    reading_caption: str
    lab_title: str
    lab_starter: str
    lab_tests: tuple[tuple[str, str, bool], ...]


_DOMAIN_EXEMPLARS: dict[str, DomainExemplar] = {
    "calculus": DomainExemplar(
        lang_tag="latex",
        reading_caption="Khai triển Taylor-Maclaurin & Quy tắc Tích phân Suy rộng",
        reading_code=(
            "\\lim_{x \\to 0} \\frac{\\sin x - x}{x^3} = \\lim_{x \\to 0} \\frac{(x - \\frac{x^3}{6} + o(x^3)) - x}{x^3} = -\\frac{1}{6}\n\n"
            "\\int_{a}^{b} f(x)\\,dx \\approx \\frac{h}{2}\\left[f(x_0) + 2\\sum_{i=1}^{n-1} f(x_i) + f(x_n)\\right],\\quad h = \\frac{b - a}{n}"
        ),
        lab_title="Auto-Graded Lab: Xấp xỉ Đạo hàm Trung tâm & Tích phân Hình thang",
        lab_starter=(
            "def central_diff(fx_plus: float, fx_minus: float, h: float) -> float:\n"
            '    """Tính xấp xỉ đạo hàm trung tâm f\'(x) ≈ (f(x+h) - f(x-h)) / (2h)."""\n'
            "    # TODO: Áp dụng sai phân trung tâm bậc 2\n"
            "    pass\n"
        ),
        lab_tests=(
            ("4.41, 3.61, 0.1", "4.000000000000002", False),
            ("1.21, 0.81, 0.1", "2.0", False),
            ("9.0, 9.0, 0.5", "0.0", True),
        ),
    ),
    "linear_algebra": DomainExemplar(
        lang_tag="python",
        reading_caption="Biểu diễn Hệ phương trình Tuyến tính Ax = b & Khử Gauss",
        reading_code=(
            "import numpy as np\n\n"
            "A = np.array([[2.0, 1.0, -1.0], [-3.0, -1.0, 2.0], [-2.0, 1.0, 2.0]])\n"
            "b = np.array([8.0, -11.0, -3.0])\n"
            "det_A = np.linalg.det(A)\n"
            "x = np.linalg.solve(A, b)  # Nghiệm duy nhất khi det(A) != 0\n"
            "eigvals, eigvecs = np.linalg.eig(A)"
        ),
        lab_title="Auto-Graded Lab: Tính Định thức Ma trận 2x2 & Vết Ma trận (Trace)",
        lab_starter=(
            "def det_2x2(mat: list[list[int]]) -> int:\n"
            '    """Tính định thức ma trận vuông cấp 2: a*d - b*c."""\n'
            "    # TODO: Trả về mat[0][0] * mat[1][1] - mat[0][1] * mat[1][0]\n"
            "    pass\n"
        ),
        lab_tests=(
            ("[[3, 8], [4, 6]]", "-14", False),
            ("[[1, 0], [0, 1]]", "1", False),
            ("[[2, 4], [1, 2]]", "0", True),
        ),
    ),
    "probability": DomainExemplar(
        lang_tag="latex",
        reading_caption="Định lý Bayes & Phân phối Chuẩn trong Suy diễn Thống kê",
        reading_code=(
            "P(H \\mid E) = \\frac{P(E \\mid H)\\,P(H)}{P(E \\mid H)\\,P(H) + P(E \\mid \\neg H)\\,P(\\neg H)}\n\n"
            "Z = \\frac{\\bar{X} - \\mu_0}{\\sigma / \\sqrt{n}} \\sim \\mathcal{N}(0, 1)"
        ),
        lab_title="Auto-Graded Lab: Tính Xác suất Hậu nghiệm Bayes P(H|E)",
        lab_starter=(
            "def bayes_posterior(p_e_given_h: float, p_h: float, p_e_given_not_h: float) -> float:\n"
            '    """Tính P(H|E) theo Định lý Bayes làm tròn 4 chữ số thập phân."""\n'
            "    # TODO: num = p_e_given_h * p_h; den = num + p_e_given_not_h * (1 - p_h)\n"
            "    pass\n"
        ),
        lab_tests=(
            ("0.9, 0.01, 0.05", "0.1538", False),
            ("0.8, 0.5, 0.2", "0.8", False),
            ("1.0, 0.25, 0.0", "1.0", True),
        ),
    ),
    "physics_digital": DomainExemplar(
        lang_tag="python",
        reading_caption="Cổng Logic Tổ hợp, Rút gọn Boole & Định luật Bảo toàn Năng lượng",
        reading_code=(
            "// Half-Adder trong SystemVerilog / Kỹ thuật Số\n"
            "module half_adder(input logic a, input logic b, output logic sum, output logic carry);\n"
            "  assign sum   = a ^ b;  // Cổng XOR\n"
            "  assign carry = a & b;  // Cổng AND\n"
            "endmodule"
        ),
        lab_title="Auto-Graded Lab: Mô phỏng Bộ Cộng Toàn phần (Full-Adder 1-bit)",
        lab_starter=(
            "def full_adder(a: int, b: int, cin: int) -> list[int]:\n"
            '    """Trả về [sum_bit, cout_bit] cho mạch cộng 1-bit đầu vào a, b, cin."""\n'
            "    # TODO: sum_bit = a ^ b ^ cin; cout = (a & b) | (cin & (a ^ b))\n"
            "    pass\n"
        ),
        lab_tests=(
            ("1, 1, 0", "[0, 1]", False),
            ("1, 1, 1", "[1, 1]", False),
            ("0, 1, 0", "[1, 0]", True),
        ),
    ),
    "c_lang": DomainExemplar(
        lang_tag="c",
        reading_caption="Quản lý Con trỏ, Cấp phát Động & Xử lý Bộ đệm An toàn trong C",
        reading_code=(
            "#include <stdio.h>\n"
            "#include <stdlib.h>\n\n"
            "int main(void) {\n"
            "    int n = 5;\n"
            "    int *arr = (int *)calloc(n, sizeof(int));\n"
            "    if (!arr) return 1;\n"
            "    for (int i = 0; i < n; ++i) arr[i] = (i + 1) * 10;\n"
            "    free(arr);\n"
            "    arr = NULL; // Tránh lỗi dangling pointer\n"
            "    return 0;\n"
            "}"
        ),
        lab_title="Auto-Graded Lab: Kiểm tra Dấu Ngoặc Hợp lệ bằng Stack",
        lab_starter=(
            "def is_valid_brackets(expr: str) -> bool:\n"
            '    """Kiểm tra tính cân bằng của cặp ngoặc (), [], {} trong biểu thức."""\n'
            "    # TODO: Dùng stack kiểm tra đóng mở ngoặc đúng thứ tự\n"
            "    pass\n"
        ),
        lab_tests=(
            ('"([]{})"', "True", False),
            ('"([)]"', "False", False),
            ('"{[]}"', "True", True),
        ),
    ),
    "cpp_algo": DomainExemplar(
        lang_tag="cpp",
        reading_caption="Tối ưu Nhập Xuất Fast I/O & Thư viện Chuẩn STL C++",
        reading_code=(
            "#include <bits/stdc++.h>\n"
            "using namespace std;\n\n"
            "int main() {\n"
            "    ios::sync_with_stdio(false);\n"
            "    cin.tie(nullptr);\n"
            "    vector<long long> a = {5, 1, 4, 2, 8};\n"
            "    sort(a.begin(), a.end()); // O(N log N)\n"
            "    priority_queue<long long, vector<long long>, greater<>> min_heap(a.begin(), a.end());\n"
            "    return 0;\n"
            "}"
        ),
        lab_title="Auto-Graded Lab: Tìm Kiếm Nhị phân (Lower Bound) Độ phức tạp O(log N)",
        lab_starter=(
            "def lower_bound_idx(nums: list[int], target: int) -> int:\n"
            '    """Trả về chỉ số đầu tiên có nums[i] >= target, hoặc len(nums) nếu không có."""\n'
            "    # TODO: Cài đặt Binary Search O(log N)\n"
            "    pass\n"
        ),
        lab_tests=(
            ("[1, 3, 5, 5, 9], 5", "2", False),
            ("[2, 4, 6], 10", "3", False),
            ("[1, 2, 3], 1", "0", True),
        ),
    ),
    "java_oop": DomainExemplar(
        lang_tag="java",
        reading_caption="Đa hình (Polymorphism), Interface Comparable & Stream API trong Java",
        reading_code=(
            "public record StudentScore(String id, double gpa) implements Comparable<StudentScore> {\n"
            "    @Override\n"
            "    public int compareTo(StudentScore other) {\n"
            "        int cmp = Double.compare(other.gpa, this.gpa);\n"
            "        return cmp != 0 ? cmp : this.id.compareTo(other.id);\n"
            "    }\n"
            "}"
        ),
        lab_title="Auto-Graded Lab: Xếp hạng Điểm Trung bình (Tie-Break Theo Mã SV)",
        lab_starter=(
            "def rank_top_student(records: list[tuple[str, float]]) -> str:\n"
            '    """Trả về mã SV có điểm cao nhất; nếu bằng điểm ưu tiên mã nhỏ hơn theo từ điển."""\n'
            "    # TODO: Dùng sorted/min với key=(-score, student_id)\n"
            "    pass\n"
        ),
        lab_tests=(
            ('[("B25DCCN02", 3.6), ("B25DCCN01", 3.6)]', '"B25DCCN01"', False),
            ('[("SV01", 3.2), ("SV02", 3.8)]', '"SV02"', False),
            ('[("PTIT01", 4.0)]', '"PTIT01"', True),
        ),
    ),
    "os_arch": DomainExemplar(
        lang_tag="python",
        reading_caption="Thuật toán Lập lịch CPU & Thay thế Trang FIFO / LRU",
        reading_code=(
            "# Mô phỏng Page Fault theo thuật toán thay thế trang FIFO\n"
            "from collections import deque\n\n"
            "def simulate_fifo(pages: list[int], frames: int) -> int:\n"
            "    queue, resident, faults = deque(), set(), 0\n"
            "    for p in pages:\n"
            "        if p not in resident:\n"
            "            faults += 1\n"
            "            if len(queue) == frames:\n"
            "                resident.remove(queue.popleft())\n"
            "            queue.append(p)\n"
            "            resident.add(p)\n"
            "    return faults"
        ),
        lab_title="Auto-Graded Lab: Đếm Số Lỗi Trang (Page Faults) Thuật toán FIFO",
        lab_starter=(
            "def count_fifo_page_faults(pages: list[int], capacity: int) -> int:\n"
            '    """Tính số lần Page Fault khi chạy dãy truy cập trang theo thuật toán FIFO."""\n'
            "    # TODO: Mô phỏng hàng đợi khung trang dung lượng capacity\n"
            "    pass\n"
        ),
        lab_tests=(
            ("[7, 0, 1, 2, 0, 3, 0, 4], 3", "7", False),
            ("[1, 2, 3, 1, 2, 3], 3", "3", False),
            ("[1, 2, 1, 2], 2", "2", True),
        ),
    ),
    "mcp_agents": DomainExemplar(
        lang_tag="typescript",
        reading_caption="Đăng ký Tool & JSON Schema Chuẩn Model Context Protocol (MCP)",
        reading_code=(
            'import { Server } from "@modelcontextprotocol/sdk/server/index.js";\n'
            'import { CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";\n\n'
            "server.setRequestHandler(CallToolRequestSchema, async (req) => {\n"
            '  if (req.params.name === "search_course_catalog") {\n'
            '    const query = String(req.params.arguments?.query ?? "");\n'
            '    return { content: [{ type: "text", text: `Results for ${query}` }] };\n'
            "  }\n"
            '  throw new Error("Unknown tool");\n'
            "});"
        ),
        lab_title="Auto-Graded Lab: Tính điểm Reciprocal Rank Fusion (RRF) cho Hybrid RAG",
        lab_starter=(
            "def compute_rrf(dense_rank: int, bm25_rank: int, k: int = 60) -> float:\n"
            '    """Tính điểm kết hợp RRF = 1/(k + dense_rank) + 1/(k + bm25_rank), làm tròn 6 chữ số."""\n'
            "    # TODO: Kết hợp hai bảng xếp hạng Dense Vector và BM25 Lexical\n"
            "    pass\n"
        ),
        lab_tests=(
            ("1, 1, 60", "0.032787", False),
            ("1, 4, 60", "0.032018", False),
            ("10, 10, 60", "0.028571", True),
        ),
    ),
    "ai_deep": DomainExemplar(
        lang_tag="python",
        reading_caption="Scaled Dot-Product Attention & Vectorized Forward Pass trong PyTorch",
        reading_code=(
            "import math\n"
            "import torch\n"
            "import torch.nn.functional as F\n\n"
            "def scaled_dot_product_attention(q: torch.Tensor, k: torch.Tensor, v: torch.Tensor) -> torch.Tensor:\n"
            "    d_k = q.size(-1)\n"
            "    scores = (q @ k.transpose(-2, -1)) / math.sqrt(d_k)\n"
            "    weights = F.softmax(scores, dim=-1)\n"
            "    return weights @ v"
        ),
        lab_title="Auto-Graded Lab: Tính Tương đồng Cosine (Cosine Similarity) Vector Embedding",
        lab_starter=(
            "def cosine_similarity(a: list[float], b: list[float]) -> float:\n"
            '    """Tính dot(a, b) / (||a|| * ||b||), làm tròn 4 chữ số thập phân (trả 0.0 nếu vector 0)."""\n'
            "    # TODO: Cài đặt công thức Cosine Similarity\n"
            "    pass\n"
        ),
        lab_tests=(
            ("[1.0, 0.0], [1.0, 0.0]", "1.0", False),
            ("[1.0, 1.0], [1.0, -1.0]", "0.0", False),
            ("[3.0, 4.0], [6.0, 8.0]", "1.0", True),
        ),
    ),
    "data_science": DomainExemplar(
        lang_tag="python",
        reading_caption="Pipeline Tiền xử lý & Kiểm định Chéo Scikit-Learn Chống Data Leakage",
        reading_code=(
            "from sklearn.compose import ColumnTransformer\n"
            "from sklearn.impute import SimpleImputer\n"
            "from sklearn.pipeline import Pipeline\n"
            "from sklearn.preprocessing import OneHotEncoder, StandardScaler\n\n"
            "preprocessor = ColumnTransformer([\n"
            '    ("num", Pipeline([("imp", SimpleImputer()), ("sc", StandardScaler())]), ["age", "income"]),\n'
            '    ("cat", OneHotEncoder(handle_unknown="ignore"), ["major"]),\n'
            "])"
        ),
        lab_title="Auto-Graded Lab: Tính Chỉ số F1-Score từ Precision & Recall",
        lab_starter=(
            "def f1_score(tp: int, fp: int, fn: int) -> float:\n"
            '    """Tính 2*TP / (2*TP + FP + FN), làm tròn 4 chữ số (trả 0.0 nếu mẫu bằng 0)."""\n'
            "    # TODO: Trả về F1-score\n"
            "    pass\n"
        ),
        lab_tests=(
            ("40, 10, 10", "0.8", False),
            ("0, 0, 0", "0.0", False),
            ("90, 10, 0", "0.9474", True),
        ),
    ),
    "web_nextjs": DomainExemplar(
        lang_tag="typescript",
        reading_caption="Next.js App Router Server Component & TanStack Query Hydration",
        reading_code=(
            "// src/app/(marketing)/courses/page.tsx (Next.js 16 RSC + Suspense)\n"
            "export default async function CoursesPage() {\n"
            "  const initialCatalog = await fetchCatalogServer({ pageSize: 200 });\n"
            "  return <CourseCatalogClient initialCourses={initialCatalog.courses} />;\n"
            "}"
        ),
        lab_title="Auto-Graded Lab: Xây dựng Chuẩn hóa URL Slug & Phân trang Offset",
        lab_starter=(
            "def paginate_slice(total_items: int, page: int, page_size: int) -> list[int]:\n"
            '    """Trả về [start_idx, end_idx] (0-indexed, exclusive end) cho trang hiện tại (page >= 1)."""\n'
            "    # TODO: Tính start = (page - 1) * page_size, end = min(total_items, start + page_size)\n"
            "    pass\n"
        ),
        lab_tests=(
            ("151, 1, 12", "[0, 12]", False),
            ("151, 13, 12", "[144, 151]", False),
            ("0, 1, 12", "[0, 0]", True),
        ),
    ),
    "rust": DomainExemplar(
        lang_tag="rust",
        reading_caption="Ownership, Borrowing & Async Mutex trong Rust / Tokio",
        reading_code=(
            "use std::sync::Arc;\n"
            "use tokio::sync::RwLock;\n\n"
            "async fn increment_counter(state: Arc<RwLock<u64>>) -> u64 {\n"
            "    let mut guard = state.write().await;\n"
            "    *guard += 1;\n"
            "    *guard\n"
            "}"
        ),
        lab_title="Auto-Graded Lab: Mô phỏng Ring Buffer Dung lượng Cố định",
        lab_starter=(
            "def ring_buffer_tail(events: list[int], capacity: int) -> list[int]:\n"
            '    """Giữ lại tối đa `capacity` phần tử mới nhất theo thứ tự xuất hiện."""\n'
            "    # TODO: Trả về [] nếu capacity <= 0, ngược lại trả slice cuối\n"
            "    pass\n"
        ),
        lab_tests=(
            ("[10, 20, 30, 40], 2", "[30, 40]", False),
            ("[1, 2], 5", "[1, 2]", False),
            ("[9, 8], 0", "[]", True),
        ),
    ),
    "backend_rpc": DomainExemplar(
        lang_tag="protobuf",
        reading_caption="Hợp đồng Protobuf & Token Bucket Rate Limiter cho Microservices",
        reading_code=(
            'syntax = "proto3";\n'
            "package catalog.v1;\n\n"
            "service CatalogService {\n"
            "  rpc ListCourses(ListCoursesRequest) returns (ListCoursesResponse);\n"
            "}\n"
            "message ListCoursesRequest {\n"
            "  int32 page_size = 1;\n"
            "  string search_query = 2;\n"
            "}"
        ),
        lab_title="Auto-Graded Lab: Bộ Giới hạn Tốc độ Token Bucket (Rate Limiter)",
        lab_starter=(
            "def allow_requests(timestamps: list[int], window_sec: int, max_req: int) -> list[bool]:\n"
            '    """Sliding Window Rate Limiter: trả về True/False cho từng request theo giây."""\n'
            "    # TODO: Với mỗi t, đếm số request được chấp nhận trong [t - window_sec + 1, t]\n"
            "    pass\n"
        ),
        lab_tests=(
            ("[1, 1, 2, 12], 5, 2", "[True, True, False, True]", False),
            ("[0, 1, 2], 10, 3", "[True, True, True]", False),
            ("[5, 5, 5], 1, 1", "[True, False, False]", True),
        ),
    ),
    "database": DomainExemplar(
        lang_tag="sql",
        reading_caption="Chỉ mục B-Tree / HNSW & Tối ưu Truy vấn EXPLAIN ANALYZE trên PostgreSQL 17",
        reading_code=(
            "CREATE INDEX CONCURRENTLY idx_courses_status_org\n"
            "  ON courses (status, organization_id);\n\n"
            "CREATE INDEX idx_course_emb_hnsw\n"
            "  ON course_embeddings USING hnsw (embedding vector_cosine_ops)\n"
            "  WITH (m = 16, ef_construction = 64);"
        ),
        lab_title="Auto-Graded Lab: Tìm Bao đóng Thuộc tính (Attribute Closure X+) trong 3NF",
        lab_starter=(
            "def compute_closure(initial: str, fds: list[tuple[str, str]]) -> str:\n"
            '    """Tính bao đóng tập thuộc tính X+ theo danh sách phụ thuộc hàm (lhs -> rhs), sắp xếp A-Z."""\n'
            "    # TODO: Lặp cho tới khi không thêm được thuộc tính mới\n"
            "    pass\n"
        ),
        lab_tests=(
            ('"A", [("A", "B"), ("BC", "D")]', '"AB"', False),
            ('"AC", [("A", "B"), ("BC", "D")]', '"ABCD"', False),
            ('"X", [("Y", "Z")]', '"X"', True),
        ),
    ),
    "cloud_k8s": DomainExemplar(
        lang_tag="yaml",
        reading_caption="Triển khai Pod An toàn, Readiness Probe & Cilium NetworkPolicy",
        reading_code=(
            "apiVersion: cilium.io/v2\n"
            "kind: CiliumNetworkPolicy\n"
            "metadata:\n"
            "  name: lms-backend-egress-guard\n"
            "spec:\n"
            "  endpointSelector:\n"
            "    matchLabels:\n"
            "      app: lms-backend\n"
            "  egress:\n"
            "    - toEndpoints:\n"
            "        - matchLabels:\n"
            "            app: postgres"
        ),
        lab_title="Auto-Graded Lab: Lập lịch Cân bằng Pod vào Node (Bin-Packing Best Fit)",
        lab_starter=(
            "def can_schedule_pods(node_capacities: list[int], pod_requests: list[int]) -> bool:\n"
            '    """Kiểm tra có thể gán lần lượt từng pod vào node đầu tiên còn đủ CPU (First-Fit)."""\n'
            "    # TODO: Trừ dần node_capacities khi đủ chỗ, trả False nếu pod không vừa node nào\n"
            "    pass\n"
        ),
        lab_tests=(
            ("[4, 4], [2, 2, 3]", "True", False),
            ("[4, 2], [3, 3]", "False", False),
            ("[8], [2, 2, 4]", "True", True),
        ),
    ),
    "security": DomainExemplar(
        lang_tag="python",
        reading_caption="Xác thực Webhook HMAC-SHA512 & So sánh An toàn Thời gian Hằng (Constant-Time)",
        reading_code=(
            "import hashlib\n"
            "import hmac\n\n"
            "def verify_webhook_signature(raw_query: str, secret: str, signature_hex: str) -> bool:\n"
            "    expected = hmac.new(\n"
            "        secret.encode('utf-8'), raw_query.encode('utf-8'), hashlib.sha512\n"
            "    ).hexdigest()\n"
            "    return hmac.compare_digest(expected.lower(), signature_hex.lower())"
        ),
        lab_title="Auto-Graded Lab: Kiểm tra Khớp Prefix Chính sách Truy cập (Zero-Trust RBAC)",
        lab_starter=(
            "def is_domain_allowed(email: str, allowed_domains: list[str]) -> bool:\n"
            '    """Kiểm tra tên miền email (chính xác hoặc subdomain) có thuộc danh sách cho phép không."""\n'
            "    # TODO: Tách domain sau '@' và so sánh exact hoặc '.' + domain\n"
            "    pass\n"
        ),
        lab_tests=(
            ('"sv@stu.ptit.edu.vn", ["ptit.edu.vn"]', "True", False),
            ('"attacker@evilptit.edu.vn", ["ptit.edu.vn"]', "False", False),
            ('"admin@stanford.edu", ["stanford.edu"]', "True", True),
        ),
    ),
    "mobile": DomainExemplar(
        lang_tag="kotlin",
        reading_caption="Jetpack Compose State Hoisting & Unidirectional Data Flow",
        reading_code=(
            "@Composable\n"
            "fun CourseSearchBar(query: String, onQueryChange: (String) -> Unit) {\n"
            "    OutlinedTextField(\n"
            "        value = query,\n"
            "        onValueChange = onQueryChange,\n"
            '        label = { Text("Search courses") },\n'
            "        singleLine = true\n"
            "    )\n"
            "}"
        ),
        lab_title="Auto-Graded Lab: Kiểm tra Ngưỡng Khung hình Mượt 60fps (Frame Budget)",
        lab_starter=(
            "def dropped_frames(frame_times_ms: list[float], budget_ms: float = 16.67) -> int:\n"
            '    """Đếm số frame vượt quá ngân sách thời gian hiển thị 60fps."""\n'
            "    # TODO: Đếm phần tử > budget_ms\n"
            "    pass\n"
        ),
        lab_tests=(
            ("[10.2, 16.0, 22.5, 18.1], 16.67", "2", False),
            ("[8.0, 12.0, 16.67], 16.67", "0", False),
            ("[33.4, 25.0], 16.67", "2", True),
        ),
    ),
    "testing_otel": DomainExemplar(
        lang_tag="typescript",
        reading_caption="Playwright Page Object Model (POM) & OpenTelemetry Span Instrumentation",
        reading_code=(
            "export class CatalogPage {\n"
            "  constructor(private readonly page: Page) {}\n"
            "  async filterBySubject(label: string) {\n"
            '    await this.page.getByRole("button", { name: label }).click();\n'
            '    await expect(this.page.getByTestId("course-card").first()).toBeVisible();\n'
            "  }\n"
            "}"
        ),
        lab_title="Auto-Graded Lab: Tính Độ trễ Phân vị P95 (Latency Percentile)",
        lab_starter=(
            "def percentile_p95(latencies_ms: list[int]) -> int:\n"
            '    """Sắp xếp tăng dần và trả về phần tử tại vị trí ceil(0.95 * N) - 1."""\n'
            "    # TODO: Import math.ceil và tính p95\n"
            "    pass\n"
        ),
        lab_tests=(
            ("[10, 20, 30, 40, 50, 60, 70, 80, 90, 100]", "100", False),
            ("[12, 15, 18, 22, 25]", "25", False),
            ("[5]", "5", True),
        ),
    ),
    "finance_biz": DomainExemplar(
        lang_tag="latex",
        reading_caption="Giá trị Hiện tại Thuần (NPV), Độ Co giãn Cầu & Chỉ số Tài chính SaaS",
        reading_code=(
            "\\text{NPV} = \\sum_{t=0}^{T} \\frac{CF_t}{(1 + r)^t}, \\qquad "
            "L = \\frac{P - MC}{P} = -\\frac{1}{\\varepsilon_d}\n\n"
            "\\text{LTV} = \\frac{\\text{ARPU} \\times \\text{Gross Margin}}{\\text{Monthly Churn Rate}}"
        ),
        lab_title="Auto-Graded Lab: Tính Giá trị Hiện tại Thuần (NPV) Dự án Đầu tư",
        lab_starter=(
            "def compute_npv(cash_flows: list[float], discount_rate: float) -> float:\n"
            '    """Tính NPV = sum(cf / (1 + r)^t), làm tròn 2 chữ số thập phân."""\n'
            "    # TODO: t = 0..len-1\n"
            "    pass\n"
        ),
        lab_tests=(
            ("[-1000.0, 600.0, 600.0], 0.1", "41.32", False),
            ("[-500.0, 250.0, 250.0], 0.0", "0.0", False),
            ("[-100.0, 110.0], 0.1", "0.0", True),
        ),
    ),
}


def get_domain_exemplar(spec: CourseSpec) -> DomainExemplar:
    """Select the closest authentic domain code/math exemplar & lab for any CourseSpec."""
    cid = spec.id.lower()
    slug = spec.slug.lower()
    title = spec.title.lower()
    subj = spec.subject_slug.lower()

    if "bas1203" in cid or "bas1204" in cid or "giai-tich" in cid:
        return _DOMAIN_EXEMPLARS["calculus"]
    if "bas1201" in cid or "1806" in cid or "linear" in slug:
        return _DOMAIN_EXEMPLARS["linear_algebra"]
    if "bas1226" in cid or "probability" in title or "xác suất" in title:
        return _DOMAIN_EXEMPLARS["probability"]
    if "bas1224" in cid or "bas1227" in cid:
        return _DOMAIN_EXEMPLARS["physics_digital"]
    if "int1154" in cid or "int1155" in cid or "embedded" in slug or "cs50x" in cid:
        return _DOMAIN_EXEMPLARS["c_lang"]
    if (
        "int1339" in cid
        or "int1306" in cid
        or "int1358" in cid
        or "int1359" in cid
        or "6006" in cid
        or "icpc" in slug
        or "algorithms" in title
    ):
        return _DOMAIN_EXEMPLARS["cpp_algo"]
    if "int1332" in cid or "java" in title:
        return _DOMAIN_EXEMPLARS["java_oop"]
    if (
        "int13145" in cid
        or "int1319" in cid
        or "xv6" in cid
        or "os-" in slug
        or "compilers" in title
    ):
        return _DOMAIN_EXEMPLARS["os_arch"]
    if (
        "int1313" in cid
        or subj == "database-internals-vector-search"
        or "sql" in title
        or "postgres" in title
        or "redis" in title
        or "clickhouse" in title
    ):
        return _DOMAIN_EXEMPLARS["database"]
    if (
        subj == "agentic-ai-model-context-protocol-mcp"
        or "mcp" in title
        or "langgraph" in title
        or "rag" in title
    ):
        return _DOMAIN_EXEMPLARS["mcp_agents"]
    if (
        subj == "ai"
        or "deep-learning" in slug
        or "transformer" in title
        or "llm" in title
    ):
        return _DOMAIN_EXEMPLARS["ai_deep"]
    if subj in ("data-science", "mlops-data-engineering"):
        return _DOMAIN_EXEMPLARS["data_science"]
    if subj == "systems-programming-rust-c" or "rust" in title:
        return _DOMAIN_EXEMPLARS["rust"]
    if subj == "backend-microservices-connectrpc":
        return _DOMAIN_EXEMPLARS["backend_rpc"]
    if subj in (
        "cloud-computing-aws-google-cloud",
        "kubernetes-ebpf-cloud-native-devops",
    ):
        return _DOMAIN_EXEMPLARS["cloud_k8s"]
    if (
        subj == "cybersecurity-owasp-zero-trust"
        or "security" in title
        or "cryptography" in title
    ):
        return _DOMAIN_EXEMPLARS["security"]
    if subj == "mobile-cross-platform-development":
        return _DOMAIN_EXEMPLARS["mobile"]
    if subj == "software-testing-playwright-observability":
        return _DOMAIN_EXEMPLARS["testing_otel"]
    if subj in ("quantitative-finance-fintech", "business"):
        return _DOMAIN_EXEMPLARS["finance_biz"]
    if subj in (
        "modern-web-fullstack-next-js",
        "information-technology",
        "ai-product-management-tech-leadership",
    ):
        return _DOMAIN_EXEMPLARS["web_nextjs"]
    return _DOMAIN_EXEMPLARS["cpp_algo"]
