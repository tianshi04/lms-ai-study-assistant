# 07. Kiến Trúc Xác Thực (AuthN) & Phân Quyền Hỗ Trợ Đa Tổ Chức (AuthZ & Direct ReBAC Matrix)

Tài liệu này mô tả chi tiết kiến trúc kỹ thuật Xác thực (Authentication) Stateless và Phân quyền theo mô hình **Tối Giản & Trực Tiếp (Static Role-Permission Matrix & Entity Method Check)**.

---

## 1. Tổng quan Kiến trúc Phân quyền 3 Lớp (3-Layer Security Model)

Hệ thống loại bỏ hoàn toàn các bảng cơ sở dữ liệu động lưu vai trò (`organization_roles`), đưa phân quyền về đúng **3 Lớp Thẩm định Bất khả Xâm phạm**:

1. **Layer 1 (API Method Policy & Auth Context Injection)**:
   * Mỗi ConnectRPC method trong `.proto` khai báo option `(auth.v1.policy)` (`AUTH_POLICY_PUBLIC`, `AUTH_POLICY_AUTHENTICATED`).
   * `AuthInterceptor` & `AuthPolicyRegistry` giải mã JWT token và nạp `CurrentUserContext` vào `contextvars`.
2. **Layer 2 (Database Query / SQL Scope Pushdown)**:
   * Đẩy điều kiện lọc tổ chức xuống tầng SQL query via `apply_organization_scope()` trong `backend/src/shared/infrastructure/scopes.py`: Super Admin thấy toàn bộ; người dùng đã đăng nhập thấy dữ liệu thuộc tổ chức nền tảng công khai (`partner_community`) **HOẶC** các tổ chức mà họ là thành viên `ACTIVE` (subquery `organization_members`); khách vãng lai chỉ thấy `partner_community`.
3. **Layer 3 (Domain Ownership & Centralized ReBAC Matrix)**:
   * Mã hóa cứng bảng vai trò và quyền trong code (`backend/src/shared/permissions.py`).
   * Thẩm định quyền qua các Guard functions `enforce_organization_permission`, `enforce_strict_organization_permission` (bắt buộc cho quản trị tổ chức & lời mời — không bypass `partner_community` hay `org_id` rỗng) và `enforce_course_ownership`.
   * **ABAC Paid Access (`AccessPolicyService.verify_paid_access`)**: Chỉ `USER_ROLE_ADMIN` được bypass toàn sàn; Giảng viên/Trợ giảng được bypass miễn phí khi là staff (`owner_id`, `co_instructor_ids`, `ta_ids`) của **đúng khóa học đó**; Thành viên `ACTIVE` mang vai trò `MEMBER` hoặc `OWNER` của một Tổ chức đối tác (không bị `SUSPENDED`, khác `partner_community`) và học viên giữ mã Enterprise Seat gắn với Tổ chức đó (`ORG_COURSES`) được mở khóa Paid Mode cho **các khóa học thuộc chính Tổ chức đó** (`course.organization_id == org_id` hoặc `course.issuer_partner_id == org_id`); giấy phép doanh nghiệp độc lập (`organization_id = None`, `ALL_COURSES`) mở khóa toàn sàn.
   * **Khóa Vòng đời Đối tác (`Partner.status == SUSPENDED`)**: Mọi quyền ghi cấp tổ chức (`MANAGE_MEMBERS`, `CREATE_COURSE`, `MANAGE_COURSES`) và thao tác tự quản trị đối tác (`UpdatePartner`, `RotatePartnerKeyPair`) đều bị từ chối đối với tài khoản không phải Super Admin khi Đối tác đang bị `SUSPENDED`.

---

## 2. Ma Trận Vai Trò & Quyền Tĩnh (Static ReBAC Matrices in `src/shared/permissions.py`)

### A. Phân quyền Tổ chức (Organization Level - `OrgRole` & `OrgPermission`)
- **Vai trò tĩnh (`OrgRole`)**: `OWNER`, `INSTRUCTOR`, `TA`, `MEMBER`.
- **Hành động (`OrgPermission`)**: `MANAGE_MEMBERS` (`org:manage_members`), `CREATE_COURSE` (`org:create_course`), `MANAGE_COURSES` (`org:manage_courses`), `VIEW_ANALYTICS` (`org:view_analytics`).
- **Bảng Ma trận Role-Permission (`ROLE_PERMISSIONS`)**:
  - `OWNER`: Toàn quyền (`MANAGE_MEMBERS`, `CREATE_COURSE`, `MANAGE_COURSES`, `VIEW_ANALYTICS`) và truy cập Paid Mode trên các khóa học của Tổ chức.
  - `INSTRUCTOR`: Có quyền `CREATE_COURSE`, `VIEW_ANALYTICS` và truy cập Studio Giảng dạy.
  - `TA`: Chỉ giữ tương thích đọc cho dữ liệu cũ (`set()`); không cho phép thêm/mời mới ở cấp Tổ chức — Trợ giảng được phân công ở cấp từng Khóa học (`CourseRole.TA`).
  - `MEMBER`: Không có quyền quản trị/tạo khóa học hay vào Studio (`set()`); được mở khóa Paid Mode (làm bài tính điểm và nhận chứng chỉ) cho toàn bộ khóa học do chính Tổ chức đó tạo/phát hành (tương đương suất học `ORG_COURSES` của Tổ chức) và xem danh sách thành viên.

### B. Phân quyền Khóa học (Course Level - `CourseRole` & `CoursePermission`)
- **Vai trò tĩnh (`CourseRole`)**: `OWNER`, `CO_INSTRUCTOR`, `TA`.
- **Hành động (`CoursePermission`)**: `EDIT_DETAILS`, `MANAGE_CURRICULUM`, `SUBMIT_LAUNCH`, `DELETE_COURSE`, `MANAGE_COLLABORATORS`, `GRADE_ASSESSMENTS`.
- **Bảng Ma trận Role-Permission (`COURSE_ROLE_PERMISSIONS`)**:
  - `OWNER`: Toàn quyền trên khóa học.
  - `CO_INSTRUCTOR`: Quyền `EDIT_DETAILS`, `MANAGE_CURRICULUM`, `SUBMIT_LAUNCH`, `MANAGE_COLLABORATORS`, `GRADE_ASSESSMENTS`.
  - `TA`: Quyền `MANAGE_CURRICULUM`, `GRADE_ASSESSMENTS`.

---

## 3. Thẩm định Quyền Hạn trên Domain Entity & Guard Functions

### A. Guard Thẩm định Quyền Khóa học (`enforce_course_ownership`)
Mọi logic thẩm định quyền sở hữu, vai trò (`OWNER`, `CO_INSTRUCTOR`, `TA`), và trạng thái khóa học được thẩm định tập trung trong `enforce_course_ownership` (`backend/src/shared/permissions.py`), kết hợp hàm kiểm tra trạng thái trên Domain Entity (`course.can_edit`):

```python
class Course(Entity):
    def can_edit(
        self,
        user: Any,
        allow_read_only_pending: bool = False,
    ) -> bool:
        if not user or not getattr(user, "id", None):
            return False
        role = getattr(user, "role", "").upper()
        if "ADMIN" in role or role in ("USER_ROLE_ADMIN", "3"):
            return True
        if not allow_read_only_pending and self.status == CourseStatus.PENDING_REVIEW:
            return False
        return bool(
            (self.owner_id and user.id == self.owner_id)
            or (self.co_instructor_ids and user.id in self.co_instructor_ids)
            or (self.ta_ids and user.id in self.ta_ids)
        )
```

---

## 4. Cấu trúc Đối tượng Security Context (`CurrentUserContext`)

Thông tin định danh của User khi đăng nhập thành công được lưu trong `CurrentUserContext` (`backend/src/shared/auth.py`) thông qua `contextvars` per-request:

```python
@dataclass
class CurrentUserContext:
    id: str  # User ID (sub)
    email: str = ""  # User Email
    full_name: str = ""  # User Full Name
    role: str = ""  # System Role (e.g. USER_ROLE_ADMIN, USER_ROLE_INSTRUCTOR, USER_ROLE_LEARNER)
```

---

## 6. Kiến Trúc Xác Thực Đa Kênh (Email OTP + Google OAuth2 + Mật khẩu)

Hệ thống triển khai cơ chế xác thực 3 kênh linh hoạt và an toàn cao: **Đăng ký & Đặt lại mật khẩu qua Email OTP (Redis Fail-Closed)**, **Google OAuth2**, và **Đăng nhập Email/Mật khẩu truyền thống**:

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant FE as Frontend (Next.js)
    participant BE as Backend (FastAPI)
    participant RD as Redis (IOtpStore)
    participant OB as Email Outbox Worker
    participant GG as Google OAuth

    Note over User, OB: LUỒNG 1: ĐĂNG KÝ / QUÊN MẬT KHẨU QUA EMAIL OTP
    User->>FE: Nhập Email & chọn Gửi mã xác thực OTP
    FE->>BE: SendEmailOtp(email, REGISTER | RESET_PASSWORD)
    BE->>RD: Kiểm tra cooldown 60s & rate-limit 3 lần/15p (fail-closed)
    BE->>RD: Lưu HMAC-SHA256 digest OTP (TTL 10p, tối đa 5 lần thử)
    BE->>OB: Phát EmailOtpRequestedDomainEvent -> enqueue vào email_outbox
    BE-->>FE: Trả thông báo trung lập (anti-enumeration cho RESET_PASSWORD)
    User->>FE: Nhập OTP 6 chữ số (/auth/register hoặc /auth/forgot-password)
    FE->>BE: VerifyEmailOtp(email, otp_code, purpose)
    BE->>RD: Kiểm tra & xóa OTP đơn kỳ ngay khi khớp
    BE-->>FE: Cấp JWT tạm thời (email_temp_registration / password_reset_temp) có jti riêng
    User->>FE: Nhập mật khẩu mới
    FE->>BE: CompleteEmailRegistration | CompleteResetPassword(temp_token, password)
    BE->>RD: Tiêu thụ đơn kỳ jti (SET NX) & lưu DB (giữ google_id = NULL với Email OTP)
    BE-->>FE: JWT Access/Refresh Token

    Note over User, GG: LUỒNG 2: GOOGLE OAUTH2 (login / register / reset dùng chung 1 callback)
    User->>FE: Bấm nút Google (intent = login | register | reset)
    FE->>FE: Sinh state + nonce, lưu vào sessionStorage (TTL 10 phút, dùng 1 lần)
    FE->>GG: Redirect tới /o/oauth2/v2/auth (state, nonce, redirect_uri)
    GG-->>User: Xác thực tài khoản Gmail & đồng ý cấp quyền
    GG-->>FE: Redirect về /auth/google/callback?code&state
    FE->>BE: GoogleLogin | GoogleRegisterVerify | GoogleResetPasswordVerify(code, nonce, redirect_uri)
    BE-->>FE: JWT cookie hoặc temp_token (có jti đơn kỳ)
```

### A. Lý Do Kỹ Thuật & Ràng Buộc Bảo Mật (OTP & Google Security Invariants)
1. **Cách ly tuyệt đối Token Tạm (Strict Token-Type Isolation & Single-Use `jti`)**:
   - Token từ Email OTP đăng ký mang `type = "email_temp_registration"` và `google_id = None`; Google đăng ký mang `"google_temp_registration"`; đặt lại mật khẩu mang `"password_reset_temp"`.
   - Mọi `temp_token` đều gắn `jti` duy nhất được tiêu thụ nguyên tử trong Redis (`SET ... NX EX`), ngăn chặn replay token lần thứ 2.
2. **Bảo mật Email OTP Fail-Closed (`RedisOtpStore`)**:
   - Mã OTP 6 số chỉ lưu dưới dạng HMAC-SHA256 digest (không lưu plaintext), giới hạn gửi lại sau 60 giây, tối đa 3 lần gửi trong 15 phút và tự hủy OTP sau 5 lần nhập sai liên tiếp.
   - Nếu Redis gặp sự cố, `RedisOtpStore` **từ chối phục vụ (fail-closed)** thay vì cho qua.
   - Luồng `RESET_PASSWORD` áp dụng **anti-enumeration** (trả phản hồi đồng nhất ngay cả khi email chưa tồn tại).
3. **Đa tầng Giới hạn Tần suất (Edge `otp_zone` & `auth_zone`)**:
   - Caddy chặn biên riêng cho `SendEmailOtp` và `VerifyEmailOtp` ở ngưỡng `otp_zone` (5 requests / phút / IP) bên cạnh `auth_zone` (20 req/phút/IP).
4. **Cơ chế Dự phòng Sự cố & Đồng bộ Ảnh Đại diện (`UserMenu`)**:
   - Mọi tài khoản qua Google Register hoặc Email OTP đều có `password_hash` PBKDF2-SHA256 độc lập để đăng nhập bình thường kể cả khi Google OAuth gián đoạn; ảnh đại diện Google (`picture` claim) hoặc DiceBear được lưu PostgreSQL và đồng bộ qua JWT `avatar_url`.

### A.1. Các Ràng Buộc Bảo Mật Của Luồng Google (Security Invariants)
| Ràng buộc | Lý do |
| :--- | :--- |
| **Không có đường mock/bypass ở bất kỳ môi trường nào** (không token `mock_google_*`, không nonce `"mock"`, không `window.prompt`). Chưa cấu hình `GOOGLE_CLIENT_ID/SECRET` thì Google login bị từ chối (fail-closed). | Biến `ENV` mặc định là `development`, nên cổng mock "chỉ dev" thực tế mở trên mọi deploy thiếu cấu hình. Test dùng fake provider/monkeypatch, không dùng backdoor trong code chạy thật. |
| **`state` + `nonce`** sinh bằng Web Crypto, lưu trong `sessionStorage`, dùng 1 lần, hết hạn sau 10 phút; callback fail-closed. Backend so khớp nonce bằng `hmac.compare_digest` khi client gửi nonce. | Chống CSRF đăng nhập và replay ID token. Không dùng cookie JS (tránh cookie tossing) và không có fallback `Math.random`. |
| **`redirect_uri` phải là `<origin được allow-list>/auth/google/callback`** (không query/fragment); Backend tự validate trước khi gửi kèm client secret. | Ngăn client chọn `redirect_uri` tuỳ ý khi Backend giữ `GOOGLE_CLIENT_SECRET`. Origin phải khớp `CORS_ORIGINS`/`FRONTEND_URL`/Vercel; URI cũng phải được đăng ký trong Google Cloud Console. |
| **Dung sai lệch đồng hồ (`GOOGLE_CLOCK_SKEW_SECONDS = 10`)** khi gọi `id_token.verify_oauth2_token` | Tuân thủ chuẩn RFC 7519 (Mục 4.1.4 & 4.1.5), triệt tiêu lỗi `Token used too early` khi đồng hồ giữa máy chủ VPS và Google lệch nhau vài giây. |
| **Redirect sau đăng nhập đi qua `sanitizeRedirectPath`** (cùng origin, chặn `//`, `\`, ký tự điều khiển). | Chặn open redirect kiểu `/\evil.com`. |
| **`decodeJwtPayload` ở `proxy.ts` chỉ là gợi ý UI** (không verify chữ ký, bỏ qua token hết hạn). Backend là nơi duy nhất thực thi phân quyền. | Khoá HS256 chỉ có ở Backend; muốn verify ở Edge cần chuyển sang RS256/JWKS (hướng phát triển). |

### B. Danh Mục Công Nghệ & Thư Viện Sử Dụng (Technology Stack)
- **Frontend Stack**:
  - `Next.js 16` (React 19, Turbopack, Server Actions trong `src/app/auth/actions.ts`).
  - `Google Identity Services (GSI)` (One Tap, ID token) & OAuth2 Authorization Code Flow qua redirect (state + nonce) (`https://accounts.google.com/o/oauth2/v2/auth`, helper `src/lib/google_oauth.ts`).
  - `@connectrpc/connect-web` giao tiếp RPC bất đồng bộ với Backend.
  - `AuthProvider` React Context quản lý Client Auth State & đồng bộ Avatar.
- **Backend Stack**:
  - `FastAPI` 0.115+ (Async I/O cho mọi tác vụ).
  - `ConnectRPC / gRPC` Service (`IdentityService`).
  - `Mã hóa Mật khẩu & Validation`: PBKDF2 HMAC SHA-256 (`hash_password` / `verify_password`). Thẩm định trung tâm `validate_password` (tối thiểu 6 ký tự, 1 hoa, 1 số).
  - `Mã hóa Session`: PyJWT mã hóa JWT Access Token (TTL 60m) & Refresh Token (TTL 7d) có chứa custom claim `avatar_url`.
  - `Multi-layer Rate Limiting`:
    - *Tầng Hạ tầng (Edge Limiter)*: Caddy tích hợp `mholt/caddy-ratelimit` giới hạn theo IP (Auth 20 req/phút, AI 30 req/phút, API 150 req/phút).
    - *Tầng Ứng dụng (Login Rate Limiter)*: Khóa đăng nhập tạm thời 15 phút khi sai quá 5 lần qua Redis sliding window counter (`check_login_rate_limit`).
- **Cơ sở dữ liệu (Database Stack)**:
  - `PostgreSQL` + `SQLAlchemy 2.0 Async`.
  - `Alembic Migration`: `f89a1029c001_add_google_id_to_users.py` quản lý cột `google_id` (Unique, Indexed).

---

## 7. Quy Tắc Thẩm Định Nghiệp Vụ Theo Đối Tượng

| Đối Tượng Nghiệp Vụ | Cơ Chế Thẩm Định | Chi Tiết Quy Tắc |
| :--- | :--- | :--- |
| **Chỉnh sửa / Quản lý Khóa học** | `enforce_course_ownership(course, user)` | Admin hệ thống HOẶC (`OWNER`, `CO_INSTRUCTOR`, `TA`). Khóa học ở trạng thái `PENDING_REVIEW` sẽ ở chế độ Chỉ đọc đối với Giảng viên. |
| **Đăng ký Công khai (`Register`)** | Ép cứng `UserRole.LEARNER` | Mọi yêu cầu truyền vai trò khác (`INSTRUCTOR`, `ADMIN`) đều bị bỏ qua và ép về `LEARNER`. Không tự động gán Enterprise Seat qua `allowed_domains` khi email chưa xác minh OTP/OAuth2. |
| **Quản lý Thành viên Tổ chức** | `enforce_strict_organization_permission(session, user, org_id, OrgPermission.MANAGE_MEMBERS)` | Đòi hỏi vai trò `OWNER` của Tổ chức (hoặc Super Admin); không bypass với `partner_community`. Chỉ chấp nhận `OrgRole` hợp lệ; chỉ Super Admin mới được gán trực tiếp `OWNER`. |
| **Cấu hình `Partner.allowed_domains`** | `_validate_and_normalize_allowed_domains()` | Chặn các tên miền email công cộng (`PUBLIC_EMAIL_DOMAINS` như `gmail.com`, `outlook.com`, ...) và cấm trùng lặp tên miền giữa các Đối tác. |
| **Tạo Khóa học cho Tổ chức** | `enforce_organization_permission(session, user, org_id, OrgPermission.CREATE_COURSE)` | Đòi hỏi vai trò `OWNER` hoặc `INSTRUCTOR` của Tổ chức (và Đối tác không bị `SUSPENDED`). `TA` và `MEMBER` không có quyền tạo khóa học mới. |
| **Phê duyệt / Từ chối Khóa học** | `SUPER_ADMIN` HOẶC `enforce_strict_organization_permission(..., OrgPermission.MANAGE_COURSES)` | Super Admin duyệt toàn sàn; `ORG_OWNER` duyệt/từ chối khóa học thuộc tổ chức mình (`course.issuer_partner_id == org.id` hoặc `course.organization_id == org.id`, không áp dụng với `partner_community`). |
| **Quản lý / Thu hồi Enterprise Seats** | `SUPER_ADMIN` HOẶC `enforce_strict_organization_permission(..., OrgPermission.MANAGE_MEMBERS)` | Super Admin tạo/quản lý toàn sàn; `ORG_OWNER` xem & thu hồi suất học gắn với tổ chức mình (chặn thu hồi nếu `max_progress >= 20%` trong 30 ngày đầu trên toàn bộ khóa đã ghi danh). |
| **Duyệt Đơn Giảng viên** | `_is_admin(user)` | Chỉ Quản trị viên hệ thống (`USER_ROLE_ADMIN`). |
| **Duyệt Hỗ trợ Tài chính** | `_is_admin(user)` HOẶC `owner_id` / `co_instructor_ids` của khóa học | Super Admin duyệt toàn sàn tại `/admin/reviews/billing?tab=financial-aid`; Giảng viên sở hữu duyệt đơn thuộc khóa mình tại `/studio/billing?tab=financial-aid`. |
| **Thu hồi Chứng chỉ** | `_is_admin(user)` | Chỉ Quản trị viên hệ thống (`USER_ROLE_ADMIN`) tại `/admin/certificates` (tự động thu hồi liên đới Chứng chỉ Chuyên ngành phụ thuộc). |
| **Kiểm duyệt Diễn đàn** | `_can_moderate(user)` | Quản trị viên hệ thống HOẶC Giảng viên / Trợ giảng phụ trách khóa học. |
| **Gửi Lời mời Thành viên Tổ chức** | `enforce_strict_organization_permission(session, user, org_id, OrgPermission.MANAGE_MEMBERS)` | Owner của Tổ chức hoặc Super Admin (Nghiêm cấm mời vai trò `ORG_OWNER` và từ chối `InvitationType.UNSPECIFIED`). |
| **Gửi Lời mời Giảng viên Khóa học** | `SQLAlchemyCatalogRepository.get_course_detail(target_id)` | Owner/Co-Instructor của Khóa học hoặc Admin (Nghiêm cấm mời vai trò `COURSE_OWNER`). |
| **Gửi Lời mời Suất học Enterprise** | `SUPER_ADMIN` HOẶC `enforce_strict_organization_permission(..., OrgPermission.MANAGE_MEMBERS)` | Super Admin toàn sàn HOẶC `ORG_OWNER` đối với gói giấy phép thuộc tổ chức mình (`license.organization_id == org.id`). |
| **Phản hồi Lời mời (Respond)** | Match `invitee_email == current_user.email` | Người dùng được mời có email khớp chính xác với tài khoản đang đăng nhập. |

---

## 8. Kiến Trúc Bảo Mật & Mã Hóa Token Lời Mời (Invitation Cryptographic Architecture)

### A. Quy trình Băm Mã Token SHA-256 (SHA-256 Token Digest Flow)
1. **Khởi tạo Token Tạm (In-Memory Token Generation)**: Khi tạo lời mời, backend khởi tạo ngẫu nhiên chuỗi token `inv_tok_<uuid4_hex>` (32 bytes entropy). Chuỗi raw token này chỉ được gửi 1 lần duy nhất trong phản hồi JSON về cho Client/Email.
2. **Lưu trữ Chuỗi Băm Hex SHA-256 (Database Saltless Hashing)**:
   ```python
   def hash_invitation_token(raw_token: str) -> str:
       return hashlib.sha256(raw_token.strip().encode("utf-8")).hexdigest()
   ```
   Cơ sở dữ liệu lưu chuỗi băm 64 ký tự `token_hash`. Khi người dùng truy cập link `https://<domain>/invitations/<token>`, backend thực hiện băm token nhận được và tìm kiếm theo chỉ mục SQL indexed: `SELECT * FROM invitations WHERE token_hash = :hash`.
3. **Bảo vệ Đơn kỳ & Tự động Hết hạn (Single-Use & Automatic Expiration)**:
   - Mọi thao tác kiểm tra token (`GetInvitationByToken`, `RespondToInvitation`) tự động so sánh mốc thời gian UTC `datetime.now(timezone.utc) > exp_dt`. Nếu quá 7 ngày kể từ ngày khởi tạo, trạng thái chuyển thành `EXPIRED`.
   - Lời mời chỉ chấp nhận phản hồi khi ở trạng thái `PENDING`. Sau khi `ACCEPT` hoặc `DECLINE`, trạng thái được cập nhật nguyên tử, ngăn chặn việc sử dụng lại token.



