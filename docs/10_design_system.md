# Design System & Motion Engineering Standard

Tài liệu này là chuẩn thiết kế thống nhất (Single Source of Truth) cho toàn bộ giao diện **LMS AI Platform** (`frontend/src/`), được xây dựng trên **Tailwind CSS v4 (OKLCH)**, **Base UI (`@base-ui/react`)**, **Be Vietnam Pro / JetBrains Mono**, và các nguyên lý Design Engineering hiện đại (**Emil Kowalski**, **Linear**, **Rauno Freiberg / Vercel**, **Base UI**).

---

## 1. Kiến trúc Màu sắc & WCAG Contrast (`frontend/src/app/globals.css`)

- **Triết lý màu — Academic Calm (60-30-10 & OKLCH Chroma Restraint):**
  - **60% Neutral Canvas + 30% Structural Surfaces** (`C = 0.002–0.01`) để mắt có vùng nghỉ dịu khi học lâu.
  - **10% Accent (`--primary` Academic Cobalt Navy `C = 0.145`)** dành riêng cho hành động chính (tối đa 1 Primary CTA nổi bật mỗi màn hình); nhãn đối tác, eyebrow, nút phụ và nút sidebar dùng tông Neutral.
  - **Status Dot Badges:** Các nhãn `success`, `warning`, `destructive` trên `Badge` dùng nền trung tính + chấm màu `6px` thay vì tô cả mảng màu rực, giảm 70% nhiễu thị giác.
- **Quy tắc nghiêm ngặt:** Không dùng mã Hex cứng hay màu palette thô (`bg-blue-600`, `text-slate-900`, `bg-white`). Ngoại lệ hợp lệ duy nhất: sao đánh giá (`text-amber-400 fill-amber-400`), khung video player (`bg-black`), nền QR (`bg-white`), canvas confetti/code editor.

### Bảng Semantic Token cốt lõi

| Nhóm | Token | Mục đích & Chuẩn Contrast |
|---|---|---|
| **Surface (Light Mode)** | `bg-background` (`#ffffff`), `bg-card` (`#ffffff`), `bg-surface-container-low` (`oklch(0.97 0.005 260)`) | Nền sáng trắng tinh kèm các container tonal nhẹ theo chuẩn OKLCH gốc của `main`. |
| **Surface (Dark Mode)** | `bg-background` (`#0b0c0e`) < `bg-card` (`#141519`) < `bg-popover` (`#1e2026`) | Kiến trúc phân tầng Linear/Vercel: Card nâng sáng nhẹ hơn nền Canvas kèm viền hairline; chữ trắng dịu `#ededef` giảm chói mắt khi học đêm. |
| **Text** | `text-foreground` (`text-on-surface`), `text-muted-foreground` (`text-on-surface-variant`) | Nội dung chính & phụ (đạt ≥ 4.8:1 WCAG AA). |
| **Border & Input** | `border-border` (`oklch(0.88 0.005 260)` Light), `border-input` (`oklch(0.80 0.008 260)` Light / `oklch(0.32 0.01 260)` Dark) | Viền nghỉ dịu mắt đồng bộ với Card/Table; tăng nhấn khi hover (`hover:border-outline/70`) và focus (`focus-visible:border-primary`). |
| **Primary** | `bg-primary` (Cobalt Blue), `hover:bg-primary-hover`, `text-primary-foreground` | Tối đa **1 Primary CTA nổi bật** mỗi vùng nhìn (tránh CTA fatigue trên lưới thẻ). |
| **Warning (Quan trọng)** | `bg-warning` + `text-warning-foreground` *(nút nền đặc)*<br>`bg-warning/15` + **`text-warning-text`** *(text/icon cảnh báo nền nhạt)* | **Bắt buộc dùng `text-warning-text`** cho chữ/icon cảnh báo trên nền nhạt (Light: `oklch(0.45 0.14 65)` đạt **≥ 6.4:1 WCAG AAA**; Dark: `oklch(0.84 0.16 76)`). Không dùng `text-warning` trực tiếp trên nền sáng. |
| **Destructive / Status** | `destructive` (Đỏ trầm chữ trắng ở cả Light & Dark Mode), `success`, `info` | Đồng nhất nhận diện nút xóa/lỗi giữa Light & Dark Mode (`oklch(0.577 0.215 27.325)` Light / `oklch(0.56 0.2 25)` Dark + chữ trắng). |

---

## 2. Hệ thống Typography (Tối ưu Tiếng Việt — `Be Vietnam Pro`)

- **Sàn cỡ chữ tối thiểu (12px Floor):** Mọi văn bản, nhãn, badge, tiêu đề nhóm tiếng Việt **bắt buộc tối thiểu `12px` (`text-xs` / `text-caption`)** để tránh dính dấu tiếng Việt (`ậ, ễ, ữ, ộ`). Ngoại lệ duy nhất: bộ đếm số thuần (`Badge size="counter"` như `9+`).
- **6 Semantic Typography Utilities** (khai báo tại `frontend/src/app/globals.css`):

| Utility | Kích thước & Trọng số | Ứng dụng |
|---|---|---|
| `text-hero` | `clamp(2rem, 1.4rem + 2.2vw, 3.25rem)` • `700` • `lh 1.14` | Tiêu đề Hero trang chủ / Landing. |
| `text-page-title` | `1.75rem (28px)` • `700` • `lh 1.22` | Tiêu đề đầu trang (`PageHeader.Title`). |
| `text-section-title` | `1.25rem (20px)` • `600` • `lh 1.32` | Tiêu đề phân khu, bảng lớn. |
| `text-card-title` | `1rem (16px)` • `600` • `lh 1.38` | Tiêu đề trong Card / Modal nhỏ. |
| `text-body` | `0.9375rem (15px)` • `lh 1.65` | Nội dung đọc, mô tả, form (tối ưu đọc dài tiếng Việt). |
| `text-caption` | `0.75rem (12px)` • `lh 1.45` | Nhãn phụ, metadata, divider label, footer. |

---

## 3. Hệ thống Motion Engineering & Base UI Transitions

### 3.1. Bốn nguyên tắc cốt lõi
1. **Speed Beats Delight (Emil Kowalski / Linear):** Thao tác tần suất cao (chuyển tab, bộ lọc, hover màu) phải tức thì (`0–80ms`). Không bao giờ thêm delay làm cảm giác ứng dụng bị chậm.
2. **Interruptible CSS Transitions (Base UI):** Dùng CSS `transition` kết hợp `data-[starting-style]` & `data-[ending-style]` thay vì CSS `@keyframes` (`animate-in`/`animate-out`) để người dùng có thể ngắt mở/đóng giữa chừng mà không bị giật.
3. **Never Scale from 0 & Origin-Aware (Rauno Freiberg):** Overlay luôn vào từ `scale(0.95)` (không bao giờ từ `0`), và Popover/Select/Menu/Tooltip bắt buộc gắn `origin-[var(--transform-origin)]` để bung ra từ đúng nút kích hoạt.
4. **Asymmetric Exit & Ease-Out:** Tốc độ đóng (`140ms`) nhanh hơn tốc độ mở (`220–280ms`), dùng `ease-out` (`var(--ease-default)`) khi đóng để phản hồi ngay từ frame đầu tiên.

### 3.2. Motion Tokens (`frontend/src/app/globals.css`)

| Token | Giá trị | Ứng dụng |
|---|---|---|
| `--duration-instant` | `80ms` | Tab switch, hover color, filter toggle. |
| `--duration-fast` | `140ms` | Exit overlay, Tooltip, Popover, Select, Menu (`Button` dùng `200ms` + `active:scale-[0.98]` giữ nhịp morph M3). |
| `--duration-normal` | `220ms` | Dialog / AlertDialog enter, Toast enter, Accordion / Collapsible expand. |
| `--duration-slow` | `280ms` | Drawer / Mobile Sheet / Learn Side Panel. |
| `--ease-out-expo` | `cubic-bezier(0.05, 0.7, 0.1, 1)` | Chuyển động Enter (vào nhanh, dừng êm). |
| `--ease-default` | `cubic-bezier(0.2, 0, 0, 1)` | Chuyển động Exit & micro-interaction chuẩn. |

### 3.3. Quy tắc bắt buộc cho Tailwind CSS v4 + Base UI v1.8
- **Thuộc tính CSS độc lập của Tailwind v4:** `scale-*` biên dịch sang `scale:` và `translate-*` biên dịch sang `translate:` (không nằm trong `transform:`). Do đó, **bắt buộc** khai báo `transition-[opacity,scale,translate,transform]` (hoặc `transition-[opacity,scale,transform]`) kèm `will-change-[opacity,scale,translate]` thay vì `transition-[opacity,transform]` để tránh giật/khựng khi thu nhỏ.
- **Thuộc tính trạng thái chuẩn Base UI:** Chỉ dùng `data-[starting-style]`, `data-[ending-style]`, `data-[checked]`, `data-[unchecked]`, `data-[pressed]`, `data-[indeterminate]`, `data-[open]`, `data-[closed]`, `--accordion-panel-height`, `--collapsible-panel-height`. **Cấm dùng** thuộc tính Radix cũ (`data-[state=...]`, `--radix-*`).
- **Accessibility:** Tôn trọng tuyệt đối `@media (prefers-reduced-motion: reduce)` (đã cấu hình toàn cục trong `frontend/src/app/globals.css`).

---

## 4. Chuẩn UI Primitives (`frontend/src/components/ui/`)

| Component | Chuẩn hiện hành | Lưu ý sử dụng |
|---|---|---|
| **`Button`** | Hình dáng mặc định **M3 Expressive Pill (`rounded-full`)** + hiệu ứng nhấn morph bo góc (`transition-all duration-[200ms] ease-m3-emphasized active:scale-[0.98]`). Thang Web LMS: `xs (32px)`, `sm (36px)`, **`md (40px, text-sm)` mặc định**, `lg (48px)`, `xl (56px)`. Variants: `filled`, `tonal`, `elevated`, `outlined`, `text`, `ghost`, `destructive`. | Truyền `expandedTouchTarget` nếu cần mở rộng vùng chạm trên mobile. Tránh lặp `variant="filled"` trên nhiều thẻ cùng hàng — ưu tiên `variant="tonal"`. |
| **`Card`** | Mặc định là thẻ tĩnh (**không** có hover shadow giả). | Chỉ truyền prop `interactive` cho thẻ bấm được (`CourseCard`) để bật hiệu ứng nâng nhẹ + đổi màu viền. Luôn đi kèm `focus-within:ring-2` cho thẻ bọc `<Link>`. |
| **`Badge`** | Default variant: `outlined`. Cỡ `sm` / `large` / `pill` tối thiểu `12px`. | Variant `success`, `warning`, `destructive` ở cỡ `sm`/`large`/`pill` dùng **Status Dot + Neutral Surface**; ở cỡ `dot`/`counter` dùng nền màu đặc gọn gàng. |
| **`Input` / `Select`** | Dùng `--input` dịu mắt, `hover:border-outline/70`, `focus-visible:border-primary`. | Ưu tiên `startAdornment` / `endAdornment` của `Input` thay vì tự bọc `div relative` bên ngoài. |
| **`Progress`** | `Progress.Linear` tối giản liền mạch 1 track (`rounded-full bg-muted`, fill `bg-primary`), 3 cỡ `sm (4px)`, `default (6px)`, `thick (8px)`, hỗ trợ indeterminate với `animate-progress-indeterminate`. | Không còn khe hở hay chấm tròn stop indicator kiểu M3; tôn trọng `prefers-reduced-motion`. |
| **`Skeleton`** | Dùng `.skeleton-shimmer` (GPU `translateX` sweep). | Tự động tắt animation khi `prefers-reduced-motion: reduce`. |
| **Overlays** | `Dialog`, `AlertDialog`, `Drawer`, `Popover`, `Select`, `Menu`, `Tooltip`, `Toast`, `NavigationMenu`, `Accordion`, `Collapsible`. | Toàn bộ đã chuẩn hóa Base UI native transitions + `origin-[var(--transform-origin)]`. |

---

## 5. Quy tắc Phòng ngừa Thoái lui (Governance Checklist)

Trước khi tạo hoặc sửa bất kỳ component UI nào trong `frontend/src/`:
1. Luôn kiểm tra `frontend/src/components/ui/` trước — không viết `<button>`, `<input>`, `<select>`, `<textarea>` thô khi primitive đã có sẵn.
2. Không tạo selector CSS wildcard toàn cục (như `[class*="suggestion"] !important`) — mọi override thư viện bên thứ ba (CopilotKit, CodeMirror) phải khóa chặt trong container scope riêng.
3. Không dùng `text-warning` trên nền nhạt (dùng `text-warning-text`); không dùng chữ `< 12px` cho nhãn tiếng Việt.
4. Chạy `pnpm run fix` và `pnpm run check` trong `frontend/` trước khi commit.
