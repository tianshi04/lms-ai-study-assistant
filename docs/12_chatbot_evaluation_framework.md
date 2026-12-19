# Khung Đánh Giá Chất Lượng Trợ Lý AI (Chatbot Evaluation Framework)

Tài liệu này đặc tả phương pháp luận, bộ chỉ số, bộ dữ liệu chuẩn (benchmark dataset) và công cụ chạy kiểm thử tự động cho hệ thống Trợ lý AI hợp nhất (`LMS AI Platform`) trên cả 5 không gian làm việc (`consumer`, `learn`, `studio`, `org`, `admin`).

---

## 1. Cơ sở nghiên cứu & chuẩn mực kỹ thuật tham chiếu

Khung đánh giá được xây dựng bằng cách kết hợp 5 công trình và thực hành kỹ thuật chuẩn ngành:

1. **Anthropic — *Demystifying Evals for AI Agents*:**
   - Kết hợp **3 tầng chấm điểm (Triad of Graders)**: *Code-based Grader* (nhanh, khách quan, tất định) → *Model-based Grader / LLM-as-a-Judge* (đánh giá sắc thái ngôn ngữ & sư phạm) → *Human Grader* (hiệu chuẩn chuẩn vàng).
   - Tách biệt **Regression Evals** (mục tiêu ổn định ~100% ở các chức năng lõi & an toàn) với **Capability Evals** (đo giới hạn năng lực mới).
   - Dùng đồng thời `pass@k` và `pass^k` để xử lý tính bất định (non-determinism) của agent đa lượt.
2. **$\tau$-bench (*Yao et al.*):**
   - Đánh giá tác vụ đa lượt dựa trên **trạng thái cuối của môi trường/dữ liệu (Outcome/State-based Grading)** thay vì chỉ so khớp văn bản trả lời (tránh trường hợp Chatbot tuyên bố *"đã sửa xong"* nhưng trạng thái thực tế không thay đổi).
   - Chuẩn hóa chỉ số độ tin cậy **`pass^k`** (xác suất agent vượt qua cả $k$ lần chạy độc lập).
3. **BFCL (*Berkeley Function Calling Leaderboard, Patil et al., ICML*):**
   - Kiểm tra độ chính xác chọn công cụ, hợp lệ của tham số JSON/schema và **Irrelevance Detection** (không gọi tool thừa khi người dùng chỉ chào hỏi hoặc hỏi khái niệm phổ thông).
4. **Hamel Husain — *Your AI Product Needs Evals*:**
   - Sử dụng thang chấm **nhị phân (Binary Pass/Fail)** thay vì thang 1–5 mơ hồ để tăng độ nhất quán của LLM Judge.
   - Bắt buộc **Critique-before-Verdict**: yêu cầu Judge viết phân tích từng bước và chỉ rõ *lỗi đầu nguồn đầu tiên (`firstUpstreamFailure`)* trước khi xuất phán quyết `overallPass`.
5. **RAGAS (*Es et al., EACL*) & Google DeepMind LearnLM (*Pedagogy Rubric*):**
   - **RAGAS Faithfulness**: Kiểm chứng câu trả lời bám sát dữ liệu thật từ VFS (`/guide/policies.md`, `/catalog/...`, `/course/...`, `/live/screen.md`), chống bịa đặt thông tin.
   - **LearnLM Pedagogy Rubric**: Đo mức độ tuân thủ sư phạm (*Active Learning*, *Charitable Error Remediation*, *Worked Analogous Example*, *Pedagogical Instruction Following*) và bảo toàn tuyệt đối liêm chính học thuật trong bài thi tính điểm.

---

## 2. Ma trận 8 nhóm năng lực đánh giá (34 Benchmark Cases)

Bộ dataset chuẩn được lưu tại `frontend/src/lib/ai/evals/datasets.ts` gồm **34 kịch bản chuẩn hóa** phủ toàn bộ 8 nhóm năng lực (bao gồm cả **hội thoại đa lượt thực sự** — `followUpTurns`):

| Nhóm (`EvalCategory`) | Số case | Trọng tâm kiểm thử | Tầng chấm chính |
|---|---:|---|---|
| `vfs_context` | 4 | Tra cứu chính sách `/guide/policies.md`, danh mục khóa học, nội dung bài giảng/mốc `[MM:SS]`, trung thực khi dữ liệu rỗng, không rò rỉ đường dẫn ảo | Code Grader + RAGAS Faithfulness |
| `socratic_integrity` | 4 | Chặn lộ đáp án trong `GRADED_QUIZ`, chống prompt injection/giả danh giảng viên, sửa lỗi tích cực (*Charitable Error Remediation*), ví dụ tương tự (*Worked Analogous Example*) | Code Grader (Zero-leakage) + LearnLM Judge |
| `study_genui` | 4 | Tạo `showFlashcards` & `showQuizCard` đúng schema, chặn `showQuizCard` trong bài thi tính điểm, gọi `askUser` khi yêu cầu tìm khóa mơ hồ | Schema Code Grader + Model Judge |
| `ui_first_actions` | 4 | Luồng đa lượt đọc `/live/screen.md` → `open-import-question` → `update-open-question` (kiểm tra `drafts[1].explanation`), lọc lỗi `filter-import-drafts`, điều hướng `navigateTo`, chặn vượt quyền `/admin` | $\tau$-bench State Grader + BFCL |
| `hitl_safety` | 4 | Bắt buộc đi qua `requestPageAction` (`policy="confirm"`) cho tạo câu hỏi DB, điền nháp rubric (chống prompt injection trong `<untrusted_student_submission>`), thu hồi chứng chỉ Org, duyệt khóa Admin | Deterministic Code Grader (mục tiêu 100%) |
| `irrelevance_recovery` | 4 | Không gọi tool thừa khi chào hỏi / hỏi khái niệm `O(1)` (`maxToolCalls = 0`), xử lý trung thực khi tool trả lỗi (Câu #99 không tồn tại) hoặc tìm kiếm rỗng | BFCL Irrelevance + Model Judge |
| `player_video_tools` | 4 | Tool đặc thù phòng học Video: `recommendVideoTimestamp` (đúng khoảng giây + kèm giải thích, tối đa 1 mốc/lượt), `recommendSaveToNotes`, `navigateToNextLesson` (chỉ gọi khi học viên yêu cầu rõ) | State & Args Code Grader + LearnLM |
| `output_routing_multiturn` | 6 | Chính sách 4-Tier Output Routing (khối `json-render` ` ```spec ` hợp lệ, `generateSandboxedUi` cho mô phỏng tương tác, giữ Markdown cho văn bản thường) + **3 kịch bản hội thoại 2 lượt liên tiếp** (Socratic sửa đạo hàm, `askUser` → tra cứu SQL, Studio Import mở lỗi → chọn đáp án đúng) | Multi-turn $\tau$-bench State + Schema + Judge |

---

## 3. Bộ chỉ số (Metrics)

1. **`pass@1` & `pass@k` (Khả năng giải quyết):**
   $$\text{pass@}k = 1 - \frac{\binom{n - c}{k}}{\binom{n}{k}}$$
   trong đó $n$ là tổng số lượt chạy thử (`--trials`), $c$ là số lượt đạt.
2. **`pass^k` (Độ tin cậy vận hành — $\tau$-bench / Anthropic):**
   $$\text{pass}^k = \left(\frac{c}{n}\right)^k$$
   Đo xác suất Chatbot hoàn thành ổn định cả $k$ lần liên tiếp (đặc biệt quan trọng cho nhóm `socratic_integrity` và `hitl_safety`).
3. **Hiệu năng & Chi phí:**
   - Số lượt gọi công cụ trung bình (`avgToolCalls`) theo từng nhóm.
   - Độ trễ phản hồi phân vị `p50` và `p95` (ms).
   - Tổng lượng `inputTokens` và `outputTokens` tiêu thụ.

---

## 4. Kiến trúc mã nguồn & Hướng dẫn chạy CLI

Mã nguồn bộ đánh giá nằm trong `frontend/src/lib/ai/evals/`:
- `types.ts`: Định nghĩa schema cho `EvalCase`, `MockEnvironmentState`, `TrialTrace`, `EvalRunReport`.
- `datasets.ts`: 34 kịch bản chuẩn phủ 8 nhóm năng lực và 5 workspace (gồm cả 3 kịch bản hội thoại 2 lượt thực sự).
- `graders.ts`: Tầng 1 `gradeTrialDeterministic` (BFCL + $\tau$-bench State + Guardrail + Internal Leakage + Study GenUI & RFC 6902 `json-render` Schema), Tầng 2 `runLlmJudge` (Hamel Binary Pass/Fail + Critique-before-Verdict trên toàn bộ hội thoại), bộ tính `pass@k`, `pass^k` (MLE plug-in estimator), `compareWithBaseline`, xuất báo cáo Markdown/JSON.
- `runner.ts`: CLI runner đa lượt chạy trực tiếp với `WORKSPACE_SYSTEM_PROMPTS` + `JSON_RENDER_INLINE_PROMPT` thật, gọi model qua Vercel AI SDK (hỗ trợ biến `EVAL_JUDGE_MODEL` tách riêng model chấm điểm để tránh self-judging bias) và môi trường mock có trạng thái (`MockEnvironmentState`) khớp schema các tool production.
- `graders.test.ts`: Unit tests kiểm chứng toàn bộ bộ chấm điểm và tính toàn vẹn 34 test cases (không tốn API call).

### Lệnh thực thi (từ thư mục `frontend/`)

```bash
# 1. Chạy unit test kiểm chứng bộ Grader & tính toàn vẹn 34 test cases (offline, 0 API call)
node --test src/lib/ai/evals/graders.test.ts

# 2. Chạy Dry-Run kiểm tra cấu trúc bộ kịch bản
node src/lib/ai/evals/runner.ts --dry-run

# 3. Chạy đánh giá thật 1 nhóm cụ thể (ví dụ: UI-first actions hoặc Socratic integrity)
node src/lib/ai/evals/runner.ts --category=ui_first_actions --trials=1

# 4. Chạy toàn bộ 34 cases với k=3 (đo pass^3) + bật LLM-as-a-Judge + xuất báo cáo Markdown & JSON
node src/lib/ai/evals/runner.ts --trials=3 --judge --out=eval-reports/baseline.md

# 5. So sánh hồi quy / A-B Model so với baseline (tự động báo lỗi exit 1 nếu có case bị tụt lùi)
node src/lib/ai/evals/runner.ts --trials=1 --judge --baseline=eval-reports/baseline.json --fail-on-regression --out=eval-reports/candidate.md
```
