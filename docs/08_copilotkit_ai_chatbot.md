# Kiến trúc Tích hợp AI Chatbot với CopilotKit (v2)

Tài liệu này mô tả chi tiết giải pháp thiết kế và triển khai trợ lý AI Chatbot thông minh cho ứng dụng LMS (Frontend Next.js App Router) sử dụng **CopilotKit v2**.

---

## 1. Tổng quan Kiến trúc

AI Chatbot được triển khai theo mô hình Hybrid giữa Server-Side Runtime Handler và Client-Side Chatbot Widgets:

```
[ Frontend Next.js ] <---> [ CopilotKit Runtime Endpoint ] <---> [ LLM Provider Adapter Registry ]
 (AIChatbot + LearnPage)      (/copilotkit/[[...slug]])             (Claude / Gemini / OpenAI)
          |                              |
   (useFrontendTool)         (Unified Single Agent: default)
          |                  + json-render (inline spec) + openGenerativeUI
(General Tools + Workspace-Scoped Tools + Layer 2 Workspace System Prompt)
```

---

## 2. Các Thành phần Chính

### 2.1 Runtime Handler Endpoint & Unified Single-Agent Engine
- **Vị trí**: `frontend/src/app/copilotkit/[[...slug]]/route.ts`
- **Công nghệ**: CopilotKit v2 Runtime Handler (`createCopilotRuntimeHandler` từ `@copilotkit/runtime/v2`).
- **Xác thực JWT phía máy chủ** (`frontend/src/lib/ai/server_auth.ts`): Mọi request tới `/copilotkit`, `/api/ai/suggestions` và `/api/ai/chat-title` bắt buộc có cookie `access_token` hợp lệ và được xác thực chữ ký thật qua Backend (`IdentityService.GetUserProfile` dùng `INTERNAL_API_URL`) kết hợp cache SHA-256 ngắn hạn (60 giây). `pathname` được `decodeURIComponent` (trả `400` nếu malformed) và chỉ cho phép agent duy nhất `default` (`404` cho agent khác).
- **LLM Provider Abstraction & Adapters** (`frontend/src/lib/ai/`):
  - Interface chung `LLMProviderAdapter` (`types.ts`) cùng 3 adapter cụ thể trong `adapters/` (`ClaudeAdapter`, `GeminiAdapter`, `OpenAIAdapter`) và bộ định tuyến `registry.ts` (`createAgentModel(role)`).
  - Mỗi adapter trả về đối tượng `LanguageModel` chuẩn của Vercel AI SDK (`@ai-sdk/anthropic`, `@ai-sdk/google`, `@ai-sdk/openai`) để truyền trực tiếp vào `BuiltInAgent`, hỗ trợ đầy đủ **custom `baseURL`** (proxy/gateway như FlyRouter, OpenRouter, LiteLLM):
    - `ClaudeAdapter` (`claude` / `anthropic`, mặc định `claude-sonnet-5-5`): tự động chuẩn hóa `ANTHROPIC_BASE_URL` (tự bổ sung `/v1` nếu truyền URL gốc như `https://api.flyrouter.ai` vì `@ai-sdk/anthropic` ghép `/messages`).
    - `GeminiAdapter` (`gemini` / `google`, mặc định `gemini-3.5-flash-lite` cho `general`, `gemini-3.8-flash` cho `learn`): đọc `GOOGLE_API_KEY` và `GOOGLE_GENERATIVE_AI_BASE_URL`.
    - `OpenAIAdapter` (`openai` / `openai-compatible`, mặc định `gpt-6-luna` cho `general`, `gpt-6.2-sol` cho `learn`): đọc `OPENAI_API_KEY` và `OPENAI_BASE_URL` (tự chuyển sang `.chat()` / `/v1/chat/completions` khi dùng custom gateway).
  - **Biến môi trường**: `COPILOT_PROVIDER` (`claude` | `gemini` | `openai`, mặc định `claude`), `COPILOT_MODEL` (ghi đè chung), `COPILOT_GENERAL_MODEL` (ghi đè agent `default`), và `COPILOT_SUGGESTION_MODEL` (model siêu nhẹ cho `/api/ai/suggestions` & `/api/ai/chat-title`). Hỗ trợ cả tên model trần lẫn prefix `claude/...`, `gemini/...`, `openai/...`.
  - **Quản lý Context nhiều lượt (`frontend/src/lib/ai/context_middleware.ts`)**: Bọc mọi `LanguageModel` qua `wrapLanguageModel` (`transformParams`, 100% pure function, 0 gọi thêm LLM, giữ nguyên 100% tin nhắn trên UI):
    - *Tầng 1 — Stepped Observation Masking (`> 32.000` ký tự)*: Nhảy bậc mỗi 4 lượt (`Math.floor((turns - 4) / 4) * 4`) để bảo toàn KV-Cache, giữ nguyên 4 lượt gần nhất và thay payload nặng của `read_file` / `grep_search` / `generateSandboxedUi` (cả `tool-call` input lẫn `tool-result`) / tệp đính kèm cũ / tool result lớn bằng placeholder ngắn (luôn giữ nguyên cặp `tool-call` ↔ `tool-result`).
    - *Tầng 2 — Stepped Turn-Boundary Trim + Extractive Recap (`> 64.000` ký tự)*: Cắt theo bậc 6 lượt đúng ranh giới `user` turn, chèn block tóm tắt rút trích (`role: "user"`, bọc trong `<conversation_history_recap>` để tránh nâng quyền prompt injection) kèm các công cụ đã chạy, giữ nguyên 6 lượt gần nhất.
  - `InMemoryAgentRunner` được giới hạn tài nguyên tường minh (`maxThreads: 200`, `maxRunsPerThread: 50`, `maxBytes: 128 MiB`) để chống tràn RAM trên server chạy lâu dài.
- **Kiến trúc 1 Agent Thống Nhất (`default`) + System Prompt 2 Tầng + Unified VFS + Generative UI 2 Lớp**:
  - **Tầng 1 — Global System Prompt (cố định trong `route.ts`)**: Vai trò trợ lý thống nhất, tiếng Việt súc tích/trung thực, quy tắc `<page_context>` & `<untrusted_screen_content>`, bộ 3 công cụ VFS chuẩn RL (`list_dir`, `read_file`, `grep_search`), công cụ hành động (`askUser`, `runSafePageAction`, `requestPageAction`, `navigateTo`), và hướng dẫn Generative UI 2 lớp.
  - **Tầng 2 — Workspace System Prompt (`frontend/src/components/ai/workspace_prompts.ts`)**: Nạp động qua `useAgentContext` theo đúng workspace đang mở (`consumer`, `learn`, `studio`, `org`, `admin`) kèm kiểm tra quyền phía client — chỉ miss KV-Cache 1 lần khi chuyển workspace, giữ 100% KV-Cache hit khi di chuyển giữa các trang trong cùng workspace.
  - **Generative UI 2 Lớp**:
    1. **`json-render` (Inline Streaming JSONL Spec — `@json-render/core` + `@json-render/react`)**: Catalog 10 component gọn nhẹ cho khung chat hẹp (`Stack`, `Card`, `Text`, `Badge`, `Metric`, `ProgressBar`, `KeyValueList`, `Alert`, `LinkButton`, `Divider`) khai báo tại `frontend/src/lib/ai/json_render_catalog.ts` và map sang Design System Academic Calm + primitive `@/components/ui/` tại `frontend/src/components/ai/json_render_registry.tsx`. AI xuất trực tiếp khối ` ```spec ` (RFC 6902 JSON Patch) xen kẽ Markdown — `AssistantMessageItem.tsx` tách qua `splitSpecText` và stream hiển thị mượt từng phần, đồng thời tự động lưu nguyên vẹn trong lịch sử PostgreSQL.
    2. **Dynamic Sandboxed UI (`openGenerativeUI: { agents: ["default"] }`)**: Tool `generateSandboxedUi` chạy trong double-iframe sandbox kèm hướng dẫn chung `DYNAMIC_UI_DESIGN_SKILL` (`frontend/src/components/ai/dynamic_ui_design_skill.ts`) và nút **Phóng to** cho biểu đồ, sơ đồ, mô phỏng tương tác ngoài catalog `json-render`.

### 2.2 React Provider & Style
- **Vị trí**: `frontend/src/components/providers/CopilotProvider.tsx`
- Bọc `<CopilotKit runtimeUrl="/copilotkit" useSingleEndpoint={false}>` từ `@copilotkit/react-core/v2`. `runtimeUrl` luôn được định nghĩa (CopilotKit báo lỗi `Missing required prop: 'runtimeUrl'...` và `throw` ở production nếu thiếu).
- **Provider có phạm vi (Scoped Provider) — chỉ mount ở 2 bề mặt AI đã đăng nhập**: Route `/copilotkit/*` yêu cầu cookie `access_token` hợp lệ (trả HTTP 401 nếu thiếu/hết hạn). Vì vậy `CopilotProvider` **không** được bọc quanh `{children}` ở root layout, mà chỉ mount tại:
  1. `frontend/src/components/ai/AIChatbot.tsx` — mount một lần duy nhất ở `frontend/src/app/layout.tsx` thông qua `ConsumerAIChatbot.tsx` (chỉ render khi `isAuthenticated` và ẩn trên `/learn`, `/auth`; tải động `ssr: false`). Nhờ đó hội thoại của trợ lý thống nhất được **giữ liền mạch xuyên suốt** khi người dùng chuyển giữa Consumer (`/`, `/courses`, `/my-learning`, `/billing`, `/forum`, `/settings`, `/notifications`, `/verify`, `/partners`), Studio (`/studio/*`), Org (`/org/*`), và Admin (`/admin/*`).
  2. `frontend/src/app/(player)/layout.tsx` — bọc trình phát `/learn/[courseId]` (route được `proxy.ts` bảo vệ), render giao diện split-pane `LearnPageAIChatbot` gắn liền với trình phát video/bài đọc trên cùng agent `default`.
- Nhờ đó khách chưa đăng nhập không bao giờ gọi `/copilotkit/info` (không có lỗi 401), và bundle CopilotKit không bị tải trên các trang công khai.
- Tự động nạp stylesheet chuẩn `@copilotkit/react-core/v2/styles.css`.

### 2.3 UI Chatbot Components (2 Bề mặt Giao diện trên 1 Agent `default`)
1. **Trợ lý Thống nhất Nổi / Thanh bên (`AIChatbot.tsx` + `AIChatbotShell.tsx`)**:
   - **Vị trí**: `frontend/src/components/ai/AIChatbot.tsx` (mount duy nhất một lần ở root layout qua `ConsumerAIChatbot.tsx`, hiển thị trên toàn bộ Consumer, Studio, Org và Admin).
   - Tự động nhận diện `activeWorkspace` (`consumer` | `studio` | `org` | `admin`) theo `pathname` để cập nhật **Layer 2 Workspace System Prompt**, **Context Chip** (kèm chi tiết `studioContext` khi ở `/studio/*`), gợi ý khởi đầu theo trang, và `dynamicPageContext` mà **không làm mất hội thoại** khi chuyển workspace.
   - Hỗ trợ **2 chế độ hiển thị chuyển đổi tức thì** (giữ nguyên phiên hội thoại, lưu tùy chọn vào `localStorage`): **Cửa sổ nổi (Floating)** và **Thanh bên phải (Docked Right Sidebar)** có thanh kéo giãn mép trái (`360px` → `min(560px, 45vw)`, mặc định `400px`) tự động đẩy nội dung trang sang trái trên desktop (`lg:pr-[var(--ai-sidebar-width,0px)]`).
   - **Tách Static vs Dynamic Context & Breadcrumb Ring Buffer (`frontend/src/lib/ai_activity_buffer.ts`)**: `useAgentContext` trong System Prompt chỉ chứa ngữ cảnh phiên (`role`, `activeWorkspace`, `workspaces`, `primaryOrgPath`) và Workspace System Prompt (chỉ đổi khi nhảy workspace). Mọi trạng thái động theo trang (`pathname + search`, tối đa 15 sự kiện tương tác tín hiệu cao gần nhất trong `<main>` / dialog / Base UI portal — loại trừ `[data-ai-ignore]`, `[data-ai-private]` và tuyệt đối không ghi nội dung gõ phím) cùng `activePage` / `studioContext` được đóng gói append-only vào `<page_context>...</page_context>` ở đầu tin nhắn `user` tiếp theo khi có thay đổi (ẩn hoàn toàn khỏi UI qua `UserMessageContent.tsx` và không lưu vào PostgreSQL).
   - Toàn bộ lệnh điều hướng đi qua `sanitizeRedirectPath`, chặn các route nội bộ/nhạy cảm (`/api`, `/auth`, `/rpc`, `/copilotkit`, `/assessments`, `/payment`, `/invitations`) và kiểm tra quyền không gian làm việc (`/admin`, `/studio`, `/org`) ngay phía client.
   - Sử dụng **`CopilotChatToolCallsView`** + **`useRenderActivityMessage()`** của CopilotKit v2 kết hợp **`json-render`** trong `AssistantMessageItem.tsx` để render mượt cả tool calls, thẻ/chỉ số streaming inline (` ```spec `) lẫn **Dynamic Sandboxed UI (`open-generative-ui`)** kèm nút Phóng to modal.
2. **Thanh nhập liệu đa phương thức dùng chung (`AIChatComposer.tsx` + `UserMessageContent.tsx`)**:
   - Dùng chung cho cả `AIChatbotShell` và `LearnPageAIChatbot`: bố cục 2 tầng (textarea giãn chiều cao ở trên, thanh công cụ `+` / `⚡` / `Mic` / `Gửi` ở dưới), dải chip **gợi ý bước tiếp theo** (từ `/api/ai/suggestions` hoặc nạp lại từ lịch sử DB) tự xuống dòng, luôn hiện trọn câu và bấm vào thì gửi đúng câu đang hiện, ghim ngay phía trên khung nhập, nút tròn `↓` nhảy xuống cuối khi `canScrollDown`, hỗ trợ **Shift+Enter xuống dòng / Enter gửi** (tương thích IME tiếng Việt), **Multimodal Attachments** (ảnh & PDF tối đa 4 tệp × 10MB), và **Voice Input** qua Web Speech API (`vi-VN`).
3. **Trợ lý Học tập Socratic tích hợp Trình phát (`LearnPageAIChatbot.tsx`)**:
   - **Vị trí**: `frontend/src/components/player/ai/LearnPageAIChatbot.tsx`
   - Tích hợp trực tiếp vào thanh công cụ Trình phát Bài học (`/learn/[courseId]`), chạy chung **`agentId="default"`** và dùng chung 1 danh sách lịch sử hội thoại với toàn bộ các workspace khác.
   - **Giao thức Sư phạm Tổng quát 5 Pha & Tách Static vs Dynamic Context (KV-Cache)**:
     - `useAgentContext` (tĩnh suốt khóa học) chỉ nạp **Layer 2 Workspace System Prompt** (`WORKSPACE_SYSTEM_PROMPTS.learn` gồm 5 pha: *Diagnose First*, *1 bước / 1 câu hỏi mỗi lượt*, *Sửa lỗi tích cực MRBench*, *Thang gợi ý 3 nấc có Worked Analogous Example*, *Liêm chính học thuật cứng ở chế độ tính điểm*) và đề cương khóa học rút gọn (`courseOutline`).
     - Mọi ngữ cảnh bài học biến động (`moduleTitle`, `activeItem`, `assessmentMode`, `progress`, và nội dung bài đọc) được đính kèm **append-only** trong `<page_context>` ở đầu tin nhắn `user` khi có thay đổi (ẩn trên UI qua `UserMessageContent.tsx`, không lưu vào PostgreSQL, tự nén lượt cũ qua `context_middleware.ts`).
     - **Vị trí video** (`buildVideoContext` trong `frontend/src/lib/ai/video_context.ts`) được đọc từ `playbackTimeStore` đúng lúc gửi và đính kèm ở **mọi** tin nhắn khi đang mở video: thời điểm chính xác tới giây, số dòng của câu đang phát, và lời thoại từ 30 giây trước đến 10 giây sau (tối đa 1.500 ký tự). Số dòng trùng với `read_file` trên `transcript.vtt` vì cả hai dùng chung `loadTranscriptCues`, nên AI tự đọc thêm quanh `currentLine` khi cần.
   - Render chuẩn cả `json-render` inline, Dynamic Sandboxed UI (`open-generative-ui` + `DYNAMIC_UI_DESIGN_SKILL`), lẫn các widget học tập chuyên biệt (`showQuizCard`, `showFlashcards`, `askUser`, player tools — trong đó `recommendVideoTimestamp` luôn kèm giải thích ngắn và tối đa 1 mốc/lượt), hỗ trợ 1-Click Mở rộng Focus Mode 50/50, Learning Mini-Rail và Modal phóng to biểu đồ tương tác.

### 2.4 Frontend Tools & Generative UI (Kiến trúc Composable Micro-Hooks 2 Tầng)
Toàn bộ Frontend Tools được tổ chức tách biệt thành **2 tầng độc lập**:

1. **Tầng 1 — General Tools (dùng chung mọi workspace, `frontend/src/components/ai/tools/`)**:
   - `useVfsTools.tsx` + `frontend/src/lib/ai/vfs/` → **Hệ thống Tài nguyên Ảo Thống nhất (Composite Mount-Provider VFS)** thay thế toàn bộ các tool `get*`/`read*` rời rạc (`readCurrentScreen`, `getMyLearningOverview`, `findCourses`):
     - Bộ 3 tool POSIX tiếng Anh chuẩn RL tối ưu token: `list_dir(path?)`, `read_file(path, start_line?, end_line?)` (Dual-Cap `200 dòng` / `10.000 ký tự` / `1.500 ký tự/dòng`, báo cắt tường minh), và `grep_search(pattern, path?)` (regex **Two-Pass Vietnamese Fallback**: Pass 1 có dấu → Pass 2 tự bỏ dấu khi 0 kết quả, tối đa `25 matches`).
     - **Capability-Based Mount Providers theo 3 tầng rõ rệt (`live` / `session` / `remote`) & Explicit `PERMISSION_DENIED`**:
       - `[ON-SCREEN LIVE]` `/live/screen.md` (`screen_provider.ts`, trạng thái DOM tức thời & `availableActions`, tự bọc `<untrusted_screen_content>`)
       - `[ACTIVE COURSE & POLICIES]` `/course/...` (`course_provider.ts`, chỉ mount ở `/learn/[courseId]`, khóa cứng các bài chưa mở theo Audit Mode / tuần tuần tự qua `isItemLocked`, chặn `/course/notes.md` ở Instructor Preview, bọc `/course/notes.md` trong `<untrusted_student_submission>`, không bao giờ mount đáp án hay `test_cases_json`) & `/guide/policies.md` (`guide_provider.ts`, chính sách nền tảng đọc theo nhu cầu ở mọi workspace, giảm tải System Prompt)
       - `[OFF-SCREEN DATA]` `/me/learning.json`, `/me/certificates.json` (`me_provider.ts`, lazy ConnectRPC) & `/catalog/courses.md`, `/catalog/categories.md` (`catalog_provider.ts`, lazy ConnectRPC — không bị quét nhầm khi `grep_search` chạy ở `/`)
   - `useAskUserTool.tsx` → `askUser` (`useHumanInTheLoop` + `AskUserCard`): Tạm dừng lượt phản hồi để hiển thị 1–3 nhóm lựa chọn đơn/đa chọn hoặc xác nhận hành động.
   - `useFollowUpSuggestionsTool.tsx` → `useDynamicFollowUpSuggestions()` gọi trực tiếp `POST /api/ai/suggestions` theo chuẩn đầu vào $O(1)$ (`lastUserMessage` ≤ 450 ký tự + `lastAssistantMessage` ≤ 900 ký tự, `createSuggestionModel()`, `maxOutputTokens: 180`), tự lưu `last_suggestions` vào PostgreSQL qua Next.js `after()`.
   - `useScreenTools.tsx` → Bộ 2 tool thao tác màn hình (`runSafePageAction`, `requestPageAction` + `PageActionConfirmCard` hỗ trợ chế độ **Session Auto-Approve theo tầng** `⚡ Tự chạy` qua `ai_auto_approve_store.ts`, luôn lấy `actionId` từ `/live/screen.md` và trả `screenHint` nhắc đọc lại màn hình sau khi cập nhật UI).
   - `useNavigationTools.tsx` → `navigateTo` (`useFrontendTool`): Điều hướng an toàn có kiểm tra quyền theo workspace (hướng dẫn lối tắt sử dụng link Markdown trực tiếp).
2. **Tầng 2 — Workspace-Scoped Tools (chỉ đăng ký ở `/learn`)**:
   - **Learn Workspace (`LearnPageAIChatbot.tsx`)**:
     - `useStudyTools.tsx`: `showQuizCard` (`PracticeQuizCard`, tự ẩn khi `assessmentMode === "graded"`) & `showFlashcards` (`FlashcardDeckCard`).
     - `usePlayerDomainTools.tsx`: `recommendVideoTimestamp` (`available: isVideoItem`), `recommendSaveToNotes`, và `openLesson` (bài tiếp theo, bài trước hoặc mở theo tên; trả về lý do khi bài bị khóa hoặc đang làm bài kiểm tra). Trang học cũng đăng ký `navigateTo` dùng chung `useWorkspaceAccess.ts`.

### 2.5 Định hướng phủ hành động & Hợp đồng Page Action
- **Định hướng**: chatbot phải làm được mọi hành động người dùng làm được trên giao diện. Trang thêm chức năng ghi dữ liệu mới thì đăng ký kèm `usePageAction`. **Ngoại lệ**: thanh toán, đổi mật khẩu, nộp bài tính điểm và chốt điểm chỉ được mở đúng trang hoặc điền nháp.
- **Làm hàng loạt, duyệt một lần**: `requestPageAction` nhận tối đa 24 `fields` và 60 `items`; mỗi item có `data: [{ key, value }]`. Người dùng xem chi tiết, sửa hoặc bỏ chọn từng mục trên `PageActionConfirmCard`.
- **Thao tác trên mọi trang** (`ai_ui_controls.ts`): mục `uiControls` của `/live/screen.md` liệt kê mọi nút, ô nhập, ô chọn, bật/tắt và tab người dùng đang dùng được, kèm id `ui-*` làm `actionId`. Trang mới dùng được ngay, không cần đăng ký; `usePageAction` chỉ cần cho thao tác hàng loạt hoặc cần tham số riêng. `ui-fill-form` điền nhiều ô một lượt. Khi có hộp thoại mở, chỉ liệt kê nút trong hộp thoại đó. Id hết hiệu lực khi nút đổi nội dung hoặc đổi dòng.
- **Phân loại nút** (`ai/ui_control_policy.ts`, theo nhãn nút và tiêu đề hộp thoại, không theo mô hình): `auto` (xem, lọc, điền ô), `confirm` (`write` | `external` | `destructive` | `unclassified`), `manual` (thanh toán, mật khẩu, OTP, nộp bài, chốt điểm: chỉ người dùng tự bấm). Nút không khớp quy tắc nào là `unclassified` và luôn cần xác nhận. Không áp dụng ở `/learn`, `/assessments`, `/payment`, `/auth`, `/invitations` và vùng `data-ai-private`.
- **Mức rủi ro do ứng dụng quyết định**, mô hình không gửi lên được. Chế độ `⚡ Tự chạy` chỉ bỏ qua xác nhận cho `write`; mức khác luôn hiện thẻ. Khi bật, mô hình được báo qua `AUTO_RUN_PROMPT` để không hỏi thừa bằng lời. Chế độ giữ nguyên khi tạo hoặc đổi cuộc chat, tắt khi tải lại trang.
- **Đường dẫn có thật** (`AI_NAVIGABLE_ROUTES`): `navigateTo` từ chối và link chỉ hiện chữ nếu trang không tồn tại. `safe_redirect.test.ts` báo lỗi khi thêm hoặc xóa trang mà chưa cập nhật danh sách.
- **Gửi tin sớm** (`useQueuedSend.ts`): tin gửi trước khi kết nối xong được giữ lại rồi gửi sau.
- **`usePageOutline`** (`ai_page_outline.ts`): trang công bố ID thật của thực thể trong mục `pageOutline` của `/live/screen.md`, vì DOM chỉ có tên hiển thị.
- **Đã phủ trong Studio**: Đề cương (`create|update|delete|reorder-course-content`) và Ngân hàng câu hỏi (`create|delete-question-bank`, `create|update|copy|delete-bank-questions`). Khóa đã xuất bản chỉ cho sửa, và sửa học liệu sẽ vào hàng chờ kiểm duyệt. Lệnh xóa bị từ chối nếu tên trên thẻ không khớp tên thật.
- **Kết quả hàng loạt** (`runBatch`): báo rõ số mục thành công và từng mục thất bại kèm lý do.
- **Liên kết trong tin nhắn** (`ChatMarkdownLink.tsx`): link nội bộ chuyển trang phía client nên không tải lại trang; link ngoài mở tab mới. Hội thoại đang mở được nối tiếp khi chuyển giữa chatbot nổi và chatbot ở trang học.

---

### 2.6 Lưu trữ Lịch sử Hội thoại (PostgreSQL + ConnectRPC + Infinite Scroll Popover)
- **Hợp đồng API (`proto/ai_chat/v1/ai_chat.proto`)**: Dịch vụ `AiChatService` (toàn bộ RPC áp dụng `AUTH_POLICY_AUTHENTICATED`, định danh chặt qua `require_current_user()`):
  - `ListChatThreads(agent_id, context_key?, page_size=20, page_token?)`: Phân trang con trỏ (keyset cursor trên `(updated_at DESC, id DESC)`) phục vụ cuộn vô hạn.
  - `GetChatThreadMessages(thread_id)`: Đọc toàn bộ lịch sử tin nhắn theo thứ tự thời gian (kiểm tra quyền sở hữu `thread.user_id == user.id`).
  - `SaveChatTurn(thread_id?, agent_id, context_key?, user_message, assistant_message, user_attachments)`: Tự tạo thread mới (tiêu đề lấy từ câu hỏi đầu tiên, tối đa 80 ký tự) hoặc nối thêm lượt mới vào thread đang mở; chỉ lưu metadata tệp đính kèm (`filename`, `media_type`, `kind`), không lưu chuỗi base64 ảnh/PDF vào cơ sở dữ liệu.
  - `DeleteChatThread(thread_id)`: Xóa cuộc trò chuyện (kèm cascade xóa tin nhắn) cho chính chủ sở hữu.
  - `RenameChatThread(thread_id, title)`: Cập nhật tiêu đề cuộc trò chuyện (không làm thay đổi thứ tự `updated_at`), được gọi tự động từ route server-side `POST /api/ai/chat-title` qua `after()` của Next.js ngay sau lượt đầu tiên để AI tóm tắt tiêu đề gọn 3–7 từ chạy ngầm mà không ảnh hưởng độ trễ hay mất khi đóng tab.
  - `UpdateChatThreadSuggestions(thread_id, suggestions)`: Lưu lại tối đa 5 gợi ý câu hỏi tiếp theo (mỗi gợi ý là một câu, tối đa 120 ký tự, câu dài hơn bị bỏ) của lượt gần nhất vào cột `last_suggestions` (`JSON`, mảng chuỗi) trên `ai_chat_threads` (không đổi `updated_at`), để khi mở lại hội thoại cũ chip gợi ý hiện ra tức thì (0ms, 0 token phát sinh).
- **Backend DDD (`backend/src/modules/ai_chat/`)**: 2 bảng PostgreSQL `ai_chat_threads` và `ai_chat_messages` (Alembic migrations `7d3a00ebda0a`, `1eadb958abb7`, `a3356add4433_unify_ai_chat_agents_to_default.py`), hợp nhất toàn bộ lịch sử về một `agent_id = "default"` duy nhất theo `user_id` (dùng chung xuyên suốt Consumer, Learn, Studio, Org và Admin).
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
   Sau khi đăng nhập (cần cookie `access_token`), tải `http://localhost:3000/copilotkit/info` để xác nhận Agent hợp nhất duy nhất (`default`) đã sẵn sàng.
