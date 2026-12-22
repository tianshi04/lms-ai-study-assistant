# Đặc Tả Nghiệp Vụ: Hệ Thống Phụ Đề Video Đa Ngôn Ngữ, Tự Động Tạo & Kiểm Duyệt

Tài liệu này quy định chi tiết nghiệp vụ (Business Rules), danh mục ngôn ngữ tiêu biểu, vòng đời kiểm duyệt, phân quyền và kiến trúc lưu trữ cho hệ thống phụ đề video chuẩn **WebVTT (`.vtt`)** trên nền tảng **LMS AI Platform** (module `catalog` và trang học `learn`).

---

## 1. Mục Tiêu & Phạm Vi Nghiệp Vụ

Hệ thống giải quyết bài toán tự động hóa quy trình tạo, dịch, kiểm duyệt và lưu trữ tập trung phụ đề cho toàn bộ bài học dạng Video (`ITEM_TYPE_VIDEO`):
1. **Tự động tạo phụ đề gốc** cho cả 2 nguồn video mà giảng viên sử dụng:
   - Video nhúng từ **YouTube** (`youtube.com`, `youtu.be`).
   - Video tải trực tiếp lên máy chủ lưu trữ **MinIO** của nền tảng.
2. **Chuẩn hóa & lưu trữ tập trung**: Mọi phụ đề (kể cả tệp `.srt` giảng viên tải lên thủ công) đều được chuẩn hóa sang **WebVTT (`.vtt`)** và lưu cố định trên **MinIO** để không phụ thuộc nguồn ngoài (CORS, link hết hạn của YouTube).
3. **Hỗ trợ đa ngôn ngữ & Dịch AI giữ nguyên mốc thời gian**: Từ một file `.vtt` gốc đã kiểm duyệt, giảng viên có thể tạo nhanh nhiều ngôn ngữ phụ đề khác bằng AI mà vẫn giữ chính xác 100% `start --> end` của từng câu thoại.
4. **Kiểm soát chất lượng học thuật (Human-in-the-Loop)**: Có cơ chế kiểm duyệt trực tiếp trong Studio (chế độ đơn và chế độ đối chiếu 2 cột), phát hiện bản dịch lỗi thời (`OUTDATED`) và gắn nhãn minh bạch giữa phụ đề **Đã kiểm duyệt** với phụ đề **AI dịch tự động**.

---

## 2. Danh Mục Ngôn Ngữ Phụ Đề Tiêu Biểu (Supported Languages)

Hệ thống chuẩn hóa danh mục **10 ngôn ngữ tiêu biểu** theo chuẩn **ISO 639-1**, bao phủ thị trường giáo dục Việt Nam, khu vực Châu Á – Thái Bình Dương và các ngôn ngữ phổ biến nhất trên các nền tảng MOOC quốc tế (Coursera, Udemy, edX). Toàn bộ 10 ngôn ngữ đều được hỗ trợ đầy đủ bởi `youtube-transcript-api`, `Groq Whisper (whisper-large-v3)` và LLM dịch thuật.

| Nhóm ưu tiên | Mã ISO 639-1 | Tên bản địa (`label`) | Tên tiếng Việt | Vai trò & Ngữ cảnh sử dụng |
| :--- | :---: | :--- | :--- | :--- |
| **Mặc định nền tảng** | `vi` | Tiếng Việt | Tiếng Việt | Ngôn ngữ giảng dạy chính mặc định của nền tảng LMS. |
| **Quốc tế chủ lực** | `en` | English | Tiếng Anh | Ngôn ngữ học thuật, lập trình và CNTT phổ biến nhất toàn cầu. |
| **Châu Á trọng điểm** | `ja` | 日本語 | Tiếng Nhật | Phục vụ nhóm học viên CNTT, kỹ sư cầu nối (BrSE) và doanh nghiệp Nhật tại VN. |
| | `ko` | 한국어 | Tiếng Hàn | Phục vụ khối đào tạo kỹ thuật, doanh nghiệp Hàn Quốc tại VN. |
| | `zh` | 中文 (简体) | Tiếng Trung (Giản thể) | Ngôn ngữ có quy mô người học trực tuyến lớn nhất Châu Á. |
| | `th` | ภาษาไทย | Tiếng Thái | Mở rộng khu vực Đông Nam Á (ASEAN). |
| | `id` | Bahasa Indonesia | Tiếng Indonesia | Mở rộng khu vực Đông Nam Á (ASEAN). |
| **Châu Âu & Quốc tế** | `es` | Español | Tiếng Tây Ban Nha | Ngôn ngữ phổ biến thứ 2 trên Coursera/Udemy toàn cầu. |
| | `fr` | Français | Tiếng Pháp | Ngôn ngữ học thuật quốc tế phổ biến. |
| | `de` | Deutsch | Tiếng Đức | Mạnh về nhóm ngành kỹ thuật, cơ khí, khoa học máy tính. |

> [!NOTE]
> Danh mục trên được quản lý tập trung tại `backend/src/modules/catalog/domain/constants.py` (`SUPPORTED_SUBTITLE_LANGUAGES`) để đảm bảo đồng bộ giữa Backend validation, Protobuf và Dropdown chọn ngôn ngữ ở Frontend.

---

## 3. Nguồn Phụ Đề & Luồng Tạo Tự Động

Mỗi track phụ đề thuộc một trong 4 nguồn (`SubtitleSource`):

| Giá trị (`source`) | Mô tả | Trạng thái mặc định sau khi tạo |
| :--- | :--- | :---: |
| `MANUAL` | Giảng viên tải lên tệp `.vtt` hoặc `.srt` thủ công (hệ thống tự convert `.srt` → `.vtt`). | `VERIFIED` |
| `AUTO_YOUTUBE` | Hệ thống kéo phụ đề có sẵn từ YouTube qua `youtube-transcript-api` và lưu `.vtt` về MinIO. | `UNVERIFIED` |
| `AUTO_ASR` | Hệ thống tách audio bằng `FFmpeg` (hoặc `yt-dlp` + `FFmpeg` khi YouTube tắt CC) và nhận diện giọng nói bằng Groq Whisper (`whisper-large-v3`). | `UNVERIFIED` |
| `AUTO_TRANSLATED` | Hệ thống dịch từ một track `.vtt` gốc sang ngôn ngữ đích bằng AI (giữ nguyên 100% timestamp). | `UNVERIFIED` |

### 3.1. Luồng xử lý Video YouTube (Chiến lược 2 tầng Waterfall)
1. **Tầng 1 — Kéo phụ đề có sẵn (`youtube-transcript-api`):**
   - Nếu giảng viên chọn *Tự động (ngôn ngữ gốc)*: Ưu tiên lấy phụ đề **thủ công** đúng ngôn ngữ nói của video → fallback sang **auto-generated caption** của YouTube.
   - Nếu giảng viên chọn đích danh ngôn ngữ (VD: `vi`): Tìm manual `vi` → auto `vi` → nếu video chỉ có tiếng Anh, sử dụng bản dịch sẵn `.translate("vi")` của YouTube.
   - Chuẩn hóa sang WebVTT và lưu lên MinIO (`source = AUTO_YOUTUBE`).
2. **Tầng 2 — Fallback khi video YouTube tắt CC / không có phụ đề:**
   - Khi cấu hình `ENABLE_YOUTUBE_AUDIO_FALLBACK = true`: Backend gọi `yt-dlp` tải riêng luồng audio nhẹ (`bestaudio`) từ `video_id` hợp lệ → `FFmpeg` nén `16kHz mono 64kbps` → gửi qua **Groq Whisper** → chuẩn hóa `.vtt` → lưu MinIO (`source = AUTO_ASR`).
   - Khi `ENABLE_YOUTUBE_AUDIO_FALLBACK = false`: Trả lỗi có hướng dẫn yêu cầu giảng viên tải tệp `.vtt`/`.srt` thủ công hoặc tải video lên máy chủ.

### 3.2. Luồng xử lý Video Upload lên MinIO
1. Backend xác thực `video_url` thuộc đúng bucket nội bộ của MinIO (hỗ trợ cả đường dẫn proxy tương đối `/coursera-assets/<object_key>` lẫn URL MinIO nội bộ/công khai, chống SSRF), tải tệp về thư mục tạm.
2. Kiểm tra thời lượng bằng `ffprobe` (tối đa 2 giờ).
3. `FFmpeg` tách và nén audio sang `16kHz, mono, 64kbps mp3`. Nếu vượt quá `20 MB` (dưới trần `25 MB` của Groq Free Tier), tự động cắt thành các đoạn 30 phút kèm `offset_seconds`.
4. Gửi từng đoạn tới **Groq Whisper (`whisper-large-v3`)** (sử dụng cơ chế temperature fallback mặc định của Whisper để tránh kẹt decoding lặp/rơi nguyên âm) kèm `prompt` ngữ cảnh (tên khóa học + tên bài học) để tăng độ chính xác thuật ngữ chuyên ngành.
5. Ghép các đoạn, chuẩn hóa định dạng WebVTT và lưu lên MinIO (`source = AUTO_ASR`).

### 3.3. Luồng Dịch Phụ Đề AI (Từ file `.vtt` gốc)
1. Backend tải file `.vtt` gốc từ MinIO và parse thành danh sách `{index, start_seconds, end_seconds, text}`.
2. Chia thành từng lô động (`target 20 cue`, biên `12–28 cue` bám ranh giới kết thúc câu + `3 cue` ngữ cảnh gốc liền trước) và chạy song song tối đa **8 lô đồng thời (`asyncio.Semaphore(8)`)** gửi tới LLM dịch thuật (`SUBTITLE_TRANSLATE_API_BASE_URL` / `SUBTITLE_TRANSLATE_API_KEY` / `SUBTITLE_TRANSLATE_MODEL` — hỗ trợ cả chuẩn **OpenAI Chat Completions** như Gemini/Groq/OpenAI và chuẩn **Anthropic Messages API** `/v1/messages` cho Claude, gửi với `thinking` tắt, `effort: low` và không kèm `temperature`) yêu cầu trả về JSON ánh xạ đúng từng `index` theo ngữ cảnh tên khóa học & bài học.
3. Đối chiếu đủ 100% số câu (batch thiếu câu được chia đôi theo ranh giới câu và dịch lại từng phần; khi chỉ còn 1 câu mà vẫn thiếu thì tự thử lại tối đa 2 lần, tự chờ theo `Retry-After` khi chạm giới hạn tần suất), ghép bản dịch theo đúng thứ tự lô với đúng cặp `start_seconds --> end_seconds` ban đầu.
4. Xuất tệp `.vtt` mới, lưu lên MinIO với `source = AUTO_TRANSLATED`, `verification_status = UNVERIFIED`, và gắn `source_version = default_track.content_version`.

---

## 4. Quy Tắc Nghiệp Vụ Kiểm Duyệt (Business Rules)

### 4.1. Vòng đời trạng thái kiểm duyệt (`VerificationStatus`)

```mermaid
stateDiagram-v2
    [*] --> UNVERIFIED : Tạo tự động (YouTube / Whisper / Dịch AI)
    [*] --> VERIFIED : Upload thủ công (.vtt / .srt)

    UNVERIFIED --> VERIFIED : Giảng viên / TA rà soát & bấm "Lưu & Xác nhận"
    VERIFIED --> VERIFIED : Chỉnh sửa nội dung (content_version + 1)

    VERIFIED --> OUTDATED : (Chỉ track dịch) Bản gốc tăng content_version
    UNVERIFIED --> OUTDATED : (Chỉ track dịch) Bản gốc tăng content_version

    OUTDATED --> UNVERIFIED : Bấm "Dịch đồng bộ lại" từ bản gốc mới
    OUTDATED --> VERIFIED : Giảng viên / TA đối chiếu sửa tay & Xác nhận
```

### 4.2. Bộ Quy Tắc Nghiệp Vụ Chi Tiết (`BR-SUB-01` → `BR-SUB-10`)

- **`BR-SUB-01` (Quy định ngôn ngữ bắt buộc — Chỉ bắt buộc 1 ngôn ngữ gốc):**
  - Hệ thống **không yêu cầu** khóa học phải có đủ 10 ngôn ngữ.
  - Mỗi bài học Video chỉ cần tối thiểu **1 track ngôn ngữ gốc (`is_default = true`)** trùng với ngôn ngữ giảng dạy chính của bài học (mặc định `vi`).
  - Tất cả các ngôn ngữ khác (`en`, `ja`, `ko`, ...) đều là **tùy chọn (optional)**.
  - Mỗi bài học chỉ có duy nhất **1 track** được đánh dấu `is_default = true` và tối đa **1 track** cho mỗi mã ngôn ngữ (`UNIQUE(item_id, language)`).

- **`BR-SUB-02` (Điều kiện Gửi duyệt khóa học — Publish Gate):**
  - Khi giảng viên thực hiện `SubmitCourseForReview`, nếu bài học Video đã có phụ đề thì **track gốc (`is_default = true`) bắt buộc phải ở trạng thái `VERIFIED`**.
  - Các track ngôn ngữ phụ (`is_default = false`) dù ở trạng thái `UNVERIFIED` hay `OUTDATED` **không chặn** việc gửi duyệt hoặc xuất bản khóa học.

- **`BR-SUB-03` (Nguyên tắc Bản gốc chuẩn trước → Dịch sau — Canonical Source):**
  - Tính năng **"Dịch AI sang ngôn ngữ khác"** yêu cầu track nguồn (`is_default = true`) phải đang ở trạng thái **`VERIFIED`** (hoặc hiển thị cảnh báo chặn nếu track gốc chưa kiểm duyệt) nhằm tránh lan truyền lỗi nhận diện giọng nói sang nhiều ngôn ngữ khác.

- **`BR-SUB-04` (Tự động đánh dấu bản dịch lỗi thời — Stale Detection):**
  - Mỗi track phụ đề có cột `content_version` (bắt đầu từ `1`, tự tăng `+1` mỗi khi nội dung `.vtt` được chỉnh sửa và lưu mới).
  - Mỗi track dịch lưu `source_version` là `content_version` của bản gốc tại thời điểm dịch.
  - Bất cứ khi nào bản gốc (`is_default = true`) được chỉnh sửa tăng `content_version`, hệ thống tự động cập nhật tất cả track dịch có `source_version < new_version` sang trạng thái **`OUTDATED`**.

- **`BR-SUB-05` (Chính sách hiển thị track chưa kiểm duyệt & Công tắc ẩn/hiện):**
  - **Mặc định minh bạch (Transparency Policy):** Track dịch chưa kiểm duyệt (`UNVERIFIED` / `OUTDATED`) **vẫn được hiển thị** cho học viên nếu `is_visible = true`, nhưng bắt buộc gắn nhãn rõ ràng trên Player & bảng lời thoại: **`<Tên ngôn ngữ> · AI dịch tự động`** (và chú thích *"Bản dịch tự động bằng AI, có thể có sai sót nhỏ về thuật ngữ"*).
  - **Quyền chủ động ẩn/hiện:** Mỗi track phụ có công tắc **`Hiển thị với học viên` (`is_visible`)**. Nếu giảng viên chưa yên tâm về một bản dịch (VD: tiếng Nhật chưa có người kiểm tra), có thể tắt `is_visible = false` để ẩn hoàn toàn khỏi phía học viên cho tới khi được kiểm duyệt xong. Track gốc (`is_default = true`) luôn có `is_visible = true`.

- **`BR-SUB-06` (Phân quyền thao tác phụ đề — RBAC / ReBAC):**

| Hành động | Chủ khóa học (`Owner`) | Đồng giảng viên (`Co-Instructor`) | Trợ giảng (`TA`) | Admin duyệt khóa | Học viên (`Learner`) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Tạo phụ đề tự động / Upload `.vtt`, `.srt` | Có | Có | Không | Không | Không |
| Chỉnh sửa & Verify **Track gốc (`is_default`)** | Có | Có | Không | Chỉ xem | Không |
| Dịch AI thêm ngôn ngữ phụ | Có | Có | Có | Không | Không |
| Chỉnh sửa & Verify **Track ngôn ngữ phụ** | Có | Có | Có | Chỉ xem | Không |
| Bật/tắt `is_visible` cho track phụ | Có | Có | Có | Không | Không |
| Xóa track phụ đề | Có | Có | Không | Không | Không |
| Xem phụ đề & đổi ngôn ngữ trên Player | Có | Có | Có | Có | Có (chỉ track `is_visible = true`) |

- **`BR-SUB-07` (Bảo toàn công sức thủ công):**
  - Hệ thống không bao giờ tự chạy đè lên một track đang ở trạng thái `VERIFIED` hoặc `source = MANUAL`. Mọi thao tác tạo lại hoặc dịch lại cho ngôn ngữ đã tồn tại đều phải do người dùng chủ động bấm và xác nhận ghi đè.

- **`BR-SUB-08` (Quy chuẩn hiển thị WebVTT):**
  - Mỗi cue xuất ra từ pipeline tự động tuân thủ chuẩn dễ đọc: tối đa **42 ký tự/dòng**, tối đa **2 dòng/cue**, thời lượng hiển thị tối đa **7.0 giây/cue**, mốc thời gian chuẩn `HH:MM:SS.mmm` và đảm bảo đơn điệu tăng.

- **`BR-SUB-09` (Giới hạn an toàn & Bảo mật):**
  - Thời lượng video tối đa hỗ trợ tự động tạo sub: **120 phút (2 giờ)**.
  - Hạn mức tần suất (Rate Limit): Tối đa **15 tác vụ** tạo/dịch phụ đề mỗi giờ trên mỗi tài khoản (lưu trên Redis) để bảo vệ hạn mức API.
  - Chống SSRF: Tuyệt đối không tải media từ URL bên ngoài ngoài YouTube `video_id` hợp lệ (11 ký tự) và object nằm trong bucket MinIO nội bộ của hệ thống.

- **`BR-SUB-10` (Đồng bộ với quy trình sửa bài học đã xuất bản — `LearningItemRevision`):**
  - Với khóa học đang ở trạng thái `PUBLISHED`, mọi thay đổi danh sách `subtitle_tracks` khi lưu bài học trong `LearningItemFormModal` đều đi qua bản đề xuất `LearningItemRevision` để Admin duyệt trước khi áp dụng ra bản public (giống video URL và bài đọc).

---

## 5. Mô Hình Lưu Trữ (Object Storage vs. PostgreSQL)

Hệ thống tách biệt hoàn toàn **nội dung tệp `.vtt`** và **metadata quản trị**:
- **MinIO (Object Storage):** Lưu các tệp `.vtt` thực tế theo đường dẫn `public/subtitles/{course_id}/{job_id}_{language}.vtt` (`Content-Type: text/vtt; charset=utf-8`). Mỗi tệp chỉ nặng ~15–30 KB cho video 30 phút.
- **PostgreSQL (bảng `learning_item_subtitles`):** Lưu metadata nhẹ theo quan hệ `1-N` với `learning_items` (mỗi ngôn ngữ là 1 dòng).

### Cấu trúc bảng `learning_item_subtitles`

| Tên cột | Kiểu dữ liệu | Ràng buộc | Mô tả |
| :--- | :--- | :--- | :--- |
| `id` | `VARCHAR(64)` | `PK` | UUIDv7 định danh track phụ đề. |
| `item_id` | `VARCHAR(64)` | `FK -> learning_items.id (CASCADE)`, `INDEX` | Bài học video sở hữu track. |
| `language` | `VARCHAR(16)` | `NOT NULL`, `UNIQUE(item_id, language)` | Mã ngôn ngữ ISO 639-1 (`vi`, `en`, `ja`, ...). |
| `label` | `VARCHAR(64)` | `NOT NULL` | Tên hiển thị bản địa (`Tiếng Việt`, `English`, ...). |
| `vtt_url` | `VARCHAR(512)` | `NOT NULL` | Đường dẫn công khai tới tệp `.vtt` trên MinIO. |
| `source` | `VARCHAR(32)` | `NOT NULL`, default `'MANUAL'` | `MANUAL` \| `AUTO_YOUTUBE` \| `AUTO_ASR` \| `AUTO_TRANSLATED`. |
| `verification_status` | `VARCHAR(32)` | `NOT NULL`, default `'UNVERIFIED'` | `UNVERIFIED` \| `VERIFIED` \| `OUTDATED`. |
| `is_default` | `BOOLEAN` | `NOT NULL`, default `false` | `true` cho ngôn ngữ gốc duy nhất của bài học. |
| `is_visible` | `BOOLEAN` | `NOT NULL`, default `true` | Cho phép hiển thị với học viên hay ẩn nháp. |
| `cue_count` | `INTEGER` | `NOT NULL`, default `0` | Tổng số câu thoại trong tệp `.vtt`. |
| `content_version` | `INTEGER` | `NOT NULL`, default `1` | Phiên bản nội dung của track (tăng `+1` mỗi lần sửa). |
| `source_version` | `INTEGER` | `NULL` | Với track dịch: lưu `content_version` của bản gốc lúc dịch. |
| `verified_by` | `VARCHAR(64)` | `FK -> users.id (SET NULL)`, `NULL` | ID giảng viên / trợ giảng đã xác nhận. |
| `verified_at` | `TIMESTAMPTZ` | `NULL` | Thời điểm xác nhận kiểm duyệt gần nhất. |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL` | Thời điểm tạo track. |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL` | Thời điểm cập nhật gần nhất. |

---

## 6. Trải Nghiệm Người Dùng & Quy Trình Kiểm Duyệt (UX Workflows)

### 6.1. Giao diện Studio (Giảng viên & Trợ giảng)
1. **Khu vực Quản lý Phụ đề (`SubtitleTracksManager`)** trong `LearningItemFormModal`:
   - **Tạo tự động:** Chọn ngôn ngữ + bấm **"Lấy phụ đề YouTube"** hoặc **"Tạo phụ đề bằng AI"** → hiển thị thanh tiến độ theo từng bước (*Tải âm thanh* → *Nhận diện giọng nói* → *Chuẩn hóa WebVTT*).
   - **Tải lên thủ công:** Chọn ngôn ngữ + kéo thả tệp `.vtt` hoặc `.srt` (tự convert `.srt` → `.vtt` trước khi đẩy lên MinIO).
   - **Danh sách Track:** Mỗi dòng hiển thị tên ngôn ngữ, badge nguồn (`YouTube` / `AI Whisper` / `AI Dịch` / `Thủ công`), badge kiểm duyệt (`Đã kiểm duyệt` / `Chưa kiểm duyệt` / `Bản gốc đã đổi`), số câu thoại, công tắc `Hiển thị`, cùng các nút: **Kiểm duyệt & Sửa**, **Dịch sang ngôn ngữ khác**, **Tải `.vtt`**, **Xóa**.
2. **Trình Kiểm Duyệt Phụ Đề Trực Tiếp (`SubtitleVerificationDrawer`):**
   - **Chế độ Bản gốc (1 cột):** Video player thu nhỏ + danh sách từng câu `[MM:SS - MM:SS] | Ô sửa text`. Click câu nào video nhảy đúng giây đó.
   - **Chế độ Bản dịch (Đối chiếu 2 cột Side-by-Side):** Cột trái hiển thị bản gốc đã `VERIFIED` (chỉ đọc), cột phải cho phép chỉnh sửa câu dịch tương ứng theo đúng timestamp.
   - **Thanh công cụ hỗ trợ nhanh:** Tìm & thay thế hàng loạt (`Find & Replace`) để sửa nhanh lỗi thuật ngữ chuyên ngành trên toàn bài; nút **"Lưu & Xác nhận kiểm duyệt"** (ghi đè `.vtt` mới lên MinIO và chuyển `VERIFIED`).

### 6.2. Giao diện Trang Học (Học viên)
- **Trình phát video (`UniversalVideoPlayer`):** Render toàn bộ thẻ `<track>` cho các track có `is_visible = true`, đặt `default` theo track `is_default = true`.
- **Bảng lời thoại tương tác (`TranscriptPanel`):**
  - Hiển thị bộ chọn ngôn ngữ (`Select`) khi bài học có từ 2 track hiển thị trở lên.
  - Khi học viên chọn track chưa kiểm duyệt (`UNVERIFIED` / `OUTDATED`), hiển thị nhãn minh bạch **`AI dịch tự động`** cùng chú thích nhẹ bên trên danh sách câu thoại.
  - Đổi ngôn ngữ tải file `.vtt` tương ứng từ MinIO mà không làm gián đoạn vị trí đang phát của video.

---

## 7. Tiêu Chí Chấp Nhận (Acceptance Criteria / UAT)

| Mã | Kịch bản kiểm thử | Kết quả mong đợi |
| :--- | :--- | :--- |
| `AC-SUB-01` | Giảng viên dán link YouTube có phụ đề sẵn và bấm *Lấy phụ đề YouTube*. | Hệ thống kéo transcript, chuẩn hóa `.vtt`, lưu MinIO, thêm track `AUTO_YOUTUBE` / `UNVERIFIED` vào form trong < 5 giây. |
| `AC-SUB-02` | Giảng viên dán link YouTube đã tắt CC (khi bật fallback). | Hệ thống tự fallback sang `yt-dlp` + `FFmpeg` + Groq Whisper, sinh `.vtt` lưu MinIO với `source = AUTO_ASR`. |
| `AC-SUB-03` | Giảng viên upload video MP4 lên MinIO và bấm *Tạo phụ đề bằng AI*. | Hệ thống tách audio `16kHz mono 64k`, gọi Groq Whisper, lưu `.vtt` lên MinIO, trả về tiến độ từng bước không bị timeout. |
| `AC-SUB-04` | Giảng viên tải lên tệp `.srt` thủ công cho ngôn ngữ `en`. | Hệ thống tự chuyển đổi `.srt` → `.vtt`, lưu MinIO, tạo track `MANUAL` với trạng thái `VERIFIED`. |
| `AC-SUB-05` | Giảng viên mở `SubtitleVerificationDrawer`, dùng *Tìm & thay thế* sửa thuật ngữ và bấm *Lưu & Xác nhận*. | File `.vtt` mới ghi đè MinIO, track chuyển `VERIFIED`, `content_version` tăng `+1`. |
| `AC-SUB-06` | Giảng viên bấm *Dịch AI* từ bản gốc `vi (VERIFIED, v1)` sang `en`. | Sinh file `en.vtt` lưu MinIO giữ đúng 100% số câu & mốc thời gian, trạng thái `UNVERIFIED`, `source_version = 1`. |
| `AC-SUB-07` | Giảng viên sửa lại bản gốc `vi` lên `v2` sau khi đã có bản dịch `en (source_version = 1)`. | Track `en` tự động chuyển trạng thái sang `OUTDATED` (*Bản gốc đã thay đổi*). |
| `AC-SUB-08` | Trợ giảng (`TA`) mở track `en` ở chế độ đối chiếu 2 cột, sửa và bấm *Xác nhận bản dịch*. | Track `en` chuyển `VERIFIED`, ghi nhận `verified_by` là ID trợ giảng; phía học viên mất nhãn *AI dịch tự động*. |
| `AC-SUB-09` | Giảng viên tắt `is_visible` cho track `ja`. | Học viên mở trang học chỉ thấy `vi` và `en`, không thấy `ja` trên cả Player lẫn `TranscriptPanel`. |
| `AC-SUB-10` | Giảng viên gửi duyệt khóa học khi có 1 video có track gốc vẫn đang `UNVERIFIED`. | Hệ thống từ chối `SubmitCourseForReview` và báo rõ danh sách bài học có phụ đề gốc chưa được xác nhận. |
