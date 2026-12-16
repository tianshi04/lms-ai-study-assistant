# Kiến trúc Tích hợp AI Chatbot với CopilotKit (v2)

Tài liệu này mô tả chi tiết giải pháp thiết kế và triển khai trợ lý AI Chatbot thông minh cho ứng dụng LMS (Frontend Next.js App Router) sử dụng **CopilotKit v2**.

---

## 1. Tổng quan Kiến trúc

AI Chatbot được triển khai theo mô hình Hybrid giữa Server-Side Runtime Handler và Client-Side Chatbot Widgets:

```
[ Frontend Next.js ] <---> [ CopilotKit Runtime Endpoint ] <---> [ LLM Provider Adapter Registry ]
 (AIChatbot / Studio /      (/copilotkit/[[...slug]])               (Claude / Gemini / OpenAI)
  Org / Admin / Learn)               |
           |                   (Multi-Agent: 5 agents)
   (useFrontendTool)    (default / learnAgent / studioAgent /
           |                 orgAgent / adminAgent)
(readCurrentScreen / runSafePageAction / requestPageAction / findCourses / navigateTo...)
```

---

## 2. Các Thành phần Chính

### 2.1 Runtime Handler Endpoint & Multi-Agent Engine
- **Vị trí**: `frontend/src/app/copilotkit/[[...slug]]/route.ts`
- **Công nghệ**: CopilotKit v2 Runtime Handler (`createCopilotRuntimeHandler` từ `@copilotkit/runtime/v2`).
- **Xác thực JWT & Role Guard phía máy chủ** (`frontend/src/lib/ai/server_auth.ts`): Mọi request tới `/copilotkit`, `/api/ai/suggestions` và `/api/ai/chat-title` bắt buộc có cookie `access_token` hợp lệ và được xác thực chữ ký thật qua Backend (`IdentityService.GetUserProfile` dùng `INTERNAL_API_URL`) kết hợp cache SHA-256 ngắn hạn (60 giây, chỉ lưu cache khi truy vấn quyền phụ thành công). `pathname` được `decodeURIComponent` (trả `400` nếu malformed) và tách chính xác segment `/agent/<agentId>` để chặn vượt quyền qua percent-encoding (`403` cho `studioAgent`, `orgAgent`, `adminAgent`).
- **LLM Provider Abstraction & Adapters** (`frontend/src/lib/ai/`):
  - Interface chung `LLMProviderAdapter` (`types.ts`) cùng 3 adapter cụ thể trong `adapters/` (`ClaudeAdapter`, `GeminiAdapter`, `OpenAIAdapter`) và bộ định tuyến `registry.ts` (`createAgentModel(role)`).
  - Mỗi adapter trả về đối tượng `LanguageModel` chuẩn của Vercel AI SDK (`@ai-sdk/anthropic`, `@ai-sdk/google`, `@ai-sdk/openai`) để truyền trực tiếp vào `BuiltInAgent`, hỗ trợ đầy đủ **custom `baseURL`** (proxy/gateway như FlyRouter, OpenRouter, LiteLLM):
    - `ClaudeAdapter` (`claude` / `anthropic`, mặc định `claude-sonnet-5-5`): tự động chuẩn hóa `ANTHROPIC_BASE_URL` (tự bổ sung `/v1` nếu truyền URL gốc như `https://api.flyrouter.ai` vì `@ai-sdk/anthropic` ghép `/messages`).
    - `GeminiAdapter` (`gemini` / `google`, mặc định `gemini-3.5-flash-lite` cho `general`, `gemini-3.8-flash` cho `learn`): đọc `GOOGLE_API_KEY` và `GOOGLE_GENERATIVE_AI_BASE_URL`.
    - `OpenAIAdapter` (`openai` / `openai-compatible`, mặc định `gpt-6-luna` cho `general`, `gpt-6.2-sol` cho `learn`): đọc `OPENAI_API_KEY` và `OPENAI_BASE_URL` (tự chuyển sang `.chat()` / `/v1/chat/completions` khi dùng custom gateway).
  - **Biến môi trường**: `COPILOT_PROVIDER` (`claude` | `gemini` | `openai`, mặc định `claude`), `COPILOT_MODEL` (ghi đè chung), `COPILOT_GENERAL_MODEL` / `COPILOT_STUDIO_MODEL` / `COPILOT_LEARN_MODEL` (ghi đè riêng từng agent), và `COPILOT_SUGGESTION_MODEL` (model siêu nhẹ cho `/api/ai/suggestions` & `/api/ai/chat-title`). Hỗ trợ cả tên model trần lẫn prefix `claude/...`, `gemini/...`, `openai/...`.
  - **Quản lý Context nhiều lượt (`frontend/src/lib/ai/context_middleware.ts`)**: Bọc mọi `LanguageModel` qua `wrapLanguageModel` (`transformParams`, 100% pure function, 0 gọi thêm LLM, giữ nguyên 100% tin nhắn trên UI):
    - *Tầng 1 — Stepped Observation Masking (`> 32.000` ký tự)*: Nhảy bậc mỗi 4 lượt (`Math.floor((turns - 4) / 4) * 4`) để bảo toàn KV-Cache, giữ nguyên 4 lượt gần nhất và thay payload nặng của `readCurrentScreen` / `generateSandboxedUi` (cả `tool-call` input lẫn `tool-result`) / tệp đính kèm cũ / tool result lớn bằng placeholder ngắn (luôn giữ nguyên cặp `tool-call` ↔ `tool-result`).
    - *Tầng 2 — Stepped Turn-Boundary Trim + Extractive Recap (`> 64.000` ký tự)*: Cắt theo bậc 6 lượt đúng ranh giới `user` turn, chèn block tóm tắt rút trích (`role: "user"`, bọc trong `<conversation_history_recap>` để tránh nâng quyền prompt injection) kèm các công cụ đã chạy, giữ nguyên 6 lượt gần nhất.
  - `InMemoryAgentRunner` được giới hạn tài nguyên tường minh (`maxThreads: 200`, `maxRunsPerThread: 50`, `maxBytes: 128 MiB`) để chống tràn RAM trên server chạy lâu dài.
- **Cấu hình Đa Trợ Lý (Multi-Agent Setup — 5 Agents)**:
  1. `default` (`generalAgent`): Trợ Lý AI Tổng Quan cho toàn hệ thống LMS với bản đồ tuyến đường đầy đủ theo vai trò (Khám phá, Học viên, Studio, Tổ chức B2B, Admin) và tri thức nghiệp vụ cốt lõi (4 chế độ học, Hỗ trợ tài chính, quy chế Quiz/Lab/Peer Review, Honor Code, Reset deadlines, Chứng chỉ xác minh & đăng ký Giảng viên). Hỗ trợ điều hướng có kiểm tra quyền hạn, truy vấn danh mục khóa học thật qua `CatalogService.ListCourses` (`findCourses`) và hiển thị thẻ khóa học gợi ý trực tiếp trong khung chat (`CourseSearchResultCards`).
  2. `learnAgent`: Trợ Lý AI Học Tập Socratic chuyên biệt cho giao diện Trình phát bài học (`/learn/[courseId]`), đóng vai trò trợ giảng kiên nhẫn, đưa ra gợi ý từng bước (Scaffolding Hints) mà không cho trực tiếp đáp án bài tập; được bật **`openGenerativeUI`** trên `CopilotRuntime` để tạo mô phỏng tương tác trực quan (HTML/SVG/Canvas/Chart.js) chạy trong iframe sandbox.
  3. `studioAgent`: Trợ Lý AI Giảng Dạy & Thiết Kế Giáo Trình cho `/studio/*`, bật **`openGenerativeUI`** (`openGenerativeUI: ["learnAgent", "studioAgent"]`), bảo vệ bằng role guard `canAccessStudio`.
  4. `orgAgent`: Trợ Lý AI Quản Trị Tổ Chức B2B cho `/org/*`, bảo vệ bằng role guard `canAccessOrg`.
  5. `adminAgent`: Trợ Lý AI Điều Hành Hệ Thống cho `/admin/*`, bảo vệ bằng role guard `canAccessAdmin` (`UserRole.ADMIN`).

### 2.2 React Provider & Style
- **Vị trí**: `frontend/src/components/providers/CopilotProvider.tsx`
- Bọc `<CopilotKit runtimeUrl="/copilotkit" useSingleEndpoint={false}>` từ `@copilotkit/react-core/v2`. `runtimeUrl` luôn được định nghĩa (CopilotKit báo lỗi `Missing required prop: 'runtimeUrl'...` và `throw` ở production nếu thiếu).
- **Provider có phạm vi (Scoped Provider) — chỉ mount ở bề mặt AI đã đăng nhập**: Route `/copilotkit/*` yêu cầu cookie `access_token` hợp lệ (trả HTTP 401 nếu thiếu/hết hạn). Vì vậy `CopilotProvider` **không** được bọc quanh `{children}` ở root layout, mà chỉ mount tại:
  1. `frontend/src/components/ai/AIChatbot.tsx` — bọc quanh panel chatbot tổng quan, được mount một lần duy nhất ở `frontend/src/app/layout.tsx` thông qua `ConsumerAIChatbot.tsx` (chỉ render khi `isAuthenticated` và không nằm trên các route vận hành `/learn`, `/auth`, `/studio`, `/org`, `/admin`, tải động `ssr: false`). Nhờ đó hội thoại của trợ lý tổng quan được **giữ liền mạch** khi người dùng chuyển giữa `/`, `/courses`, `/my-learning`, `/billing`, `/forum`, `/settings`, `/notifications`, `/verify`, `/partners`.
  2. `frontend/src/app/(player)/layout.tsx` — bọc trình phát `/learn/[courseId]` (route được `proxy.ts` bảo vệ).
  3. `frontend/src/components/studio/StudioAIChatbot.tsx` — mount qua `StudioAIChatbotMount.tsx` trong `frontend/src/app/(studio)/studio/layout.tsx`.
  4. `frontend/src/components/ai/WorkspaceAIChatbot.tsx` — mount qua `WorkspaceAIChatbotMount.tsx` trong `frontend/src/app/(org)/org/layout.tsx` và `frontend/src/app/(admin)/admin/layout.tsx`.
- Nhờ đó khách chưa đăng nhập không bao giờ gọi `/copilotkit/info` (không có lỗi 401 / `Agent default not found`), và bundle CopilotKit không bị tải trên các trang công khai.
- Tự động nạp stylesheet chuẩn `@copilotkit/react-core/v2/styles.css`.

### 2.3 UI Chatbot Components (Giao diện Kép)
1. **Trợ lý Tổng quan Nền tảng (`AIChatbot.tsx`)**:
   - **Vị trí**: `frontend/src/components/ai/AIChatbot.tsx` (mount duy nhất một lần ở root layout qua `ConsumerAIChatbot.tsx`, chỉ hiển thị khi đã đăng nhập)
   - Hiển thị nút bấm nổi (Floating Widget) và giữ nguyên trạng thái hội thoại xuyên suốt các không gian khám phá, học tập & tài khoản (`(marketing)`, `(learner)`, `(account)`), tự động ẩn khỏi các không gian vận hành & trình phát (`(auth)`, `(player)`, `(studio)`, `(org)`, `(admin)`).
   - Hỗ trợ **2 chế độ hiển thị chuyển đổi tức thì** (giữ nguyên phiên hội thoại, lưu tùy chọn vào `localStorage`): **Cửa sổ nổi (Floating)** và **Thanh bên phải (Docked Right Sidebar)** có thanh kéo giãn mép trái (`360px` → `min(560px, 45vw)`, mặc định `400px`) tự động đẩy nội dung trang sang trái trên desktop (`lg:pr-[var(--ai-sidebar-width,0px)]`), kết hợp **Named CSS Container Queries (`@container/main`)** giúp `ConsumerNavbar` và lưới khóa học (`/courses`, `/my-learning`) tự động reflow theo đúng phần diện tích còn lại khi kéo giãn.
   - **Tách Static vs Dynamic Context & Breadcrumb Ring Buffer (`frontend/src/lib/ai_activity_buffer.ts`)**: `useAgentContext` trong System Prompt chỉ chứa thông tin tĩnh suốt phiên (`role`, `workspaces`, `primaryOrgPath`, `workspace`) để bảo toàn 100% KV-Cache khi người dùng chuyển trang hoặc đổi tab. Mọi trạng thái động (`pathname + search`, tối đa 15 sự kiện tương tác tín hiệu cao gần nhất trong `<main>` / dialog / Base UI portal như chuyển trang, bấm nút/tab/menu, đổi `<select>`/checkbox — loại trừ `[data-ai-ignore]`, `[data-ai-private]` và tuyệt đối không ghi nội dung gõ phím) cùng `activePage` / `studioContext` được đóng gói append-only vào block `<page_context>...</page_context>` ở đầu tin nhắn `user` tiếp theo khi có thay đổi (ẩn hoàn toàn khỏi UI qua `UserMessageContent.tsx` và không lưu vào PostgreSQL). `captureCurrentScreenSnapshot()` cũng ghi nhận đầy đủ `pathname + search` để AI đối chiếu chính xác với `<page_context>`.
   - Toàn bộ lệnh điều hướng đi qua `sanitizeRedirectPath`, chặn các route nội bộ/nhạy cảm (`/api`, `/auth`, `/rpc`, `/copilotkit`, `/assessments`, `/payment`, `/invitations`) và kiểm tra quyền không gian làm việc (`/admin`, `/studio`, `/org`) ngay phía client trước khi chuyển trang.
   - Sử dụng **`CopilotChatToolCallsView`** của CopilotKit v2 để render chuẩn toàn bộ tool calls & Generative UI inline (hỗ trợ trạng thái streaming loading skeleton, `useComponent`, và `useHumanInTheLoop`) thay cho việc tự parse JSON thủ công.
   - Hỗ trợ hiển thị thẻ khóa học gợi ý (`CourseSearchResultCards`) kèm loading skeleton (`CourseSearchLoadingCard`), thẻ lối tắt điều hướng tổng quát (`NavigationActionCards` qua `useComponent`), thẻ hỏi lựa chọn/xác nhận tổng quát (`AskUserCard` qua `useHumanInTheLoop`), gợi ý câu hỏi khởi đầu, nút **Dừng phản hồi (`abortRun`)**, bắt lỗi + nút **Thử lại** (giữ nguyên tệp đính kèm nếu tin nhắn cuối đã lưu), và tự động cuộn mượt tới tin nhắn người dùng mới nhất.
2. **Trợ lý Giảng dạy & Thiết kế Giáo trình (`StudioAIChatbot.tsx`)**:
   - **Vị trí**: `frontend/src/components/studio/StudioAIChatbot.tsx` (mount qua `StudioAIChatbotMount.tsx` trong `frontend/src/app/(studio)/studio/layout.tsx`, chỉ hiển thị khi đã đăng nhập và được bảo vệ bởi role guard tại `/copilotkit` — trả `403` cho học viên không có quyền Studio).
   - **Dùng chung khung giao diện (`AIChatbotShell.tsx`)** với `AIChatbot` (bong bóng nổi góc dưới phải + chuyển đổi Floating / Docked Right Sidebar qua `--ai-sidebar-width`), bổ sung **Context Chip** ở header, gợi ý khởi đầu theo từng tab Studio, và **Open Generative UI** (`openGenerativeUI: ["learnAgent", "studioAgent"]` kèm nút Phóng to modal) để vẽ biểu đồ phân bố điểm & so sánh học liệu.
   - Đọc ngữ cảnh có cấu trúc từ `frontend/src/lib/studio_ai_context_store.ts` (giáo trình `curriculum`, bảng điểm `gradebook`, ngân hàng câu hỏi `question-bank`, hàng đợi chấm bài `grading` kèm `activeSubmission` & Rubric khi mở `EvaluationModal`) kết hợp bộ 3 tool tổng quát (`readCurrentScreen`, `runSafePageAction`, `requestPageAction` bao gồm Rubric Co-Grader `draft-rubric-evaluation` chỉ điền nháp chưa chốt điểm và `create-bank-question` thêm câu hỏi trắc nghiệm qua HITL), `askUser`, gợi ý $O(1)$ qua `/api/ai/suggestions` và điều hướng nội bộ `/studio/*`.
3. **Trợ lý Tổ chức B2B (`orgAgent`) & Điều hành Hệ thống (`adminAgent`) (`WorkspaceAIChatbot.tsx`)**:
   - Mount qua `WorkspaceAIChatbotMount.tsx` tại `frontend/src/app/(org)/org/layout.tsx` và `frontend/src/app/(admin)/admin/layout.tsx`, tái sử dụng 100% `AIChatbotShell` + `useScreenTools` + `useAskUserTool` + `useNavigationTools`, bảo vệ bằng role guard riêng (`canAccessOrg` / `canAccessAdmin`, trả `403` nếu không đủ quyền).
4. **Thanh nhập liệu đa phương thức dùng chung (`AIChatComposer.tsx` + `UserMessageContent.tsx`)**:
   - Dùng chung cho cả `AIChatbotShell` và `LearnPageAIChatbot`: bố cục 2 tầng (textarea giãn chiều cao ở trên, thanh công cụ `+` / `⚡` / `Mic` / `Gửi` ở dưới), dải chip **gợi ý bước tiếp theo** (từ `/api/ai/suggestions` hoặc nạp lại từ lịch sử DB) 1 hàng cuộn ngang ghim ngay phía trên khung nhập (tự ẩn khi người dùng gõ chữ, đính kèm tệp hoặc AI đang chạy), nút tròn `↓` nhảy xuống cuối khi `canScrollDown`, hỗ trợ **Shift+Enter xuống dòng / Enter gửi** (tương thích IME tiếng Việt), **Multimodal Attachments** (dán ảnh `Ctrl+V`, kéo thả, chọn ảnh PNG/JPEG/WebP/GIF & PDF tối đa 4 tệp × 10MB kèm thumbnail preview trong thẻ), và **Voice Input** qua Web Speech API (`vi-VN`, streaming chữ live + hiển thị lỗi rõ ràng, tự ẩn trên trình duyệt không hỗ trợ).
5. **Trợ lý Học tập Socratic (`LearnPageAIChatbot.tsx`)**:
   - **Vị trí**: `frontend/src/components/player/ai/LearnPageAIChatbot.tsx`
   - Tích hợp trực tiếp vào thanh công cụ Trình phát Bài học (`/learn/[courseId]`), bọc bằng `CopilotChatConfigurationProvider agentId="learnAgent"` và sử dụng **`CopilotChatToolCallsView`** + **`useRenderActivityMessage()`** để render chuẩn cả Controlled GenUI (`showQuizCard`, `showFlashcards`, `askUser`, player tools) lẫn **Open Generative UI** (`open-generative-ui` activity sandbox iframe với `LEARN_VISUALIZATION_DESIGN_SKILL` cấu hình tại `(player)/layout.tsx`).
   - Tự động gom mốc thời gian phát video theo bước 15 giây để tránh re-render mỗi giây, tự tải & parse track phụ đề `.vtt` mặc định từ `activeItem.subtitleTracks` (fallback sang `interactiveTranscripts` / `transcriptText`), sử dụng **Sliding Window** cắt phụ đề xoay quanh mốc đang xem (`buildTranscriptContextWindow`), và truyền cờ `assessmentMode` (`"graded" | "practice" | "none"`) để bảo vệ liêm chính học thuật ở bài đánh giá tính điểm.
   - Hỗ trợ nút **Dừng phản hồi**, bắt lỗi + nút **Thử lại**, **Smart Auto-scroll**, và tự động chèn dải ngăn cách (*"Đã chuyển sang bài: ..."*) khi học viên chuyển sang bài học khác giữa phiên trò chuyện.
   - **Mở rộng không gian học tập trên Desktop (`LearnSidebarWorkspace.tsx`, `LearnSidebarHeader.tsx`, `CourseSyllabusMiniRail.tsx`, `CoursePlayerClient.tsx`)**:
     - **1-Click Mở rộng (Focus Mode — riêng cho Trợ lý AI)**: Nút `Mở rộng khung Trợ lý AI` trên `LearnSidebarHeader` (chỉ hiển thị ở tab `ai_assistant`) chia đôi không gian học tập theo tỉ lệ **50 / 50** (`lg:w-1/2`, trần tối đa `820px` trên màn siêu rộng), đồng thời ẩn hoàn toàn dải Syllabus bên trái về `0px` và tự khôi phục trạng thái ban đầu khi tắt chế độ mở rộng hoặc chuyển sang tab khác.
     - **Learning Mini-Rail (khi đóng Syllabus ở chế độ thường)**: Tận dụng dải `56px` bên trái để hiển thị `% tiến độ khóa học`, các nút chuyển nhanh theo tuần (`T1`, `T2`...) kèm trạng thái hoàn thành/khóa, và 2 nút chuyển nhanh **Bài trước / Bài tiếp theo**.
     - **Modal phóng to Open Generative UI**: Mỗi card `activity` có nút **Phóng to** mở `Dialog` (`size="2xl"`, tối đa `85dvh`) giúp xem biểu đồ và mô phỏng tương tác rộng rãi; `LEARN_VISUALIZATION_DESIGN_SKILL` yêu cầu bố cục fluid 100% width.

### 2.4 Frontend Tools & Generative UI (Kiến trúc Composable Micro-Hooks 2 Tầng)
Toàn bộ Frontend Tools & Generative UI được tổ chức tách biệt thành **2 tầng độc lập**:

1. **Tầng 1 — General / Domain-Agnostic Micro-Hooks (`frontend/src/components/ai/tools/`, không phụ thuộc nghiệp vụ hệ thống)**:
   - `useAskUserTool.tsx` → `askUser` (`useHumanInTheLoop` + `AskUserCard`): Tạm dừng lượt phản hồi để hiển thị 1–3 nhóm lựa chọn đơn/đa chọn (tự chuyển sang hàng đa dòng cho option dài) hoặc xác nhận hành động; dùng chung cho mọi agent.
   - `useFollowUpSuggestionsTool.tsx` → `useDynamicFollowUpSuggestions()` gọi trực tiếp route độc lập `POST /api/ai/suggestions` (`frontend/src/app/api/ai/suggestions/route.ts`) theo chuẩn đầu vào $O(1)$ (chỉ gửi cặp `lastUserMessage` ≤ 450 ký tự + `lastAssistantMessage` ≤ 900 ký tự, không gửi lịch sử cũ, không gửi tool schema hay transcript/RAG, dùng `createSuggestionModel()` ưu tiên biến môi trường `COPILOT_SUGGESTION_MODEL` với `maxOutputTokens: 180` trả mảng JSON). Đồng thời tự lưu `last_suggestions` vào PostgreSQL qua Next.js `after()` mà không cần thêm RPC từ trình duyệt.
   - `useScreenTools.tsx` → Bộ 3 tool tổng quát cố định (chuẩn Pull / Progressive Disclosure & append-only KV-Cache):
     - `readCurrentScreen` (`useFrontendTool`): Quét Semantic/ARIA `<main>` (`frontend/src/lib/ai_screen_snapshot.ts`, giới hạn 2.500 ký tự, tự lọc `[data-ai-private]`/`[data-ai-ignore]`/input nhạy cảm, tắt trên `/learn`, sanitize và bọc `<untrusted_screen_content>`) kèm danh sách `availableActions` từ cả `[data-ai-action]` trên DOM lẫn hook `usePageAction` (`frontend/src/lib/ai_page_actions.ts`).
     - `runSafePageAction` (`useFrontendTool`): Thực thi ngay các hành động an toàn có `policy: "auto"`; từ chối thẳng nếu action mang `policy: "confirm"`.
     - `requestPageAction` (`useHumanInTheLoop` + `PageActionConfirmCard`): Thẻ xác nhận HITL tổng quát chuẩn (badge `riskLevel` `write`/`external`/`payment`, `scopeSummary`, preview Key–Value `fields` hỗ trợ sửa nhanh inline, danh sách `items` có checkbox chọn lọc, hủy kèm góp ý cho AI tự điều chỉnh, kiểm tra stale action & cross-route pathname, và chế độ **Session Auto-Approve theo tầng** qua `ai_auto_approve_store.ts` — nút icon ⚡ bật/tắt 1 chạm ngay cạnh nút `+` trong khung nhập liệu hoặc nút *"Tự duyệt phiên này"* trên thẻ HITL cho phép tự chạy các thao tác `write` trong phiên hiện tại nhưng vẫn bắt buộc HITL với `external` và `payment`).
   - `useNavigationTools.tsx` → `showNavigationCards` (`useComponent` + `NavigationActionCards`, `followUp: false`) & `navigateTo` (`useFrontendTool`): Thẻ lối tắt điều hướng và chuyển trang qua `validateNavigationPath`; dùng chung cho `default`, `studioAgent`, `orgAgent`, `adminAgent` theo phạm vi route từng workspace.
   - `useStudyTools.tsx` → `showQuizCard` (`useFrontendTool`, `followUp: false` + `PracticeQuizCard` stepper 1–3 câu có Hint Socratic, chấm client-side, nút hỏi AI giải thích thêm, tự ẩn khi `assessmentMode === "graded"`) & `showFlashcards` (`useFrontendTool`, `followUp: false` + `FlashcardDeckCard` 1–5 thẻ 2D tonal cross-fade, điều hướng phím mũi tên, tự đánh giá Đã nhớ/Cần ôn); đăng ký cho `learnAgent`.
2. **Tầng 2 — Domain Tools (gắn với ConnectRPC & trạng thái ứng dụng)**:
   - **Consumer Domain (`frontend/src/components/ai/tools/useLmsDomainTools.tsx`)**:
     - `findCourses` (`useFrontendTool` + `render`): truy vấn `CatalogService.ListCourses` kết hợp `query`, `category`, `level`, `sortBy` (tự ánh xạ nhãn qua `CatalogService.ListCategories`), hiển thị `CourseSearchLoadingCard` và `CourseSearchResultCards`.
     - `getMyLearningOverview` (`useFrontendTool` + `render`): truy vấn `LearningService.ListMyEnrolledCourses` & `CertificateService.ListMyCertificates`, hiển thị `MyLearningOverviewCard` kèm KPI tiến độ, nút **Tiếp tục học** nhảy thẳng `/learn/[courseId]?itemId=...` và liên kết xác thực chứng chỉ `/verify/[certId]`.
   - **Player Domain (`frontend/src/components/player/ai/tools/usePlayerDomainTools.tsx`)**: `recommendVideoTimestamp` (`available: isVideoItem`, `followUp: false`, snapshot `sourceItemId`), `recommendSaveToNotes` (`followUp: false`, snapshot `sourceItemId` gọi `LearningService.SavePersonalNote`), và `navigateToNextLesson` (`available: hasNextLesson`). Toàn bộ callbacks được lưu qua `useRef` để chống stale closure trong CopilotKit v2.

---

### 2.6 Lưu trữ Lịch sử Hội thoại (PostgreSQL + ConnectRPC + Infinite Scroll Popover)
- **Hợp đồng API (`proto/ai_chat/v1/ai_chat.proto`)**: Dịch vụ `AiChatService` (toàn bộ RPC áp dụng `AUTH_POLICY_AUTHENTICATED`, định danh chặt qua `require_current_user()`):
  - `ListChatThreads(agent_id, context_key?, page_size=20, page_token?)`: Phân trang con trỏ (keyset cursor trên `(updated_at DESC, id DESC)`) phục vụ cuộn vô hạn.
  - `GetChatThreadMessages(thread_id)`: Đọc toàn bộ lịch sử tin nhắn theo thứ tự thời gian (kiểm tra quyền sở hữu `thread.user_id == user.id`).
  - `SaveChatTurn(thread_id?, agent_id, context_key?, user_message, assistant_message, user_attachments)`: Tự tạo thread mới (tiêu đề lấy từ câu hỏi đầu tiên, tối đa 80 ký tự) hoặc nối thêm lượt mới vào thread đang mở; chỉ lưu metadata tệp đính kèm (`filename`, `media_type`, `kind`), không lưu chuỗi base64 ảnh/PDF vào cơ sở dữ liệu.
  - `DeleteChatThread(thread_id)`: Xóa cuộc trò chuyện (kèm cascade xóa tin nhắn) cho chính chủ sở hữu.
  - `RenameChatThread(thread_id, title)`: Cập nhật tiêu đề cuộc trò chuyện (không làm thay đổi thứ tự `updated_at`), được gọi tự động từ route server-side `POST /api/ai/chat-title` qua `after()` của Next.js ngay sau lượt đầu tiên để AI tóm tắt tiêu đề gọn 3–7 từ chạy ngầm mà không ảnh hưởng độ trễ hay mất khi đóng tab.
  - `UpdateChatThreadSuggestions(thread_id, suggestions)`: Lưu lại tối đa 5 gợi ý câu hỏi tiếp theo của lượt gần nhất vào cột `last_suggestions` (`JSON`) trên `ai_chat_threads` (không đổi `updated_at`), để khi mở lại hội thoại cũ chip gợi ý hiện ra tức thì (0ms, 0 token phát sinh).
- **Backend DDD (`backend/src/modules/ai_chat/`)**: 2 bảng PostgreSQL `ai_chat_threads` và `ai_chat_messages` (Alembic migrations `7d3a00ebda0a_add_ai_chat_history_tables.py` & `1eadb958abb7_add_ai_chat_thread_last_suggestions.py`), tách biệt hoàn toàn theo `user_id`, `agent_id` (`default` | `learnAgent` | `studioAgent` | `orgAgent` | `adminAgent`) và `context_key` (ví dụ `courseId` cho `learnAgent`).
- **Frontend UI (`AIChatHistoryPopover.tsx` + `useAIChatHistory.ts` + `useAiChatQueries.ts`)**:
  - Nút icon lịch sử (`History`) gắn ngay trên thanh tiêu đề của cả `AIChatbotShell` lẫn `LearnPageAIChatbot`.
  - Mở Base UI `Popover` hiển thị các hội thoại gần đây nhóm theo thời gian (*Hôm nay*, *Hôm qua*, *7 ngày trước*, *Cũ hơn*), tự nạp tiếp trang sau bằng `useInfiniteQuery` + `IntersectionObserver` khi cuộn xuống cuối, hỗ trợ chọn để nạp lại vào `agent.setMessages(...)` và xóa nhanh từng hội thoại.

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
   Sau khi đăng nhập (cần cookie `access_token`), tải `http://localhost:3000/copilotkit/info` để xác nhận danh sách 5 Agents khả dụng (`default`, `learnAgent`, `studioAgent`, `orgAgent`, `adminAgent`).
