# Kiến trúc Tích hợp AI Chatbot với CopilotKit (v2)

Tài liệu này mô tả chi tiết giải pháp thiết kế và triển khai trợ lý AI Chatbot thông minh cho ứng dụng LMS (Frontend Next.js App Router) sử dụng **CopilotKit v2**.

---

## 1. Tổng quan Kiến trúc

AI Chatbot được triển khai theo mô hình Hybrid giữa Server-Side Runtime Handler và Client-Side Chatbot Widgets:

```
[ Frontend Next.js ] <---> [ CopilotKit Runtime Endpoint ] <---> [ LLM Provider Adapter Registry ]
  (AIChatbot / LearnPageAIChatbot)   (/copilotkit/[[...slug]])       (Claude / Gemini / OpenAI)
           |                                   |
   (useFrontendTool)                     (Multi-Agent)
           |                        (generalAgent & learnAgent)
(navigateTo / searchCourses / seekTo...)
```

---

## 2. Các Thành phần Chính

### 2.1 Runtime Handler Endpoint & Multi-Agent Engine
- **Vị trí**: `frontend/src/app/copilotkit/[[...slug]]/route.ts`
- **Công nghệ**: CopilotKit v2 Runtime Handler (`createCopilotRuntimeHandler` từ `@copilotkit/runtime/v2`).
- **Xác thực JWT phía máy chủ**: Mọi request tới `/copilotkit` bắt buộc có cookie `access_token` hợp lệ và được xác thực chữ ký thật qua Backend (`IdentityService.GetUserProfile` dùng `INTERNAL_API_URL`) kết hợp cache SHA-256 ngắn hạn (60 giây) trong bộ nhớ để tránh gọi lặp trên các sub-request streaming.
- **LLM Provider Abstraction & Adapters** (`frontend/src/lib/ai/`):
  - Interface chung `LLMProviderAdapter` (`types.ts`) cùng 3 adapter cụ thể trong `adapters/` (`ClaudeAdapter`, `GeminiAdapter`, `OpenAIAdapter`) và bộ định tuyến `registry.ts` (`createAgentModel(role)`).
  - Mỗi adapter trả về đối tượng `LanguageModel` chuẩn của Vercel AI SDK (`@ai-sdk/anthropic`, `@ai-sdk/google`, `@ai-sdk/openai`) để truyền trực tiếp vào `BuiltInAgent`, hỗ trợ đầy đủ **custom `baseURL`** (proxy/gateway như FlyRouter, OpenRouter, LiteLLM):
    - `ClaudeAdapter` (`claude` / `anthropic`, mặc định `claude-sonnet-5-5`): tự động chuẩn hóa `ANTHROPIC_BASE_URL` (tự bổ sung `/v1` nếu truyền URL gốc như `https://api.flyrouter.ai` vì `@ai-sdk/anthropic` ghép `/messages`).
    - `GeminiAdapter` (`gemini` / `google`, mặc định `gemini-3.5-flash-lite` cho `general`, `gemini-3.8-flash` cho `learn`): đọc `GOOGLE_API_KEY` và `GOOGLE_GENERATIVE_AI_BASE_URL`.
    - `OpenAIAdapter` (`openai` / `openai-compatible`, mặc định `gpt-6-luna` cho `general`, `gpt-6.2-sol` cho `learn`): đọc `OPENAI_API_KEY` và `OPENAI_BASE_URL` (tự chuyển sang `.chat()` / `/v1/chat/completions` khi dùng custom gateway).
  - **Biến môi trường**: `COPILOT_PROVIDER` (`claude` | `gemini` | `openai`, mặc định `claude`), `COPILOT_MODEL` (ghi đè chung), `COPILOT_GENERAL_MODEL` / `COPILOT_LEARN_MODEL` (ghi đè riêng từng agent, hỗ trợ cả tên model trần lẫn prefix `claude/...`, `gemini/...`, `openai/...`).
- **Cấu hình Đa Trợ Lý (Multi-Agent Setup)**:
  1. `default` (`generalAgent`): Trợ Lý AI Tổng Quan cho toàn hệ thống LMS với bản đồ tuyến đường đầy đủ theo vai trò (Khám phá, Học viên, Studio, Tổ chức B2B, Admin) và tri thức nghiệp vụ cốt lõi (4 chế độ học, Hỗ trợ tài chính, quy chế Quiz/Lab/Peer Review, Honor Code, Reset deadlines, Chứng chỉ xác minh & đăng ký Giảng viên). Hỗ trợ điều hướng có kiểm tra quyền hạn, truy vấn danh mục khóa học thật qua `CatalogService.ListCourses` và hiển thị thẻ khóa học gợi ý trực tiếp trong khung chat (`CourseSearchResultCards`).
  2. `learnAgent`: Trợ Lý AI Học Tập Socratic chuyên biệt cho giao diện Trình phát bài học (`/learn/[courseId]`), đóng vai trò trợ giảng kiên nhẫn, đưa ra gợi ý từng bước (Scaffolding Hints) mà không cho trực tiếp đáp án bài tập.

### 2.2 React Provider & Style
- **Vị trí**: `frontend/src/components/providers/CopilotProvider.tsx`
- Bọc `<CopilotKit runtimeUrl="/copilotkit" useSingleEndpoint={false}>` từ `@copilotkit/react-core/v2`. `runtimeUrl` luôn được định nghĩa (CopilotKit báo lỗi `Missing required prop: 'runtimeUrl'...` và `throw` ở production nếu thiếu).
- **Provider có phạm vi (Scoped Provider) — chỉ mount ở bề mặt AI đã đăng nhập**: Route `/copilotkit/*` yêu cầu cookie `access_token` hợp lệ (trả HTTP 401 nếu thiếu/hết hạn). Vì vậy `CopilotProvider` **không** được bọc ở root layout, mà chỉ mount tại:
  1. `frontend/src/components/ai/AIChatbot.tsx` — bọc quanh panel chatbot tổng quan (chỉ render khi `isAuthenticated` qua `ConsumerAIChatbot.tsx`, tải động `ssr: false`).
  2. `frontend/src/app/(player)/layout.tsx` — bọc trình phát `/learn/[courseId]` (route được `proxy.ts` bảo vệ).
- Nhờ đó khách chưa đăng nhập không bao giờ gọi `/copilotkit/info` (không có lỗi 401 / `Agent default not found`), và bundle CopilotKit không bị tải trên các trang công khai. Lưu ý: hội thoại của trợ lý tổng quan được reset khi chuyển giữa nhóm route `(marketing)` và `(learner)` vì mỗi layout mount một provider riêng.
- Tự động nạp stylesheet chuẩn `@copilotkit/react-core/v2/styles.css`.

### 2.3 UI Chatbot Components (Giao diện Kép)
1. **Trợ lý Tổng quan Nền tảng (`AIChatbot.tsx`)**:
   - **Vị trí**: `frontend/src/components/ai/AIChatbot.tsx` (mount qua `ConsumerAIChatbot.tsx`, chỉ hiển thị khi đã đăng nhập)
   - Hiển thị nút bấm nổi (Floating Widget) và ô hội thoại ở góc dưới màn hình chỉ trong các không gian khám phá & học tập (`(marketing)` và `(learner)`), tự động ẩn khỏi các không gian vận hành (`(auth)`, `(player)`, `(account)`, `(studio)`, `(org)`, `(admin)`).
   - Đẩy ngữ cảnh động gọn nhẹ qua `useAgentContext` gồm `currentPath`, `role` chuẩn hóa (không gửi PII như `userName`), cờ quyền không gian làm việc (`workspaces.studio`, `workspaces.org`, `workspaces.admin` — đồng bộ logic với `WorkspaceSwitcher`) và `primaryOrgPath`.
   - Toàn bộ lệnh điều hướng đi qua `sanitizeRedirectPath`, chặn các route nội bộ/nhạy cảm (`/api`, `/auth`, `/rpc`, `/copilotkit`, `/assessments`, `/payment`, `/invitations`) và kiểm tra quyền không gian làm việc (`/admin`, `/studio`, `/org`) ngay phía client trước khi chuyển trang.
   - Sử dụng **`CopilotChatToolCallsView`** của CopilotKit v2 để render chuẩn toàn bộ tool calls & Generative UI inline (hỗ trợ trạng thái streaming loading skeleton, `useComponent`, và `useHumanInTheLoop`) thay cho việc tự parse JSON thủ công.
   - Hỗ trợ hiển thị thẻ khóa học gợi ý (`CourseSearchResultCards`) kèm loading skeleton (`CourseSearchLoadingCard`), thẻ lối tắt điều hướng tổng quát (`NavigationActionCards` qua `useComponent`), thẻ hỏi lựa chọn/xác nhận tổng quát (`AskUserCard` qua `useHumanInTheLoop`), gợi ý câu hỏi khởi đầu, nút **Dừng phản hồi (`abortRun`)**, bắt lỗi + nút **Thử lại**, và **Smart Auto-scroll** (chỉ tự cuộn khi người dùng ở gần cuối khung chat).
2. **Trợ lý Học tập Socratic (`LearnPageAIChatbot.tsx`)**:
   - **Vị trí**: `frontend/src/components/player/ai/LearnPageAIChatbot.tsx`
   - Tích hợp trực tiếp vào thanh công cụ Trình phát Bài học (`/learn/[courseId]`).
   - Tự động gom mốc thời gian phát video theo bước 15 giây để tránh re-render mỗi giây, và sử dụng **Sliding Window** cắt phụ đề xoay quanh mốc đang xem khi transcript vượt quá giới hạn ký tự (`buildTranscriptContextWindow`).
   - Hỗ trợ nút **Dừng phản hồi**, bắt lỗi + nút **Thử lại**, **Smart Auto-scroll**, và tự động chèn dải ngăn cách (*"Đã chuyển sang bài: ..."*) khi học viên chuyển sang bài học khác giữa phiên trò chuyện.

### 2.4 Frontend Tools & Generative UI (Kiến trúc 2 Tầng)
Các Frontend Tools của Trợ lý Tổng quan được tách rõ thành **2 tầng độc lập** trong `frontend/src/components/ai/tools/`:

1. **Tầng 1 — General Interaction Tools (`useGeneralInteractionTools.tsx`, không phụ thuộc nghiệp vụ hệ thống)**:
   - `askUser` (`useHumanInTheLoop` + `AskUserCard`): Tạm dừng lượt phản hồi để hiển thị 1–3 nhóm lựa chọn đơn/đa chọn hoặc xác nhận hành động, rồi gửi kết quả về agent chạy tiếp.
   - `showNavigationCards` (`useComponent` + `NavigationActionCards`): Render thẻ lối tắt điều hướng trực quan kèm icon, mô tả ngắn, badge và nút mở trang đã qua xác thực đường dẫn.
   - `navigateTo` (`useFrontendTool`): Điều hướng trực tiếp đến đường dẫn hợp lệ sau khi qua hàm `validateNavigationPath` do ứng dụng cung cấp.
2. **Tầng 2 — LMS Domain Tools (`useLmsDomainTools.tsx`, gắn với ConnectRPC & Catalog LMS)**:
   - `findCourses` (`useFrontendTool` + `render`): Truy vấn khóa học thật qua `CatalogService.ListCourses` hỗ trợ kết hợp `query`, `category`, `level`, `sortBy` (tự ánh xạ tên chủ đề/cấp độ qua `CatalogService.ListCategories`), hiển thị `CourseSearchLoadingCard` khi đang tải và `CourseSearchResultCards` khi hoàn tất.
3. **Tools chuyên biệt cho Trình phát bài học (`LearnPageAIChatbot.tsx`)**:
   - `recommendVideoTimestamp`: Đề xuất mốc thời gian quan trọng trong video dạng thẻ bấm (`TimestampSeekCard`) để tua nhanh.
   - `recommendSaveToNotes`: Đề xuất lưu đoạn kiến thức vào Ghi chú cá nhân dạng thẻ bấm (`SaveNoteCard`).
   - `navigateToNextLesson`: Chuyển sang bài học tiếp theo trong trình học.

---

## 3. Cấu hình & Khởi chạy

1. **Thêm cấu hình Provider & API Key vào `frontend/.env.local`**:
   ```env
   # Chọn adapter mặc định: claude | gemini | openai
   COPILOT_PROVIDER=claude
   COPILOT_MODEL=claude-sonnet-5-5

   # Claude / Anthropic (có thể đặt custom gateway như https://api.flyrouter.ai)
   ANTHROPIC_API_KEY=sk-...
   ANTHROPIC_BASE_URL=https://api.flyrouter.ai

   # Hoặc chuyển sang Gemini: COPILOT_PROVIDER=gemini
   # GOOGLE_API_KEY=AIzaSy...
   # GOOGLE_GENERATIVE_AI_BASE_URL=

   # Hoặc chuyển sang OpenAI-compatible gateway: COPILOT_PROVIDER=openai
   # OPENAI_API_KEY=sk-...
   # OPENAI_BASE_URL=https://api.flyrouter.ai/v1
   ```
2. **Khởi chạy Development Server**:
   ```bash
   pnpm run dev
   ```
3. **Kiểm tra thông tin Runtime Endpoint**:
   Sau khi đăng nhập (cần cookie `access_token`), tải `http://localhost:3000/copilotkit/info` để xác nhận danh sách Agents khả dụng (`default` và `learnAgent`).
