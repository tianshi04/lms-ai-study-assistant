# 03. ĐẶC TẢ CHI TIẾT CÁC CHỨC NĂNG NGHIỆP VỤ (COURSERA-STYLE PLATFORM)

Tài liệu này đặc tả chi tiết và chuyên sâu các yêu cầu chức năng cho từng tác nhân (Super Admin, Giảng viên & Trợ giảng, Học viên) trên **Hệ thống Quản lý Học tập Chuẩn Coursera (Coursera-style LMS)**. Đây là cơ sở để thiết kế giao diện (UI/UX) và lập trình các luồng xử lý Backend/Frontend.

---

## 1. VAI TRÒ: SUPER ADMIN (QUẢN TRỊ NỀN TẢNG)

### 1.1. Quản lý tài khoản, Suất học Doanh nghiệp & Duyệt Hỗ trợ Tài chính
* **Thêm mới & Phân quyền:** Admin tạo tài khoản hoặc import danh sách hàng loạt (`.xlsx`, `.csv`). Phân quyền các vai trò: `Learner`, `Instructor`, `TA (Teaching Assistant)`, `Organization Admin`.
* **Mã hóa Mật khẩu, Declarative Auth Policy & Xác thực Token:**
  * Mật khẩu được mã hóa băm PBKDF2-HMAC-SHA256 (100k iterations + salt ngẫu nhiên), tự động tạo avatar SVG ngẫu nhiên từ DiceBear API và hỗ trợ quy trình Refresh Token rotation (`BR_AUTH_002`).
  * **Chính sách Phân quyền Declarative ở Tầng Contract (Protobuf Custom Options):** Toàn bộ các API ConnectRPC được gán nhãn chính sách bảo mật qua option `(auth.v1.policy)` trực tiếp trong hợp đồng `.proto`. `AuthPolicyRegistry` tự động quét descriptors khi khởi chạy server (Eager Pre-initialization) và phân lớp bảo mật 3 tầng (`BR_AUTH_001`): Tầng 1 (RPC Method Policy), Tầng 2 (ABAC Paid Access), Tầng 3 (Domain Resource Ownership).
* **Quản lý Suất học Doanh nghiệp (Enterprise License):**
  * Tạo gói suất học cho tổ chức (ví dụ: cấp 500 seats cho Trường Đại học X hoặc Công ty Y), chuẩn hóa toàn bộ mã key chữ hoa (`.strip().upper()`).
  * Quản lý mã kích hoạt (Enterprise Key), kiểm tra trạng thái hoạt động (`is_active`), trạng thái tổ chức (`Partner.status != SUSPENDED`), và theo dõi số lượng seat đã kích hoạt (`used_seats / total_seats`). Thao tác kích hoạt và thu hồi suất học bắt buộc thực hiện qua câu lệnh DB Atomic Update (`UPDATE enterprise_keys SET used_seats = used_seats + 1 ...`) để tránh Race Condition (`BR_ACCESS_002`, `BR_ACCESS_003`). Hỗ trợ kích hoạt lặp lại an toàn (Idempotent), tự động hoàn quỹ `used_seats` trên mã cũ khi đổi mã qua lời mời, và áp dụng ràng buộc tối đa 1 mã Enterprise active per tài khoản.
* **Xét duyệt Hỗ trợ Tài chính (Financial Aid Review):** Super Admin (toàn sàn) hoặc Giảng viên sở hữu / đồng giảng dạy khóa học (`owner_id`, `co_instructor_ids`) duyệt hoặc từ chối các đơn xin học bổng (khóa học `PUBLISHED`, bài luận >= 150 từ và >= 40 từ phân biệt, tối đa 3 đơn `PENDING` đồng thời). Nếu quá 15 ngày kể từ `created_at` chưa có thao tác thủ công, hệ thống tự động chuyển trạng thái đơn sang `AUTO_APPROVED` với thời hạn hiệu lực **180 ngày**; đơn bị từ chối áp dụng cooldown **14 ngày** trước khi nộp lại (`BR_FAID_001`, `BR_FAID_002`).
* **Khóa/Kích hoạt tài khoản:** Tạm khóa tài khoản vi phạm điều khoản. Thu hồi tức thì phiên làm việc (Session) của tài khoản bị khóa.

### 1.2. Giám sát hệ thống & API LLM (System & LLM Monitoring Dashboard)
* **Thống kê thời gian thực:** Số lượng người dùng trực tuyến (Active Learners), số lượng khóa học hiện hành, tổng dung lượng video/tài liệu.
* **Giám sát API LLM:** Thống kê số lượng Token tiêu thụ (Prompt Tokens, Completion Tokens), chi phí ước tính (USD), và tỷ lệ lỗi API theo ngày/tháng.
* **Báo cáo tài nguyên:** Tải CPU, RAM, lưu lượng mạng của hệ thống web server, Auto-Grader sandbox server và Vector Database.

### 1.3. Cấu hình kỹ thuật hệ thống (System Configurations)
* **Cấu hình API LLM:** Giao diện nhập và kiểm tra (Test Connection) API Key cho Gemini LLM. Cấu hình model mặc định (`google/gemini-3.6-flash`).
* **Cài đặt tham số LLM:** Cấu hình `Temperature` (mặc định `0.2` để đảm bảo độ chính xác học thuật), `Max Output Tokens`, `Top-P`, `Top-K`.
* **Cấu hình Vector DB & Cloud Storage:** Địa chỉ kết nối Vector Database (Index Name, API Key) và Cloud Storage cho video/phụ đề.

### 1.4. Quản lý chất lượng, Thống kê toàn sàn & Báo cáo vi phạm (Admin Dashboard, Quality Control & Abuse Management)
* **Kiến trúc Phân rã Theo Bounded Context (DDD-Segregated Admin RPCs):** Toàn bộ số liệu tổng quan và bảng quản trị trên `/admin` được phân quyền `SUPER_ADMIN` và truy vấn song song theo đúng ranh giới miền nghiệp vụ (không gom về một God Service):
  * `IdentityService.GetAdminIdentityStats` (`proto/identity/v1/identity.proto`): Tổng số người dùng phân loại theo vai trò và số đơn đăng ký giảng viên chờ duyệt.
  * `CatalogService.GetAdminCatalogStats`, `ListAdminCourseMetrics`, `AcknowledgeLowReview` (`proto/catalog/v1/catalog.proto`): Thống kê khóa học theo trạng thái, số danh mục, điểm hài lòng trung bình & phân bổ CSAT (1–5 sao), bảng chất lượng & hiệu quả từng khóa học (phân trang, tìm kiếm, lọc `CourseStatus`, xếp theo doanh thu giảm dần), và hàng đợi đánh giá thấp (1–2 sao) kèm thao tác đánh dấu đã xem xét (tự động xuất hiện lại nếu học viên chỉnh sửa đánh giá).
  * `LearningService.GetAdminLearningStats` (`proto/learning/v1/learning.proto`): Tổng lượt ghi danh và tỷ lệ hoàn thành khóa học toàn sàn.
  * `PaymentService.GetAdminPaymentStats` (`proto/payment/v1/payment.proto`): Tổng doanh thu đã thanh toán (tránh đếm trùng đơn VNPay khóa học lẻ với bản ghi `course_purchases`), số lượt mua khóa lẻ và số gói Coursera Plus đang hiệu lực.
  * `CertificateService.GetAdminCertificateStats`, `ListAdminCertificates` (`proto/certificate/v1/certificate.proto`): Số chứng chỉ đã cấp/đã thu hồi, số đơn hỗ trợ tài chính đã duyệt/chờ duyệt, và bảng tra cứu chứng chỉ phân trang hỗ trợ thu hồi trực tiếp (`RevokeCertificate`).
  * `AssessmentService.ListAdminAssessmentAlerts` (`proto/assessment/v1/assessment.proto`): Hàng đợi cảnh báo khiếu nại điểm (`GRADE_APPEAL`), báo cáo lượt chấm chéo (`REPORTED_PEER_REVIEW`) và chấm điểm lệch bất thường (`OUTLIER_PEER_REVIEW`).
  * `PartnerService.ListPartners` (`proto/partner/v1/partner.proto`): Số lượng tổ chức trên thanh điều hướng nhanh.
* **Giám sát chỉ số CSAT:** Tổng hợp điểm số hài lòng trung bình (1-5 sao) và tỷ lệ hoàn thành (Completion Rate) của từng khóa học.
* **Quản lý Báo cáo vi phạm (Abuse Queue):**
  * Tiếp nhận các báo cáo từ học viên về nội dung bài giảng bị lỗi/phản cảm hoặc gian lận điểm số.
  * *Hành động:* Đánh dấu đã xem xét đánh giá thấp (`AcknowledgeLowReview`), gửi nhắc nhở Giảng viên, ẩn tạm thời bài học (chuyển về trạng thái Nháp) hoặc thu hồi chứng chỉ vi phạm (`RevokeCertificate`).

### 1.5. Quản lý B2B Tổ chức Phát hành & Cấp phát Mã Enterprise License (Partner Organization Management)
* **Khởi tạo & Cấu hình B2B Partner:** Super Admin khởi tạo hồ sơ Tổ chức (`CreatePartner`), cấu hình Tên miền được ủy quyền (`allowed_domains`), Logo, Banner và thông tin chữ ký mặc định.
* **Cấu hình Mã Suất học Enterprise Key & Phạm vi Mở khóa (Enterprise Key Scope Configuration):**
  * Super Admin khởi tạo mã Enterprise Key (`CreateEnterpriseSeat`) với hạn mức suất (`total_seats`), liên kết Tổ chức (`organization_id`, tùy chọn) và Phạm vi mở khóa (`scope_type`):
    * **`ORG_COURSES`** *(mặc định khi liên kết với một Tổ chức)*: Chỉ mở khóa Paid Mode (làm bài tính điểm và nhận chứng chỉ) cho các khóa học do chính Tổ chức đó tạo hoặc phát hành (`course.organization_id == org_id` hoặc `course.issuer_partner_id == org_id`) — tương đương đặc quyền học tập của vai trò `MEMBER` thuộc tổ chức.
    * **`ALL_COURSES`** *(mặc định cho giấy phép độc lập không gắn Tổ chức)*: Cho phép người sở hữu mã truy cập trọn vẹn Paid Mode ở 100% các khóa học trên hệ thống.
    * **`CURATED_COURSES`**: Chỉ định danh sách mã khóa học cụ thể (`allowed_course_ids = [...]`). Người sở hữu mã chỉ được hưởng Paid Mode khi tham gia đúng các khóa học thuộc danh mục này.
* **RPC Services (`PartnerService`):** Đã mở đầy đủ 6 API RPC: `CreatePartner`, `UpdatePartner`, `GetPartner`, `ListPartners`, `DeletePartner`, `RotatePartnerKeyPair`.
* **Phân quyền Self-Service cho Organization Admin:** Cho phép tài khoản `Organization Admin` tự chỉnh sửa hồ sơ thương hiệu, ảnh chữ ký đại diện và người ký của chính tổ chức mình qua `UpdatePartner`, cũng như chủ động gọi `RotatePartnerKeyPair` để sinh cặp khóa RSA-2048 mới và nhận về duy nhất `public_key_pem` (`BR_PARTNER_001`, `BR_PARTNER_002`).


* **Xuất File Xác thực Tĩnh Tên miền (`openbadges-issuer.json`):** Hệ thống tự động sinh và cung cấp nút bấm tải file JSON tĩnh `Profile` theo chuẩn Open Badges 3.0 (`/org/[slug]/settings`) để Tổ chức upload lên thư mục công khai `https://<domain>/.well-known/openbadges-issuer.json`, minh chứng quyền ủy quyền ký số mà không cần lập trình máy chủ (`BR_PARTNER_002`).

### 1.6. Quy trình Đăng ký & Xét duyệt Giảng viên Cá nhân (Individual Instructor Application & Approval Workflow)
* **Khái niệm & Luồng Nghiệp vụ:** Cá nhân có tài khoản `Learner` tự do có thể gửi Đơn xin nâng cấp vai trò Giảng viên mà không cần một Trường Đại học hoặc Doanh nghiệp nào add trước vào hệ thống.
* **Cấu trúc Dữ liệu Đơn Đăng ký (`InstructorApplication`):**
  * `id`: Chuỗi UUID định danh đơn.
  * `user_id`: Định danh học viên nộp đơn.
  * `full_name`, `email`: Thông tin cá nhân của người nộp.
  * `title`: Chức danh khoa học / chuyên môn mong muốn hiển thị (VD: *Senior Data Scientist*).
  * `bio`: Bài viết tiểu sử năng lực và kinh nghiệm giảng dạy.
  * `linkedin_url`, `portfolio_url`: Đường dẫn trang cá nhân hoặc sản phẩm đã thực hiện.
  * `cv_file_url`: File CV hồ sơ năng lực (.pdf).
  * `sample_video_url`: Link video giảng thử demo (1-3 phút).
  * `status`: Trạng thái đơn (`APPLICATION_STATUS_PENDING`, `APPLICATION_STATUS_APPROVED`, `APPLICATION_STATUS_REJECTED`).
  * `rejection_reason`: Lý do từ chối nếu đơn bị Reject.
  * `created_at`, `reviewed_at`: Thời gian nộp và thời gian xử lý.
* **RPC Services (`IdentityService`):**
  1. `SubmitInstructorApplication(SubmitInstructorApplicationRequest) returns (SubmitInstructorApplicationResponse)`:
     * *Phân quyền:* `AUTH_POLICY_AUTHENTICATED` (Dành cho tài khoản `LEARNER`).
     * *Chức năng:* Ghi nhận đơn đăng ký mới vào cơ sở dữ liệu ở trạng thái `PENDING`.
  2. `ListInstructorApplications(ListInstructorApplicationsRequest) returns (ListInstructorApplicationsResponse)`:
     * *Phân quyền:* `AUTH_POLICY_AUTHENTICATED` (Chỉ dành cho `SUPER_ADMIN`).
     * *Chức năng:* Truy vấn danh sách các đơn đăng ký giảng viên cá nhân (hỗ trợ lọc theo `status`).
  3. `ReviewInstructorApplication(ReviewInstructorApplicationRequest) returns (ReviewInstructorApplicationResponse)`:
     * *Phân quyền:* `AUTH_POLICY_AUTHENTICATED` (Chỉ dành cho `SUPER_ADMIN`).
     * *Chức năng:* Chấp thuận (`APPROVED`) hoặc từ chối (`REJECTED`) đơn. Khi `APPROVED`, hệ thống nguyên tử nâng `user.role = USER_ROLE_INSTRUCTOR` và gán tài khoản vào Partner mặc định toàn sàn **`Coursera Project Network`** (`partner_id = "partner_community"`) để cấp quyền tạo bài giảng.


### 1.7. Luồng Đăng ký & Đăng nhập lai (Google OAuth2 & Mật khẩu Dự phòng)
* **Khái niệm & Luồng Nghiệp vụ:**
  - **Đăng ký linh hoạt 2 Phương thức**: Hệ thống hỗ trợ cả đăng ký Email/Mật khẩu truyền thống (RPC `Register`) và đăng ký nhanh qua Google OAuth2 (`GoogleRegisterVerify`).
  - **Ràng buộc Mật khẩu An toàn (`validate_password`)**: Tất cả các thao tác khởi tạo/đặt lại mật khẩu (`Register`, `CompleteGoogleRegistration`, `CompleteResetPassword`) đều phải vượt qua bộ thẩm định mật khẩu trung tâm: độ dài tối thiểu 6 ký tự, có ít nhất 1 chữ cái in hoa (`A-Z`) và 1 chữ số (`0-9`). Giao diện Frontend hiển thị các gợi ý yêu cầu mật khẩu thời gian thực (Real-time hints).
  - **Giới hạn Đăng nhập Thất bại (Login Rate Limiter)**: Chức năng Đăng nhập (`Login`) được bảo vệ bằng Redis Sliding Window Limiter. Nếu người dùng đăng nhập sai quá 5 lần trong 15 phút, tài khoản/IP sẽ bị khóa 15 phút và hiển thị đếm ngược thời gian chờ trên UI.
  - **Đăng ký qua Google (Step 1)**: Người dùng xác minh email chính chủ qua Google OAuth2 (`GoogleRegisterVerify`).
  - **Thiết lập Mật khẩu Dự phòng (Step 2)**: Ngay sau khi xác minh Google thành công, người dùng khởi tạo Mật khẩu dự phòng (`CompleteGoogleRegistration`). Điều này đảm bảo tài khoản trong DB luôn sở hữu `password_hash`, cho phép đăng nhập độc lập bất kỳ lúc nào ngay cả khi dịch vụ Google bị sự cố (Disaster Recovery).
  - **Đăng nhập 2 Chế độ (Dual Login Options)**: Hỗ trợ nút bấm **Google 1-click** (`GoogleLogin`) và ô nhập **Email & Mật khẩu** truyền thống (`Login`).
  - **Đồng bộ Ảnh đại diện (Google Avatar Synchronization)**: Tự động trích xuất ảnh đại diện chính chủ từ Google (`picture`), lưu trữ vào DB và đồng bộ lên toàn bộ giao diện Navbar Header (`UserMenu`) và Hồ sơ cá nhân.


### 1.8. Hệ thống Quản lý Lời mời Gia nhập (Invitation Management System)
* **Khái niệm & Phạm vi Nghiệp vụ:** Cung cấp cơ chế gửi lời mời qua Email để tuyển dụng/cấp quyền cho 3 đối tượng nghiệp vụ chính: Thành viên Tổ chức (`ORGANIZATION_MEMBER`), Giảng viên đồng hành Khóa học (`COURSE_CO_INSTRUCTOR`), và Suất học Doanh nghiệp (`ENTERPRISE_SEAT`).
* **Phân quyền Phân cấp Lời mời (Role-Based Invitation Restrictions):**
  * **Tổ chức (Organization)**: Org Owner gửi lời mời thành viên với vai trò `INSTRUCTOR`, `MEMBER`. Nghiêm cấm gửi lời mời cho vai trò `ORG_OWNER`.
  * **Khóa học (Course)**: Chủ sở hữu / Giảng viên khóa học gửi lời mời làm `CO_INSTRUCTOR`, `TA`... Nghiêm cấm gửi lời mời cho vai trò `COURSE_OWNER`.
  * **Suất học Doanh nghiệp (Enterprise Seat)**: Quản trị viên hệ thống (`SUPER_ADMIN`) hoặc Chủ sở hữu Tổ chức (`ORG_OWNER` đối với gói `EnterpriseLicense` thuộc tổ chức mình — `license.organization_id == org.id`) có quyền gửi lời mời kích hoạt Suất học Doanh nghiệp qua Email. Hệ thống tự động kiểm tra hạn mức `used_seats < total_seats` và ghi nhận tăng nguyên tử số suất đã dùng khi người nhận chấp nhận lời mời.
* **Mã hóa Token SHA-256 & Vòng đời Đơn kỳ (Single-Use Token Lifecycle):**
  * Token lời mời ngẫu nhiên (`inv_tok_<uuid>`) chỉ tồn tại tạm thời trên bộ nhớ và được gửi qua link. Trong Database chỉ lưu trữ chuỗi băm Hex SHA-256 của token (`token_hash`), chống lộ token khi bị rò rỉ cơ sở dữ liệu.
  * Lời mời có thời hạn mặc định 7 ngày (`DEFAULT_INVITATION_EXPIRATION_DAYS = 7`). Khi quá hạn, trạng thái tự động chuyển sang `EXPIRED`.
* **Luồng Trải nghiệm Người nhận chưa có tài khoản (Unregistered Invitee Onboarding):**
  * Người chưa có tài khoản bấm vào link lời mời `https://<domain>/invitations/<token>` sẽ được chuyển hướng tới trang chấp nhận công khai (`AUTH_POLICY_PUBLIC`).
  * Người dùng bấm nút **Đăng ký** sẽ tự động được điền sẵn Email và gắn kèm `invite_token`. Ngay sau khi đăng ký thành công, hệ thống tự động hoàn tất chấp nhận lời mời và cấp quyền ngay lập tức mà không cần người dùng thao tác lại.
  * Nếu đăng nhập sai email so với email trên lời mời, giao diện hiển thị cảnh báo đỏ yêu cầu chuyển đổi tài khoản.
* **Tự động Phát Thông báo Hệ thống In-App (In-App Invitation Notification Dispatching):**
  * Khi khởi tạo lời mời mới (`SendInvitation`), nếu email của người nhận trùng khớp với một tài khoản người dùng đã có sẵn trên hệ thống (`invitee_id`), hệ thống sẽ tự động gửi một thông báo danh mục `SYSTEM` trực tiếp tới tài khoản đó kèm đường dẫn liên kết `/invitations/{token}` để người dùng nhận được thông báo tức thì trên thanh điều hướng Header Navbar.

### 1.9. Quản lý & Rời Thành viên Tổ chức (Organization Member Management & Voluntary Leave)
* **Khái niệm & Phạm vi Nghiệp vụ:** Cung cấp cơ chế quản lý tư cách thành viên nội bộ của Tổ chức thông qua RPC `RemoveOrganizationMember`.
* **Kick Thành viên (Remove Member):**
  * Thao tác xóa thành viên khỏi Tổ chức do **Chủ sở hữu Tổ chức (`ORG_OWNER`)** hoặc **Super Admin** thực hiện tại giao diện `/org/[slug]/members`.
  * Ràng buộc bảo vệ: Nghiêm cấm Kick tài khoản có vai trò `ORG_OWNER` khác khỏi Tổ chức. Giảng viên (`INSTRUCTOR`) không có quyền Kick thành viên.
* **Tự nguyện Rời Tổ chức (Voluntary Self-Leave):**
  * Thành viên (`INSTRUCTOR` hoặc `MEMBER`) có quyền tự nguyện rút khỏi Tổ chức bất kỳ lúc nào (`user_id == current_user.id`).
  * Ràng buộc bảo vệ: Tài khoản `ORG_OWNER` duy nhất không thể tự rời Tổ chức khi chưa chuyển nhượng quyền sở hữu.

---

## 2. VAI TRÒ: GIẢNG VIÊN & TRỢ GIẢNG (INSTRUCTOR / TA)


### 2.1. Quản lý Cấu trúc Học tập Coursera & Hồ sơ Chữ ký (Specialization, Course & Instructor Profile)
* **Quản lý Hồ sơ & Chữ ký tay Điện tử (Instructor Profile & Signature V2):** Giảng viên chủ động cập nhật Chức danh khoa học (`title` - VD: *Professor of Computer Science, Stanford University*) và tải lên ảnh Chữ ký tay điện tử (`signature_image_url`) thông qua RPC `UpdateInstructorProfile`. Chữ ký này sẽ được nhúng tự động lên các chứng chỉ Verified Certificate do giảng viên đó phụ trách (`BR_CERT_002`).
* **Quản lý & Thiết lập Chuỗi Chuyên ngành (Specialization Lifecycle & Track Management):**
  * *Giao diện Quản lý Phân tầng:* Tab chuyên biệt *"Chuyên ngành (Specializations)"* ngay trên trang Quản lý Khóa học Giảng dạy (`/studio/courses`), cho phép chuyển đổi mượt mà giữa các môn đơn lẻ và các chuỗi chuyên ngành.
  * *Tạo & Cập nhật Lộ trình (`CreateSpecialization`, `UpdateSpecialization`):* Giảng viên chọn các khóa học do chính mình phụ trách, linh hoạt sắp xếp thứ tự các môn học ($1 \to 2 \to 3$) theo đúng trình tự sư phạm từ nền tảng đến nâng cao.
  * *Chính sách Giá Sàn Tự động (Platform Floor Price Enforced):* Hệ thống tự động kích hoạt ưu đãi trọn gói $25\%$ cho gói từ 2 môn trở lên. Giảng viên xem trước trực quan giá gốc, giá combo và khoản tiết kiệm của học viên trong thời gian thực mà không cần cấu hình giá thủ công.
  * *Xóa Chuyên ngành (`DeleteSpecialization`):* Cho phép gỡ bỏ gói chuyên ngành khỏi hệ thống mà vẫn giữ nguyên trạng thái độc lập của các khóa học thành phần.
  * *Kiểm tra Quyền Truy cập:* Xác thực chặt chẽ quyền sở hữu khóa học (`owner_id` hoặc danh sách `co_instructors`) và phân vùng dữ liệu tổ chức (`organization_id`).
* **Cấu trúc Khóa học & Quản lý Vòng đời (Course Hierarchy & Lifecycle):**
  * **Tạo & Cập nhật Khóa học:** Giảng viên tạo mới (`CreateCourse`) hoặc cập nhật (`UpdateCourse`) Tên khóa học, Mô tả, Slug, Logo, Giảng viên phụ trách, và cờ cấu hình Hỗ trợ Tài chính (`financial_aid_enabled` - Bật/tắt xin học bổng theo từng khóa học).
  * **Xóa Khóa học (`DeleteCourse`):** Giảng viên/Admin có quyền xóa hoàn toàn khóa học và toàn bộ bài giảng phụ thuộc khỏi hệ thống khi khóa học bị hủy bỏ.
  * Khóa học (Course) -> Tuần học (Module / Week) -> Bài học (Lesson) -> Các dạng bài học thành phần (Learning Items).
* **Quản lý Đơn vị Phát hành (Partner Branding):** Chọn tổ chức phát hành (Partner Logo), hiển thị tên Giảng viên chính và danh sách Trợ giảng (TA).

### 2.2. Quy trình Kiểm duyệt & Phê duyệt Phát hành Khóa học (Review to Submit & Launch Workflow)
* **Quy trình 4 Bước Phát hành Khóa học (`BR_CATALOG_003`):**
  1. **Pre-submit Self-Checklist (Giảng viên tự kiểm tra):** Khung công cụ Course Builder tự động quét kiểm tra 4 tiêu chí bắt buộc (Phụ đề VTT, Quiz Matrix không rỗng, Rubrics rõ ràng, có Giảng viên phụ trách).
  2. **Gửi Yêu cầu Phê duyệt (`Submit for Launch`):** Giảng viên bấm nút *"Submit for Launch"*. Khóa học chuyển sang trạng thái `PENDING_REVIEW` và chuyển sang chế độ Chỉ đọc (Read-only).
  3. **Màn hình Kiểm duyệt (Course Reviewer Portal):** Organization Admin hoặc Super Admin truy cập giao diện Reviewer Portal, trải nghiệm khóa học dưới chế độ Xem trước như Học viên (*Preview Mode*).
  4. **Quyết định Phê duyệt / Từ chối (`Approve / Reject`):**
     - *Phê duyệt (Approve):* Khóa học chuyển sang `PUBLISHED` và chính thức xuất hiện trên Trang Tìm kiếm Công khai toàn cầu (`/courses`).
     - *Từ chối (Reject):* Reviewer ghi lại nhận xét/Feedback chỉnh sửa. Khóa học chuyển về `DRAFT` để Giảng viên hoàn thiện và nộp lại.



### 2.3. Soạn thảo & Quản lý Học liệu đa dạng (Learning Items Builder & Management)

* **Chỉnh sửa & Xóa Cấu trúc Bài giảng (Kiểm tra Ownership ở Tầng Application Use Case):**
  * Tất cả các thao tác chỉnh sửa/xóa cấu trúc bài giảng được kiểm tra quyền sở hữu (`owner_id`, `co_instructor_ids`) trực tiếp bên trong Application Use Cases (`CatalogUseCase._verify_ownership`) thông qua `enforce_course_ownership`, đảm bảo an toàn tuyệt đối chống tấn công IDOR:
  * **Tuần/Module học:** Cập nhật thông tin (`UpdateWeekModule`), Xóa tuần học (`DeleteWeekModule`), hoặc Kéo thả sắp xếp thứ tự Tuần (`ReorderWeekModules`).
  * **Bài học (Lesson):** Cập nhật tên và thời lượng (`UpdateLesson`), Xóa bài học (`DeleteLesson`), hoặc Kéo thả sắp xếp thứ tự Bài (`ReorderLessons`).
  * **Vật liệu học tập (Learning Item):** Cập nhật nội dung/video/markdown (`UpdateLearningItem`), Xóa học liệu (`DeleteLearningItem`), hoặc Kéo thả sắp xếp thứ tự Học liệu (`ReorderLearningItems`).
* Giảng viên xây dựng bài học bằng cách thêm các loại Learning Items (`CreateLearningItem`):
1. **Video Item:**
   * Tải tệp Video (MP4) và tệp Phụ đề (VTT/SRT).
   * Hệ thống tự động trích xuất chuỗi văn bản tạo thành **Interactive Transcript** (cho phép bấm vào từng câu thoại để tua video đến giây tương ứng).
   * **In-Video Quiz:** Giảng viên chèn câu hỏi trắc nghiệm tại mốc thời gian cụ thể (ví dụ: tại 03:15). Khi video chạy đến mốc này sẽ tự động dừng để học viên trả lời trước khi tiếp tục.
2. **Reading Item (Trình soạn thảo Markdown mở rộng & Nhập tài liệu DOCX/PDF):**
   * Soạn thảo bài đọc bằng Markdown (GFM, bảng biểu, code block, công thức KaTeX `$...$`) thông qua thành phần `MarkdownDocumentEditor` mở rộng (`max-w-6xl w-[95vw]`, khung soạn thảo & xem trước cao `540px–600px`, hỗ trợ **chuyển 3 chế độ Chia đôi / Soạn thảo / Xem trước**, **Mở rộng toàn màn hình** và debounce xem trước bằng `Streamdown`).
   * **Nhập nhanh tài liệu văn bản (`ImportDocumentToMarkdown`):** Cho phép bấm nút **"Nhập .docx / .pdf"** ngay trên thanh công cụ hoặc kéo-thả trực tiếp tệp Word chuẩn (`.docx`) / PDF văn bản chuẩn (`.pdf`) vào khung soạn thảo để chuyển đổi không trạng thái (stateless) sang Markdown ở Backend (`BR_CATALOG_009`). Kết quả và các lưu ý chuyển đổi (bỏ qua ảnh nhúng, trang scan cục bộ, Track Changes, OMML hoặc lỗi font) được thông báo qua hệ thống Toast (`useToast`), kèm hộp thoại chọn **Thay thế** hoặc **Chèn thêm vào cuối** khi khung đã có nội dung để giảng viên xem trước và biên tập lại trước khi lưu. Tính năng này cũng được tích hợp cho khung đề bài của **Bài tập Tự luận (`ITEM_TYPE_PEER_REVIEW`)**.
3. **Practice Quiz Item:** Bài tập trắc nghiệm ngắn không tính điểm, hiển thị giải thích chi tiết ngay sau mỗi câu trả lời để học viên tự ôn luyện.

```mermaid
flowchart TD
    A[Giảng viên tải Video MP4 & Phụ đề VTT] --> B[Lưu Cloud Storage]
    B --> C[Trích xuất Interactive Transcript & Phụ đề cuộn]
```

### 2.3. Phân hệ Đánh giá & Chấm điểm (Assessments & Rubric Builder)
1. **Graded Quiz & Question Bank Builder:**
   * **Ngân hàng câu hỏi (Question Bank - `CreateQuestionBank`, `ListQuestionBanks`, `DeleteQuestionBank`, `AddQuestionToBank`, `BulkAddQuestionsToBank`, `UpdateQuestion`, `DeleteQuestion`):** Quản lý tập trung các kho câu hỏi theo môn học và phân loại (`PRACTICE`, `MODULE_EXAM`, `FINAL_EXAM`), trả về kèm số lượng bài kiểm tra đang liên kết (`linked_quiz_count`). Hỗ trợ các dạng câu hỏi (`SINGLE_CHOICE`, `MULTIPLE_CHOICE`, `TRUE_FALSE`; loại khác bị từ chối ở mọi luồng thêm, sửa và nhập hàng loạt), độ khó (`EASY`, `MEDIUM`, `HARD`), nội dung Markdown và giải thích đáp án chi tiết thông qua `QuestionEditorDrawer` dùng chung.
     * **Toàn vẹn dữ liệu giữa Bộ câu hỏi và Ma trận đề thi:**
       * `ConfigureQuizMatrix` bắt buộc tổng số câu > 0 và số câu cấu hình ở mỗi bậc (`easy_count`, `medium_count`, `hard_count`) không vượt quá số câu hiện có của bộ câu hỏi.
       * `DeleteQuestion` và `UpdateQuestion` (khi thay đổi `difficulty`) chặn thao tác nếu số câu còn lại ở mức độ khó tương ứng tụt xuống dưới mức tối thiểu mà bất kỳ bài kiểm tra nào đang liên kết yêu cầu.
       * `DeleteQuestionBank` chặn xóa khi bộ câu hỏi đang được gắn vào ma trận bài kiểm tra (`quiz_matrices`); nếu chưa gắn, xóa toàn bộ câu hỏi và đáp án bên trong theo cơ chế cascade.
   * **Nhập liệu Ngân hàng câu hỏi thông minh bằng AI (`ParseQuestionDocument`, `BulkAddQuestionsToBank`, `ExportQuestionsToExcel` & `/api/ai/extract-questions`):**
     * **Kiến trúc 2 nhánh đa phương thức (2-Lane Multimodal, không phụ thuộc regex nhận diện định dạng):**
       * **Nhánh 1 (Lossless Text + Style):** Hỗ trợ tải lên tệp Word (`.docx`), Excel nhiều trang tính (`.xlsx`), CSV (`.csv`) và PDF văn bản chuẩn (`.pdf`, tối đa 10 MB) kèm kiểm tra bảo mật (magic bytes, chống Zip Bomb, từ chối tệp PDF mã hóa hoặc tệp hỏng). Bộ đọc phía Backend bảo toàn 100% nội dung và dấu hiệu đáp án đúng (in đậm, gạch chân, màu chữ nổi, highlight, màu nền ô Excel, unmerge cells) mà không cắt xén bằng regex; riêng Excel vẫn tách tự động sheet `Đáp án` (nếu có).
       * **Nhánh 2 (Vision AI):** Hỗ trợ tải lên trực tiếp ảnh đề thi (`.png`, `.jpg`, `.jpeg`, `.webp` — tự xoay chuẩn EXIF, ghép nền trắng cho ảnh trong suốt RGBA/WebP, chuẩn hóa độ phân giải ≤ 1600px) và tự động chuyển PDF dạng ảnh scan (≥ 65% trang ít text) sang render trang ảnh (`IMAGE_PAGE`, tối đa 30 trang/lượt) để mô hình AI đa phương thức đọc trực tiếp.
     * **Chiến lược trượt cửa sổ hợp nhất (Overlapping Sliding Window) & Hậu kiểm độ phủ:** Đề ngắn (`<= 4.000` ký tự) xử lý trong 1 lượt duy nhất; tài liệu dài hơn tự động chia cửa sổ gối đầu (`6.000` ký tự / `30` khối, gối `6` khối cho văn bản; `3` trang gối `1` trang cho Vision AI; `10` dòng cho bảng Excel/CSV), gọi AI song song tối đa `12` khối cùng lúc (chỉnh bằng `COPILOT_IMPORT_CONCURRENCY`, trần `32`), mỗi khối Word/PDF kèm tối đa `2.000` ký tự cuối tài liệu để tra bảng đáp án, retry độc lập từng khối, nút dừng `AbortController`, stream tiến độ NDJSON, tự nối bảng đáp án cuối tệp (`answerKeyEntries` từ LLM xuyên khối), **khử trùng 3 tầng** tại mép giao nhau (`sourceBlockIds` → vân tay kép → `Completeness Score`) và **Coverage Audit** bù tự động vùng bị sót.
     * **Luồng giao diện 3 bước (Chọn tệp → AI đọc đề → Kiểm tra và lưu):** mỗi lúc chỉ hiện một bước. Bước 1 báo số câu ước tính, cho chọn trang tính Excel và (tùy chọn) chỉ đọc một phần của tệp. Bước 3 hiện từng câu kèm đủ phương án và đáp án đúng, bộ lọc `Cần sửa` / `Nên xem lại` / `Sẵn sàng`, nút *"Sửa X câu lỗi"* mở `QuestionEditorDrawer` có điều hướng `< Trước / Sau >` + *"Lưu & Sang lỗi tiếp"*, menu sửa hàng loạt (độ khó, xóa). Câu còn lỗi không chọn được để lưu. Câu hỏi được so trùng với mọi bộ câu hỏi trong khóa học. Đổi tệp khi còn câu chưa lưu và xóa hàng loạt đều phải xác nhận.
     * Bộ câu hỏi đích chỉ chọn một lần ở hộp thoại lưu. Sau khi lưu, mở lại trang sẽ bắt đầu lượt nhập mới; rời trang khi chưa lưu thì các câu đang duyệt vẫn được giữ.
     * **Lưu vào bộ câu hỏi (`SaveToBankDialog`):** giảng viên tự chọn một bộ có sẵn hoặc tạo bộ mới (tên gợi ý theo tên tệp) cho các câu đang chọn, lưu theo lô tối đa 200 câu; lưu lỗi thì thử lại từ lô chưa lưu. Câu chưa lưu được giữ lại trên trang để lưu tiếp vào bộ khác. Có thể xuất tệp chuẩn `.json` / `.xlsx` (có Data Validation dropdown).
   * **Cấu hình Ma trận đề thi (Quiz Matrix - `ConfigureQuizMatrix`, `GetQuizMatrix`):** Thiết lập cấu hình rút đề thi động cho từng bài thi (`item_id`), bao gồm số lượng câu hỏi rút ngẫu nhiên theo từng tầng độ khó (`easy_count`, `medium_count`, `hard_count`), thời gian giới hạn làm bài (`time_limit_minutes`), ngưỡng điểm đạt tùy chỉnh (`passing_threshold_percent`), và bật/tắt xáo trộn đáp án (`shuffle_options`) (`BR_QUIZ_002`).
   * **Phân quyền Quản lý:** Tất cả các thao tác tạo/sửa/xóa Ngân hàng câu hỏi và thiết lập Ma trận đề thi bắt buộc phải thông qua kiểm tra phân quyền Giảng viên (`INSTRUCTOR`), Trợ giảng (`TA`) hoặc Quản trị viên (`ADMIN`).
   * **Timed Quiz Server-side & Lưu nháp Chống mất bài (`GetQuizOverview`, `StartGradedQuizSession`, `SaveQuizDraft`):** Tách biệt màn hình tổng quan (`GetQuizOverview` không tự chạy đồng hồ) và phiên thi đếm ngược đồng bộ từ Server (`StartGradedQuizSession` - `BR_QUIZ_003`). Tự động lưu nháp đáp án 2 tầng (`localStorage` tức thì + đồng bộ PostgreSQL `quiz_active_sessions` qua `SaveQuizDraft` kèm `keepalive` khi ẩn tab/đóng trang) để khôi phục nguyên vẹn bộ câu hỏi, đồng hồ đếm ngược và các phương án đã chọn khi tải lại trang (F5) hoặc chuyển thiết bị (`BR_QUIZ_005`).
2. **Auto-Graded Lab Builder (Dành cho bài tập lập trình):**
   * **Soạn thảo Đề bài Markdown (Markdown Description Editor & Live Preview):** Giảng viên soạn thảo Mô tả bài lab, công thức, ví dụ input/output và ràng buộc bài toán theo chuẩn Markdown với giao diện Live Preview 2 cột song song.
   * **Bộ dựng Test Case trực quan (Visual Test Case Builder):** Thêm, chỉnh sửa, xóa và chuyển đổi trạng thái Công khai / Ẩn (`Visible / Hidden`) cho từng Test Case qua giao diện form trực quan. Hỗ trợ tùy chọn chỉnh sửa cấu hình JSON thô khi cần nâng cao.
   * **Ràng buộc & Tự động Ẩn Test Case (`BR_AUTOGRADE_001`):** Yêu cầu tối thiểu 3 Test Cases cho mỗi bài lab. Tự động chuyển 1/3 Test Case cuối thành bài kiểm tra ẩn (Hidden) nếu Giảng viên không thiết lập thủ công.
   * **Bảo mật Học viên & Masking Log:** Che hoàn toàn thông tin Input/Output của các Test Cases ẩn trong bảng log thi hành bài nộp của Học viên.
   * **Cấu hình Môi trường & Starter Code:** Thiết lập file mẫu ban đầu (`Starter Code`), ngôn ngữ lập trình (Python, Node.js, C++...) và giới hạn tài nguyên (Timeout 5s, Memory 256MB).
3. **Bài tập Tự luận (Essay Assignment Builder - `ITEM_TYPE_PEER_REVIEW`):**
   * Giảng viên soạn đề bài tự luận (Markdown Live Preview) và chọn **Chế độ chấm điểm**: **Chấm chéo bạn học (`PEER_REVIEW`)** hoặc **Chỉ Giảng viên / Trợ giảng chấm trực tiếp (`INSTRUCTOR_ONLY`)**. Khi chọn chấm chéo, Giảng viên tùy chỉnh số bài yêu cầu chấm (`1–5`, mặc định `3`), thời gian chờ chuyển Giảng viên chấm (`24h / 48h / 72h`, mặc định `48h`), cùng số lượt nộp bài/làm lại tối đa (`1–10`, mặc định `3`).
   * **Bộ tiêu chí Rubric:** Giảng viên chia các tiêu chí chấm điểm chi tiết (Tiêu chí, Điểm tối đa, Chỉ dẫn chấm) phục vụ chấm chéo hoặc làm khung chấm cho Giảng viên/TA.

### 2.4. Quản lý Khóa học & Diễn đàn (Course Ownership, Forum Moderation & Announcements)
* **Quyền sở hữu Khóa học (Course Ownership & Co-Instructors):** Mỗi khóa học gắn với một Chủ sở hữu chính (`owner_id`) và danh sách Giảng viên đồng phụ trách (`co_instructor_ids`). Giảng viên chỉ có quyền chỉnh sửa/xóa khóa học do mình sở hữu hoặc phụ trách.
* **Thông báo Khóa học (`CreateCourseAnnouncement`, `ListCourseAnnouncements`):** Giảng viên/Admin gửi thông báo truyền thông, lịch livestream hoặc nhắc nhở nộp bài tới toàn bộ học viên đăng ký khóa học.
* **Điều phối & Kiểm duyệt Diễn đàn (Forum Moderation, Editing, Pinning & Solved Status):**
  * Trợ giảng/Giảng viên/Quản trị viên có quyền ghim hoặc bỏ ghim câu trả lời chính thức (`is_staff_answer`). Khi được ghim, hệ thống tự động đánh dấu `is_staff_pinned = True` và `is_solved = True` trên bài thảo luận gốc (Thread) để ưu tiên hiển thị đầu danh sách.
  * **Ghim bài thảo luận lên đầu diễn đàn (`PinThread`):** Trợ giảng/Giảng viên phụ trách hoặc Quản trị viên có quyền ghim hoặc bỏ ghim trực tiếp chủ đề thảo luận (`thread.is_staff_pinned = True/False`) để thông tin quan trọng luôn xuất hiện đầu tiên trên bảng tin Diễn đàn.
  * Khi Staff/Giảng viên/Trợ giảng phụ trách khóa học hoặc Super Admin phản hồi trực tiếp (`PostReply` với `is_staff_answer = True`), chủ đề cũng tự động được đánh dấu **Đã giải quyết** (`is_solved = True`); nếu toàn bộ phản hồi từ Staff bị xóa hết hoặc bỏ ghim hết, trạng thái `is_solved` tự động cập nhật về `False` (`BR_FORUM_006`).
  * Tác giả bài viết (`author_user_id == current_user.id`) có quyền cập nhật (`UpdateThread`, `UpdateReply`) hoặc xóa bài đăng của mình. Khi tác giả chỉnh sửa bài viết/bình luận, hệ thống tự động đánh dấu `is_edited = True` và ghi nhận timestamp `edited_at` để người xem dễ dàng phân biệt bài viết đã qua chỉnh sửa.
  * Ban kiểm duyệt (`TA`, `INSTRUCTOR`, `ADMIN`) có quyền xóa bài viết/bình luận vi phạm quy chuẩn cộng đồng của bất kỳ người dùng nào.
* **Hỗ trợ Giải đáp:** Giảng viên/Trợ giảng trực tiếp theo dõi các bài đăng gắn với bài học (Item-level Discussion) để giải thích kiến thức nâng cao cho học viên.

### 2.5. Bảng Phân tích & Quản lý Lớp học (Instructor Analytics & Student Roster)
* **Báo cáo Thống kê Lớp học thời gian thực (`GetInstructorAnalytics`):**
  * Giảng viên theo dõi tổng số học viên ghi danh (`total_enrolled_students`), tỷ lệ hoàn thành khóa học trung bình (`average_completion_rate`), điểm đánh giá sao trung bình (`average_rating`), tổng số đánh giá (`review_count`).
  * **Chỉ số nâng cao lớp học:** Số lượng học viên chính thức (`paid_students_count` - bao gồm Mua lẻ, Plus, Doanh nghiệp, Học bổng), số lượng học viên học thử (`audit_students_count`), tổng thời lượng học tích lũy của toàn lớp (`total_learning_hours`), thời lượng học chính thức (`paid_learning_hours`), thời lượng học thử (`audit_learning_hours`), điểm trung bình bài kiểm tra trắc nghiệm của khóa học (`course_average_quiz_score`), và cờ cảnh báo quá hạn chấm chéo (`is_peer_review_overdue`).
* **Thống kê Hoạt động Chuỗi thời gian & Bản đồ nhiệt (`GetInstructorActivityTimeline`):**
  * Hỗ trợ thống kê thời gian thực theo khoảng thời gian linh hoạt: `today` (theo khung giờ 3h), `7d` (7 ngày gần nhất), `this_week`, `last_week`, `this_month`, `last_month`, `custom` (tùy chọn theo ngày cụ thể).
  * Bộ lọc đối tượng học viên: `all` (Tất cả học viên), `paid_in_progress` (Chính thức — Đang học), `paid_completed` (Chính thức — Đã tốt nghiệp), `audit` (Học viên học thử), hỗ trợ thêm `paid` (Toàn bộ chính thức), `in_progress` (Đang học), `completed` (Đã tốt nghiệp).
  * Hỗ trợ xem tổng hợp toàn bộ các khóa học giảng viên phụ trách hoặc đi sâu vào từng khóa học cụ thể (`course_id`).
  * Chuỗi thời gian (Spline Timeline): Trả về các mốc hoạt động gồm số lượng học viên truy cập/học (`active_learners`), số bài học/quiz hoàn thành (`completed_items`), và số học viên đang học dở (`in_progress`).
  * Bản đồ nhiệt mật độ giờ học (Heatmap 7 Ngày x 5 Khung Giờ - Phủ trọn 24 Giờ): Phân bổ lưu lượng học viên theo 7 ngày trong tuần (`T2` - `CN`) và 5 khung giờ (`Sáng (06h-12h)`, `Chiều (12h-18h)`, `Tối (18h-22h)`, `Đêm (22h-02h)`, `Rạng sáng (02h-06h)`), tự động tính toán và đánh dấu khung giờ cao điểm nhất (`is_peak = True`).
* **Bản đồ nhiệt & Hoạt động Chi tiết Học viên (Student Learning Heatmap & Activity Tracking):**
  * **Dữ liệu Hoạt động Cá nhân (`StudentDailyActivity`):** Ghi nhận nhật ký học 30 ngày qua gồm ngày học (`study_date`), tổng giây học tích lũy trong ngày (`total_seconds`), và trạng thái đạt chuẩn chuỗi học tập (`is_streakQualified`).
  * **Chuỗi Học Tập (Streak):** Theo dõi chuỗi ngày học liên tục hiện tại (`current_streak`) và kỷ lục chuỗi ngày học dài nhất (`longest_streak`).
  * **Phân Loại Gói Ghi Danh (`enrollment_type`):** Phân định rạch ròi giữa các gói học `PAID` (Mua lẻ), `PLUS` (Gói Plus cá nhân), `ENTERPRISE` (Doanh nghiệp), `FINANCIAL_AID` (Học bổng trợ cấp) và `AUDIT` (Học thử miễn phí).
  * **Giám Sát Bài Thi & Khóa Kiểm Tra:** Theo dõi điểm trung bình bài kiểm tra (`average_quiz_score`), tổng số lượt nộp quiz (`quiz_attempts_count`), trạng thái khóa làm nguội sau 3 lần thi hỏng (`is_in_cooldown`, `cooldown_until`), và tình trạng nghĩa vụ chấm chéo bài tập (`peer_review_duty_status`: `PENDING`, `COMPLETED`, `WAIVED`).
  * **Thời Lượng & Vị Trí Học:** Ghi nhận tổng thời gian học thực tế (`total_time_spent_seconds`), mốc thời gian học gần nhất (`last_accessed_at`), và tách bạch rõ giữa bài học vừa mở xem gần nhất (`last_accessed_item_title`) với mốc bài học hoàn thành xa nhất trong đề cương (`furthest_item_title`).
* **Hồ sơ Học tập Chi tiết Cá nhân (`GetInstructorStudentDossier`):**
  * Cung cấp góc nhìn tối giản, tập trung trên Modal chi tiết học viên gồm: điểm tổng kết trọng số tạm tính (`final_weighted_grade`), danh sách các bài kiểm tra trắc nghiệm / thực hành Lab / bài tập chấm chéo sắp xếp theo từng tuần học (`assessments`), liên kết mở thẳng Sổ điểm lọc sẵn theo email học viên (`?search=`), cờ phát hiện tiến độ học lướt bất thường (`is_suspicious_fast_pace`), và lịch sử hoạt động học tập riêng của môn học (`daily_logs` từ bảng `daily_course_item_records` kèm danh sách bài đã mở trong từng ngày).
  * Dải hoạt động học tập hỗ trợ 2 chế độ chuyển đổi: **`30 ngày` kèm nút điều hướng lùi/tiến `‹` `›`** (mỗi cột là 1 ngày) và **`Toàn khóa`** (tự động gom theo chặng tuần từ thời điểm ghi danh `enrolled_at`, đánh dấu mốc chuyển giao năm mới `01/01`).
* **Danh sách Học viên (Student Roster):** Xem chi tiết thông tin và phần trăm tiến độ hoàn thành bài học của từng học viên ghi danh trong lớp. Hỗ trợ cụm nút phân khúc đối tượng học viên đồng bộ 4 nhóm chuẩn hóa: `Tất cả`, `Chính thức — Đang học`, `Chính thức — Đã tốt nghiệp`, `Học thử` (kèm số lượng theo thời gian thực), triệt tiêu hoàn toàn rủi ro chọn nhầm trạng thái phi lý (học thử mà đã tốt nghiệp); kết hợp linh hoạt bộ lọc nhịp độ học tập (Vượt, Đúng, Chậm tiến độ) và tìm kiếm tức thì theo tên/email.
* **Gửi Thông báo Đôn đốc Học viên & Lịch sử Nhắc nhở (`SendStudentReminder`, `ListStudentReminders`):** Giảng viên gửi thông báo nhắc nhở riêng tư (cá nhân hoặc theo nhóm học viên chậm tiến độ / chưa bắt đầu / chọn thủ công `student_ids`) mà không phát tán công khai toàn khóa, tự động lưu vết bất biến vào bảng nội bộ `course_student_reminders` (gồm người gửi, tiêu đề, nội dung, danh sách người nhận & thời gian gửi) để Giảng viên tra cứu tại tab **Lịch sử nhắc nhở** trong trang `Thông báo` của khóa học, đồng thời kích hoạt sự kiện miền `StudentReminderSentDomainEvent` và gửi thông báo danh mục `ACADEMIC` đến hòm thư học viên mục tiêu.
* **Phân tích Tỷ lệ Bỏ học (Student Drop-off Funnel):** Thống kê số lượng học viên dừng học tại từng bài học video/bài đọc để giúp Giảng viên nhận biết đoạn nội dung khó tiếp thu.

### 2.6. Kiểm Soát Phân Cấp Điểm Số & Nguồn Gốc Đánh Giá (Score Governance & Grading Provenance)
* **Khái niệm & Phạm vi Nghiệp vụ:** Đảm bảo tính minh bạch, chính xác và phân cấp thẩm quyền sư phạm đối với mọi con điểm của học viên trong khóa học.
* **Hệ thống Nhãn Nguồn gốc Điểm số (Grading Provenance Labeling):**
  * Mọi con điểm trong hệ thống và trên bài làm của học viên đều bắt buộc gắn nhãn nguồn gốc xuất xứ (`Provenance Badge`) để đảm bảo tính minh bạch và truy vết sư phạm (`BR_GRADE_002`):
    1. **`AUTO` (Tự động):** Điểm do hệ thống chấm tự động (Graded Quiz thuật toán, Auto-Grader chạy unit test trong Sandbox cách ly).
    2. **`PEER` (Bạn học):** Điểm trung bình cộng đồng thuận được tính từ các lượt chấm chéo rubric của học viên cùng khóa (`BR_PEER_002`).
    3. **`TA` (Trợ giảng):** Điểm do Trợ giảng chấm trực tiếp hoặc hỗ trợ chấm (xử lý đơn khiếu nại Grade Appeal, xử lý bài Outlier chênh lệch điểm quá 30%, hoặc xử lý thiếu bài chấm chéo sau 48h Cold Start).
    4. **`INSTRUCTOR` (Giảng viên):** Điểm do Giảng viên phụ trách khóa học (`owner_id` hoặc `co_instructors`) chấm hoặc can thiệp ghi đè tối cao (Master Override).
  * **Phân cấp Thẩm quyền Ghi đè:** Điểm cấp cao hơn có quyền ghi đè điểm cấp thấp hơn ($\text{AUTO} \le \text{PEER} < \text{TA} < \text{INSTRUCTOR}$). Khi có thao tác ghi đè, hệ thống lưu vết toàn bộ lịch sử điểm cũ và lý do ghi đè vào Audit Log bất biến.
* **Chế độ Chấm & Công bố Điểm Tức Thì (Immediate Publishing on Staff Grading):**
  * **Công bố Tức Thì & Giải phóng Giảng viên (`BR_GRADE_003`):** Khi Trợ giảng (`TA`) hoặc Giảng viên thực hiện chấm bài tại Grading Cockpit và nhấn *"Hoàn tất chấm bài"*, điểm số lập tức được ghi nhận và công bố chính thức (`published_at = now()`) mà không qua bước phê duyệt thủ công trung gian của Giảng viên chính.
  * Khi chấm bài thành công, hệ thống tự động:
    1. Hiển thị điểm chính thức kèm nhận xét sư phạm trên giao diện của học viên.
    2. Bắn sự kiện nghiệp vụ `PeerAssignmentGradedDomainEvent` lên `EventBus`.
    3. Tự động tính toán lại Điểm tổng kết và Phần trăm tiến độ khóa học (`overall_progress_percent`).
    4. Nếu học viên đạt 100% tiến độ, hệ thống tự động kích hoạt tiến trình cấp Chứng chỉ số hóa Open Badges 3.0.
    5. Gửi thông báo in-app danh mục `ACADEMIC` tới học viên để cập nhật kết quả.
* **Sổ điểm Khóa học (`GetCourseGradebook` — `/studio/courses/[courseId]/gradebook`):**
  * **3 Thẻ KPI Toàn khóa Tinh gọn (`GradebookSummary`):** Hiển thị Tổng học viên ghi danh, Tỷ lệ tốt nghiệp (theo điều kiện đạt từng bài + 100% bài học, tách biệt khỏi bộ lọc/phân trang) và Điểm trung bình toàn lớp theo bố cục tối giản, không chú thích dài dòng.
  * **Ma trận Điểm Tương tác (`@tanstack/react-table`):** Cột `Học viên` cố định (`sticky="left"`) cho phép bấm mở trực tiếp Modal hồ sơ học viên (`InstructorStudentDetailModal`) và gửi nhắc nhở; hỗ trợ tìm kiếm tiếng Việt không dấu (chuẩn hóa dấu & `đ`/`Đ` trên tên/email), sắp xếp phía máy chủ (`full_name`, `final_grade`, `enrolled_at`) và phân trang (`page_size=50`).
  * **Phân tách 3 Trạng thái Ô điểm (`GradebookCellStatus`) & Ngữ cảnh Cột Bài tập:** Phân biệt tường minh `NOT_SUBMITTED` (`—`, không giả lập `0.0`), `PENDING_GRADE` (nhãn `Chờ chấm` kèm liên kết tới Bàn làm việc Chấm bài), và `GRADED` (điểm số + nhãn nguồn gốc `AUTO` / `PEER` / `TA` / `INSTRUCTOR`). Tiêu đề mỗi cột hiển thị gọn vị trí `Tuần X • Tên bài học` cùng tên bài kiểm tra 2 dòng rõ ràng; chi tiết loại bài, trọng số, ngưỡng đạt riêng (`passing_threshold`) và thống kê nộp/TB hiển thị trong Tooltip khi di chuột.
  * **Xuất Báo cáo CSV (`gradebook_csv.ts`):** Hỗ trợ 2 chế độ (*Xuất toàn bộ lớp* tự động gom đủ mọi trang qua `next_page_token` và *Xuất theo bộ lọc hiện tại*), định dạng UTF-8 BOM cho Excel tiếng Việt, chống CSV Formula Injection, escape theo RFC 4180, để trống ô chưa nộp để phân biệt với điểm `0.0`.

### 2.7. Hàng Chờ Chấm Bài & Bàn Làm Việc Sư Phạm (Grading Cockpit & Workspace)
* **Khái niệm & Luồng Nghiệp vụ:** Cung cấp không gian làm việc chuyên biệt cho Giảng viên và Trợ giảng để quản lý hàng chờ các bài nộp cần chấm thủ công (Staff Review Queue, Peer Outlier Queue, Grade Appeal Queue) và trực tiếp chấm điểm thông qua bàn làm việc sư phạm hiện đại. Hỗ trợ 2 ngữ cảnh truy vấn tách biệt: theo từng khóa học cụ thể (`ListGradingQueue` với `course_id` bắt buộc) và tổng hợp toàn bộ khóa học người dùng đang phụ trách (`ListMyGradingQueue` tự suy xuất danh sách khóa học từ ngữ cảnh JWT `require_current_user()` trong 1 truy vấn gom nhóm duy nhất).
* **Giao diện Bàn Làm Việc Sư Phạm Split-View 2 Cột (Pedagogical Dual-Pane Cockpit):**
  * **Cột trái (60% - Submission Pane):**
    * Trình diễn trực quan toàn bộ nội dung bài nộp của học viên: xem tệp đính kèm (PDF viewer), trình chạy mã nguồn có syntax highlighting (Code Runner Canvas), bài luận định dạng Rich-text / Markdown, và danh sách các liên kết sản phẩm ngoại vi.
    * Thông tin bối cảnh học tập: Số thứ tự lần nộp bài (`Lần nộp X / 3`), mốc thời gian nộp bài, và lịch sử các lần nộp trước đó.
  * **Cột phải (40% - Evaluation & Rubric Pane):**
    * Bảng tiêu chí Rubric chuẩn hóa: Hiển thị từng tiêu chí đánh giá (Tiêu đề, Mô tả chỉ dẫn sư phạm, Điểm tối đa), cho phép người chấm chọn mức điểm trực quan qua radio button hoặc slider.
    * Ô nhập nhận xét sư phạm (`Feedback / Pedagogical Critique`): Hỗ trợ trình soạn thảo Markdown để giảng viên viết nhận xét chi tiết, hướng dẫn sửa bài và động viên học viên.
    * Khu vực Tham chiếu Lịch sử Chấm chéo (Peer Reviews Reference): Chỉ hiển thị đối với các bài tập cấu hình chế độ `PEER_REVIEW`; với chế độ `INSTRUCTOR_ONLY`, hàng chờ hiển thị trạng thái *"Chờ Giảng viên chấm"* ngay khi học viên nộp bài mà không qua bước chấm chéo 48h.
    * Khối điều khiển hành động: Nút *"Hoàn tất chấm bài"* (`Submit Grade`) và *"Hủy & Nhả bài"* (`Release Lease`).
* **Cơ chế Khóa Bài Có Thời Hạn (Atomic Task Lease 30 Phút):**
  * Để ngăn chặn xung đột chấm trùng (Race Condition) khi nhiều Trợ giảng cùng làm việc trong một lớp học đông học viên, khi một nhân sự mở bài nộp trong hàng chờ, hệ thống tự động cấp phát một quyền sở hữu tạm thời gọi là **Atomic Task Lease** với thời hạn **30 phút** (`TASK_LEASE_TIMEOUT_MINUTES = 30`).
  * Việc cấp khóa được thực hiện nguyên tử ở tầng cơ sở dữ liệu (`locked_by_user_id = current_user.id`, `lock_expires_at = now() + 30 mins`).
  * Trong danh sách hàng chờ, bài nộp lập tức chuyển sang trạng thái `BEING_GRADED`, hiển thị avatar cùng tên của nhân sự đang chấm và đồng hồ đếm ngược thời gian lease còn lại. Các trợ giảng khác bị vô hiệu hóa nút bấm tiếp nhận bài nộp này.
* **Gia Hạn Khóa (Lock Renewal) & Tự Động Nhả Khóa (Auto Unlock on Expiry):**
  * **Gia hạn khóa (Heartbeat Lease Renewal - Reset from Current Time):** Khi người chấm đang tích cực tương tác trên giao diện (thao tác cuộn xem bài, nhập nhận xét, chấm điểm rubric), Frontend tự động phát tín hiệu heartbeat định kỳ mỗi 5 phút hoặc cung cấp nút bấm *"Gia hạn (+15p)"* để đảm bảo không bị gián đoạn giữa chừng đối với các bài luận dài. Khi gia hạn, thời hạn khóa được tái thiết lập từ thời điểm hiện tại (`new_expires = now + timeout_minutes`), tuyệt đối không cộng dồn lũy kế để ngăn chặn hành vi găm giữ bài nộp vô thời hạn.
  * **Tự động nhả khóa khi hết hạn (Auto Unlock on Expiry):** Nếu người chấm bất ngờ tắt trình duyệt, mất kết nối internet hoặc bỏ dở bài nộp quá 30 phút mà không hoàn tất việc chấm bài, Task Lease sẽ tự động hết hạn (`lock_expires_at <= now()`). Hệ thống tự động giải phóng khóa, trả bài nộp về trạng thái sẵn sàng trong hàng chờ để các trợ giảng khác có thể nhận chấm tiếp.
  * **Nhả khóa chủ động (Voluntary Release):** Khi người chấm bấm nút *"Hủy & Nhả bài"* hoặc điều hướng quay lại hàng chờ, hệ thống lập tức xóa khóa mềm (`locked_by_user_id = NULL`, `lock_expires_at = NULL`) để người khác tiếp quản ngay lập tức mà không cần đợi hết 30 phút.


---

## 3. VAI TRÒ: HỌC VIÊN (LEARNER)

### 3.1. Trình phát Bài học Coursera (Course Player & Notes)
* **Giao diện Trình phát Bài học:**
  * Cột bên trái hiển thị danh sách Tuần học (Week) và danh sách Items.
  * Khung giữa phát Video / Bài đọc / Quiz.
* **Tính năng Interactive Transcript & Highlight Notes gắn Mốc Thời gian:**
  * Phụ đề cuộn tự động theo lời nói trong video. Bấm vào dòng phụ đề để nhảy đến giây video tương ứng (dòng được bấm sáng lên ngay lập tức, không chờ trình phát báo lại).
  * Khi học viên tự cuộn khung phụ đề (lăn chuột, vuốt hoặc dùng phím cuộn), hệ thống tạm dừng tự cuộn để không giật vị trí đang đọc. Nếu dòng phụ đề đang phát nằm ngoài khung nhìn, nút **"Về vị trí hiện tại"** (mũi tên lên/xuống theo hướng của dòng đang phát) hiện ở góc dưới bên phải. Tự cuộn chạy lại khi học viên bấm nút, bấm một dòng phụ đề, hoặc tự cuộn tới vị trí đang phát.
  * Học viên có thể bôi đen (Highlight) từ/cụm từ trong phụ đề hoặc bài đọc để lưu lại thành **Ghi chú cá nhân (Personal Notes)** kèm mốc thời gian phát video hiện tại (`timestamp_seconds`) và `updated_at`. Mỗi ghi chú hiển thị badge thời gian (ví dụ `02:45`) cho phép bấm 1-click để trình phát tự động tua tới đúng đoạn video được ghi chú.
* **In-Video Quiz Experience:** Video tự dừng tại mốc thời gian chèn quiz. Học viên chọn đáp án và bấm "Submit" để xem giải thích và tiếp tục xem video. Khi câu hỏi, đáp án hoặc giải thích dài, chỉ phần nội dung cuộn bên trong khung câu hỏi; tiêu đề và nút hành động luôn hiển thị.
* **Kiểm soát Tiến độ Học tập Thực chất (Anti-Skip Video, Page Visibility & Reading Timer):**
  * **Chặn tua nhanh Video chưa hoàn thành:** Trong khi bài học Video chưa được đánh dấu hoàn thành (và không ở Chế độ Xem trước `isPreviewMode`), trình phát (`UniversalVideoPlayer` cho cả HTML5 và YouTube) chỉ cho phép tua lùi hoặc tua trong phạm vi đã xem (`maxWatchedTime`), tự động kéo ngược về mốc tối đa đã xem và hiển thị thông báo Toast cảnh báo nếu học viên cố tua vượt (kể cả qua thanh tiến độ, phím tắt, Media Session hay bấm vào câu phụ đề/AI mốc chưa xem). Sau khi hoàn thành bài học, học viên có thể tua tự do để ôn tập (`BR_LEARNING_005`).
  * **Tự động tạm dừng Video khi rời trang/cửa sổ (Page Visibility & Window Focus):** Khi học viên chuyển sang tab/cửa sổ khác (`document.hidden` / `document.visibilityState === "hidden"` hoặc cửa sổ mất focus `window blur` kèm `!document.hasFocus()`), video đang phát sẽ tự động tạm dừng; khi quay lại tab/cửa sổ, hệ thống hiển thị thông báo Toast nhắc trạng thái tạm dừng (`BR_LEARNING_005`).
  * **Thời gian Đọc tối thiểu theo Ước tính của Giảng viên (Reading Auto-Completion Timer):** Đối với bài học dạng Bài đọc (`READING`) chưa hoàn thành và có `estimated_minutes > 0`, khung cuối bài hiển thị thanh tiến độ và đồng hồ đếm ngược `MM:SS` (hoặc `H:MM:SS` từ 60 phút trở lên) (`useReadingCompletionTimer`). Bộ đếm kết hợp Page Visibility API và `window blur`/`focus` nên tự động tạm dừng (không trừ thời gian) khi học viên rời trang/chuyển cửa sổ, lưu vết thời gian đã đọc cục bộ theo từng bài, và tự động đánh dấu hoàn thành bài đọc ngay khi đếm đủ thời gian (chỉ hiển thị nút bấm thủ công đối với bài đọc không cấu hình thời lượng ước tính `estimated_minutes = 0` hoặc khi cần thử lại do lỗi mạng) (`BR_LEARNING_005`).
* **Theo dõi & Khôi phục Vị trí Bài học Gần nhất (Auto Resume & Granular Tracking):**
  * Khi học viên hoàn thành bài học (xem video, đọc bài đọc hoặc thi quiz đạt điểm Pass), hệ thống lưu vết bản ghi trạng thái hoàn thành item (`user_item_completions`) với cặp khóa duy nhất `(user_id, item_id)` và thời điểm `completed_at` để tính toán phần trăm tiến độ hoàn thành khóa học chính xác và bảo lưu lâu dài.
  * **Tự động khôi phục vị trí học gần nhất (Auto Resume):** Hệ thống ghi nhận thời điểm truy cập gần nhất `last_accessed_at` và mã bài học đang học dở `last_accessed_item_id`. Khi học viên quay lại khóa học từ trang `/my-learning` hoặc truy cập `/learn/[courseId]`, hệ thống tự động chọn và mở ngay bài học đang học dở thay vì quay về bài đầu tiên.
  * **Ghi nhớ & Tự động Khôi phục Vị trí Phát Video (Video Playback Position Persistence & Auto-Resume):** Hệ thống lưu vết chính xác mốc thời gian xem dở (`last_position_seconds`), mốc xem xa nhất đơn điệu (`max_watched_seconds`), tổng thời lượng video (`video_duration_seconds`) và thời điểm cập nhật (`position_updated_at`) trên từng bài học video qua RPC `SaveVideoPosition` (kết hợp buffer cục bộ `localStorage`). Khi học viên mở lại video đang xem dở (`>= 5` giây và chưa chạm ngưỡng kết thúc), trình phát tự động tua thẳng tới vị trí đã lưu một cách âm thầm (không hiển thị popup/Toast thông báo đã tua); đồng thời hiển thị mốc `• Đã xem MM:SS` trong danh sách bài học chưa hoàn thành (`BR_LEARNING_004`).

### 3.2. Cơ chế Học tập Linh hoạt & Reset Deadlines (Flexible Weekly Schedule)
* **Hạn nộp linh hoạt (Flexible Deadlines):** Mỗi tuần học có hạn nộp gợi ý (Suggested Deadlines) để học viên duy trì tiến độ.
* **Tính năng "Reset My Deadlines":** Nếu học viên bận việc và quá hạn nộp bài (Overdue), màn hình khóa học sẽ xuất hiện nút **"Reset my deadlines"**. Khi bấm nút này, hệ thống sẽ tự động cập nhật lịch nộp bài sang đợt mới mà không trừ điểm thi. Đối với khóa Self-paced, hệ thống tự động gia hạn `Course_End_Date` tính từ mốc reset để phân bổ hạn nộp các tuần hợp lý mà không bị dồn cục (`BR_DEADLINE_001`).

### 3.3. Trang Chi tiết Khóa học & Đề xuất Thông minh (Course Detail & Smart Recommendation System)
* **Tổng quan Khóa học (Course Hero & Metadata):**
  * Hiển thị đầy đủ nhãn Lĩnh vực (`subject`), Cấp độ (`level`), Đơn vị Tổ chức bảo chứng (`partner_name`, `partner_logo_url`), và Giảng viên phụ trách (fallback hiển thị `Đội ngũ [Tên Tổ chức]` nếu danh sách giảng viên để trống).
* **Khám phá & Trình diễn Chuyên ngành, Thanh toán Combo VNPay & Nhận Chứng chỉ Chuyên ngành:**
  * Trang Khám phá (`/courses`) hiển thị mục **Chương trình Chuyên ngành** thông qua RPC công khai `CatalogService/ListSpecializations`, dẫn tới trang chi tiết chuyên biệt `/specializations/[id]` cũng như khu vực `#specialization-showcase` trên từng khóa học.
  * Lộ trình tuần tự các môn trong Chuyên ngành hiển thị rõ tiến độ đạt chứng chỉ từng môn (`Đã đạt chứng chỉ`), thanh tiến độ tổng hợp `K/N` môn và cột mốc **Nhận / Xem Chứng chỉ Chuyên ngành**.
  * Hỗ trợ thanh toán gói trọn bộ Chuyên ngành (Combo Bundle) qua cổng VNPay (`PAYMENT_TARGET_TYPE_SPECIALIZATION`) với ưu đãi 25%, tự động mở khóa toàn bộ môn thành phần chưa sở hữu (tự động tính giá pro-rated cho các môn còn lại nếu đã mua lẻ trước đó).
  * Tại `/my-learning`, học viên theo dõi tiến độ **Chuyên ngành của tôi** và lọc riêng **Chứng chỉ khóa học** / **Chứng chỉ chuyên ngành**; trong `CourseCompletionModal` hiển thị chúc mừng kép khi hoàn thành môn cuối cùng của Chuyên ngành.
* **Khóa học Đề xuất Liên quan (Smart Recommendations Grid):**
  * Hiển thị lưới 6 thẻ khóa học (3 cột x 2 hàng trên desktop) chuẩn Design System đồng bộ.
  * Ứng dụng thuật toán chấm điểm lai v2 (Hybrid Recommendation Algorithm): $Score = 0.60 \cdot S_{\text{vector}} + 0.15 \cdot I_{\text{subject}} + 0.15 \cdot I_{\text{affiliation}} + 0.10 \cdot R_{\text{norm}}$ kết hợp bộ lọc chặn rác 2 lớp (`BR_CATALOG_006`).
  * **Thành phần Vector Ngữ nghĩa 60% ($S_{\text{vector}}$):** Được sinh từ chuỗi Payload thuần chuyên môn trích xuất 4 thành phần: (1) Tên khóa học, (2) Lĩnh vực môn học, (3) Đề cương tuần học & bài giảng thực tế, và (4) Mô tả tóm gọn. Vector được sinh qua FastEmbed (`sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2`, 384 chiều) và lưu trữ trên bảng `course_embeddings` với pgvector HNSW Cosine Index (`BR_CATALOG_006`).

### 3.4. Diễn đàn Thảo luận theo Bài học (Discussion Forum)
* **Thảo luận gắn với Item (Item-level Discussion):** Dưới mỗi bài học video/bài đọc có mục "Discussion". Học viên gửi câu hỏi và nhận câu trả lời từ bạn học trên khắp thế giới.
* **Tìm kiếm Đa từ khóa Tiếng Việt & Bộ lọc "Đã giải quyết":** Cả trang diễn đàn chung (`/forum`) và tab Thảo luận trong trình học (`ForumTab`) cung cấp ô tìm kiếm đa từ khóa (tìm trên tiêu đề, nội dung, tên tác giả và nội dung phản hồi, hỗ trợ tiếng Việt có dấu lẫn không dấu nhờ GIN index + `pg_trgm` + `unaccent` của PostgreSQL) cùng nhóm Chip lọc trạng thái **Tất cả / Đã giải quyết / Chưa giải quyết** (`BR_FORUM_006`, `BR_FORUM_007`). Huy hiệu **"Đã giải quyết"** (`is_solved = True`) tự động hiển thị trên thẻ bài viết và modal chi tiết khi chủ đề có câu trả lời chính thức từ Giảng viên/TA/Admin.
* **Chỉnh sửa & Chỉ báo Chỉnh sửa (`is_edited`):** Học viên có thể cập nhật bài hỏi hoặc câu trả lời của chính mình. Nội dung sau khi chỉnh sửa sẽ hiển thị nhãn chỉ báo "Đã chỉnh sửa" (`is_edited = True`) kèm mốc thời gian `edited_at`.
* **Upvote & Staff Pinning:** Học viên có thể Upvote câu trả lời hữu ích. Các câu trả lời được Trợ giảng ghim (Staff Answer) sẽ được làm nổi bật với huy hiệu đặc biệt.

### 3.5. Phân hệ Đánh giá Năng lực (Assessments Sub-system)
* **Cam kết Liêm chính Học thuật (Academic Honor Code):** Bắt buộc tích chọn xác nhận trước khi làm bài. Nếu từ chối (`is_agreed = False`), hệ thống chặn nộp bài và trả về thông báo lỗi kèm điểm số 0.
* **Graded Quiz & Practice Quiz:** Ngân hàng câu hỏi xáo trộn (`BR_QUIZ_002`), đồng bộ đếm ngược Server-side (`BR_QUIZ_003`), tự động lưu nháp 2 tầng chống mất bài & khôi phục phiên thi (`BR_QUIZ_005`), tự động chấm điểm và áp dụng nguyên tắc *Highest Score Wins* (giữ điểm thi cao nhất). Hỗ trợ quy trình 2 bước: Màn hình Tổng quan bài thi (`GetQuizOverview` hiển thị kết quả cao nhất đã làm và trạng thái bản nháp đang dở mà không làm trôi đồng hồ) -> Chế độ Làm bài Tập trung (Full-Focus Mode).
* **Auto-Graded Lab:** Học viên tải file code lên -> Sandbox gửi tới Auto-Grader chạy Test Cases -> Trả về danh sách Pass/Fail test cases, log stdout/stderr và điểm số tức thì.
* **Bài tập Tự luận (`AssessmentService.GetMyPeerSubmissionStatus` & Peer-Review Sub-system):**
  1. **Nộp bài & Trạng thái Server-side:** Học viên nộp đường dẫn/bài tự luận (số lượt nộp/làm lại tối đa được cấu hình theo từng bài học qua `essay_max_attempts`, mặc định 3 lượt); toàn bộ trạng thái (`has_submission`, `is_graded`, `review_duty_status`, `peer_feedbacks`, `max_attempts`) được truy vấn trực tiếp qua `GetMyPeerSubmissionStatus` (không lưu bằng `localStorage`). Nếu học phần cấu hình `INSTRUCTOR_ONLY`, tab chấm chéo được ẩn hoàn toàn và bài nộp chờ Giảng viên/TA chấm trực tiếp.
  2. **Phân bổ công bằng Least-Reviewed First & Soft-Lock (`PEER_REVIEW`):** Chỉ khi học viên đã nộp bài và mở tab Chấm bài bạn học (`GetPeerReviewsToGrade`), hệ thống mới lazy-fetch danh sách bài ít lượt chấm nhất (khác mình, chưa chấm, chưa bị khóa) ưu tiên bài chưa có điểm rồi mới đến bài đã có điểm nếu cần, và khóa mềm 30 phút. Ngưỡng nghĩa vụ động tự điều chỉnh sau `cold_start_hours` theo $\min(\text{required\_peer\_reviews}, \text{completed} + \text{available})$ (`BR_PEER_001`, `BR_PEER_006`).
  3. **Tính điểm, Ẩn danh & Outlier:** Phản hồi bạn học hiển thị ẩn danh (`Bạn học #1`, `#2`...). Nếu có sự chênh lệch > 30.0% (với $\ge 3$ lượt chấm tính theo độ lệch so với trung vị), hệ thống tự động gắn cờ Outlier (`is_outlier = True`).
  4. **Ẩn điểm cho tới khi hoàn thành chấm chéo & Giải thoát kép (`BR_PEER_004`, `BR_PEER_010`):** Trong chế độ `PEER_REVIEW`, dù bài đã được chấm (`is_graded = True`), hệ thống chỉ báo *"Đã có điểm"* và **ẩn điểm số chi tiết, nguồn chấm, nhận xét Giảng viên/bạn học cũng như nút phúc khảo** cho tới khi học viên chấm đủ số lượt yêu cầu (`COMPLETED`) hoặc được miễn khi hết bài sau `cold_start_hours` (`WAIVED_EMPTY_POOL`).
  5. **Khiếu nại / Phúc khảo điểm (Grade Appeal):** Sau khi điểm được mở xem và trong vòng 7 ngày kể từ khi công bố điểm, học viên có thể gửi đơn phúc khảo để Giảng viên/TA xem xét và chấm lại.

### 3.6. Chứng nhận & Xác thực Thành tích (Verified Certificate & OpenBadges)
* **Cấp Chứng chỉ Xác minh (Verified Certificate):** Khi học viên có quyền Paid Mode hợp lệ, hoàn thành 100% bài học, đạt điểm Pass ở tất cả bài Graded items (>= 80%) và không còn khiếu nại/báo cáo chờ xử lý, hệ thống tự động phát hành Verified Certificate (an toàn đồng thời qua savepoint) và lưu cố định dữ liệu **Immutable Data Snapshot** (Tên học viên, Tên khóa học, Chữ ký) tại mốc cấp (`BR_CERT_001`, `BR_CERT_002`). Thu hồi chứng chỉ khóa học thành phần sẽ tự động thu hồi liên đới Chứng chỉ Chuyên ngành phụ thuộc (`BR_CERT_004`).
* **Mã xác minh công khai, Xác thực Chữ ký số RSA & Sinh QR Code In-Memory:** Mỗi chứng chỉ có đường dẫn công khai độc nhất (`/verify/CERT-XXXXXXXXXX`) thực hiện kiểm tra chữ ký số RSA-2048 (VC-JWT `RS256`) đối chiếu khóa công khai hiện hành & lịch sử của Tổ chức phát hành, kèm mã QR code sinh tự động trực tiếp dạng SVG/Data URI in-memory (0 bytes storage).
* **Xuất & Tải PDF Chứng chỉ (Verified Certificate PDF Export):** Endpoint `GET /api/v1/certificates/{certificate_id}/pdf` sinh tài liệu PDF chuẩn khổ **A4 Ngang (Landscape)** trực tiếp trong bộ nhớ (`reportlab` + `segno` QR code thật trỏ tới `{FRONTEND_URL}/verify/{certificate_id}`, font Tiếng Việt `DejaVu Sans`, nạp ảnh logo/chữ ký an toàn kèm fallback). Từ chối xuất PDF (`403`) nếu chứng chỉ đã bị thu hồi (`is_revoked = True`) hoặc `404` nếu không tồn tại. Học viên và nhà tuyển dụng có thể tải trực tiếp tại cổng xác minh `/verify/[certId]` hoặc tab Chứng chỉ trong `/my-learning`.
* **OpenBadges & LinkedIn Sharing:** Mỗi chứng chỉ có một `OpenBadgeCredential` chuẩn Open Badges 3.0 (`issuer`, `credentialSubject`, `achievement`, `criteria`) ký thành tệp `.jwt`, kiểm tra được trên công cụ độc lập của 1EdTech. Học viên chỉ cần 1 cú nhấp chuột để chia sẻ trực tiếp thành tích lên hồ sơ LinkedIn.
### 3.7. Đánh giá Khóa học & Trải nghiệm Hoàn thành (Course Rating, Review & Completion Modal)
* **Popup Chúc mừng Hoàn thành Khóa học (Course Completion Modal):** Khi tiến độ bài học đạt 100% và đạt đủ điều kiện Pass các bài kiểm tra, trình phát bài học `/learn/[courseId]` lập tức kích hoạt hiệu ứng pháo hoa và hiển thị Modal chúc mừng.
* **Nhận chứng chỉ trực tiếp (Direct Certificate Claim):** Nút *"Nhận chứng chỉ xác minh (Claim Certificate)"* trên Modal điều hướng trực tiếp học viên tới cổng xác thực công khai `/verify/[certId]`.
* **Đánh giá & Nhận xét Khóa học (Course Rating & Review):**
  * Học viên đạt tối thiểu 50% tiến độ bài học chọn điểm đánh giá từ 1 đến 5 sao (⭐) và nhập lời bình luận chi tiết (`BR_REVIEW_001`).
  * RPC `SubmitCourseReview` gửi thông tin đánh giá về Backend lưu trữ, phân loại cờ `is_verified_completer` và cập nhật trực tiếp cache CSAT trên `CourseModel` (`BR_REVIEW_002`).
  * Trang thông tin khóa học `/courses/[courseId]` tự động tổng hợp và hiển thị điểm sao trung bình (ví dụ: `4.8 ★ (1,250 lượt đánh giá)`) cùng danh sách các nhận xét của học viên khác kèm badge phân loại (`Verified Completer` vs `Active Learner Review`).

### 3.8. Phân hệ Thông báo Thời gian thực (Notification Sub-system)
* **Biểu tượng Quả chuông (`NotificationBell`):** Hiển thị trên thanh điều hướng Navbar với huy hiệu đếm số thông báo chưa đọc (`unread_count`), tự động cập nhật định kỳ bất đồng bộ (Polling 15 giây/lần qua RPC `GetUnreadCount`) và mở danh sách Popover chứa các thông báo mới nhất.
* **Trung tâm Thông báo (`/notifications`):** Màn hình quản lý tập trung hỗ trợ phân loại 4 loại thông báo thiết yếu, lọc chưa đọc, tính năng "Đánh dấu tất cả đã đọc" (`MarkAllAsRead`) và Deep Link chuyển hướng tới nội dung liên quan.
* **Ma trận & Tinh gọn 4 Luồng Thông báo Lõi (Notification Matrix Breakdown):**
  | Danh mục | Tên Tiếng Việt | Luồng nghiệp vụ phát sinh | Ví dụ nội dung thực tế |
  | :--- | :--- | :--- | :--- |
  | `ANNOUNCEMENT` | **Thông báo Khóa học** | **Giảng viên đăng thông báo lớp**: Cập nhật lịch livestream, dời hạn nộp bài, bài giảng mới. | *"Giảng viên đăng thông báo: Lịch Q&A tuần này dời sang tối thứ 6"*. |
  | `COMMUNITY` | **Thảo luận Diễn đàn** | **Có phản hồi bài viết/câu hỏi**: Giảng viên hoặc học viên khác trả lời câu hỏi thảo luận. | *"Giảng viên Andrew Ng đã phản hồi câu hỏi thảo luận của bạn"*. |
  | `SYSTEM` | **Duyệt Giảng viên** | **Phê duyệt Hồ sơ Giảng viên**: Super Admin duyệt quyền đăng ký làm Giảng viên. | *"Chúc mừng! Hồ sơ thẩm định năng lực giảng dạy của bạn đã được Super Admin phê duyệt"*. |
  | `ACADEMIC` | **Duyệt Hỗ trợ Tài chính** | **Kết quả duyệt Financial Aid**: Yêu cầu trợ cấp học bổng được chấp thuận. | *"Yêu cầu xin trợ cấp học bổng 100% cho khóa học Machine Learning đã được chấp thuận"*. |
* **Vòng đời Thông báo (Notification Lifecycle & Retention):**
  * *Khởi tạo:* Gắn liền với sự kiện nguồn và CHỈ ĐƯỢC TẠO khi giao dịch cơ sở dữ liệu gốc commit thành công (`BR_NOTIF_012`). Khởi tạo với `is_read = false`, `read_at = NULL`.
  * *Chưa đọc -> Đã đọc:* Khi người dùng nhấp vào thẻ thông báo hoặc nút "Đã đọc", cờ `is_read` cập nhật thành `true` và lưu lại thời điểm `read_at = UTC NOW` (`BR_NOTIF_007`).
  * *Lưu trữ & Tự động Xóa (Retention Policy):* Các thông báo đã đọc cũ hơn 90 ngày hoặc thông báo chưa đọc quá 365 ngày sẽ được hệ thống định kỳ lưu trữ (archive) hoặc xóa sạch để bảo đảm hiệu năng database (`BR_NOTIF_011`).
* **Quy tắc Đánh dấu Đã đọc (Read Rules):**
  * *Đơn lẻ:* Đánh dấu đọc từng thông báo trực tiếp qua `MarkAsRead(notification_ids)`.
  * *Hàng loạt:* Đánh dấu đọc tất cả `MarkAllAsRead(category_filter)` chỉ tác động lên các thông báo thuộc quyền sở hữu của chính người dùng hiện tại (`recipient_id == current_user.id`) (`BR_NOTIF_008`).
* **Quy tắc Hiển thị & Phân trang:**
  * *Sắp xếp:* Danh sách thông báo BẮT BUỘC hiển thị giảm dần theo thời gian tạo `created_at DESC` (mới nhất hiển thị trên cùng) (`BR_NOTIF_009`).
  * *Phân trang Token-based:* Tải dữ liệu theo trang qua con trỏ `page_token` và `page_size` (mặc định 20, tối đa 50) để tối ưu trải nghiệm và tải dữ liệu siêu tốc (`BR_NOTIF_010`).
* **Quy tắc Điều hướng Deep Link & An toàn liên kết:**
  * Mỗi thông báo chứa đường dẫn `action_url` trỏ chính xác tới đối tượng / bài duyệt gốc:
    * `ANNOUNCEMENT`: `/courses/[courseId]` (Trang tổng quan khóa học).
    * `COMMUNITY`: `/learn/[courseId]?tab=forum&threadId=[threadId]` (Bài viết thảo luận trên diễn đàn).
    * `SYSTEM`: `/become-an-instructor` (Trang xem kết quả Phê duyệt Hồ sơ Giảng viên).
    * `ACADEMIC`: `/billing?tab=financial-aid` (Trang quản lý & xem Đơn xin Hỗ trợ Tài chính đã được chấp thuận).
  * *Xử lý liên kết hỏng (Broken Link Graceful Fallback):* Nếu nội dung gốc đã bị gỡ bỏ hoặc xóa khỏi hệ thống, Frontend tự động điều hướng về màn hình danh sách tổng tương ứng kèm thông báo cảnh báo Toast: *"Nội dung này không còn tồn tại hoặc đã bị gỡ bỏ."*
* **Kiến trúc Kỹ thuật Điều phối Sự kiện (In-Memory Domain Event Bus & UUIDv7):**
  * *Tách rời Bounded Context (DDD Decoupling):* Các module nghiệp vụ (`assessment`, `catalog`, `certificate`, `identity`, `forum`) tuyệt đối không import trực tiếp `NotificationUseCase`. Sau khi commit transaction chính thành công, Use Case chỉ phát sinh `DomainEvent` (`QuizSubmittedDomainEvent`, `CertificateIssuedDomainEvent`, `InvitationSentDomainEvent`...) ra `EventBus` chung.
  * *Định danh Sự kiện Tuần tự (UUIDv7 RFC 9562):* Mọi Domain Event được gán `event_id` dạng **UUIDv7** (chứa 48-bit Unix timestamp mili-giây) đảm bảo khả năng tự sắp xếp theo thời gian (k-sortable) và tối ưu B-Tree indexing.
  * *Cô lập Lỗi Toàn diện (Fault Isolation):* `EventBus` thực thi các notification subscriber độc lập trong khối `try...except` an toàn; mọi sự cố tại tầng thông báo được ghi log và tuyệt đối không bao giờ làm gián đoạn hoặc rollback luồng nghiệp vụ cốt lõi của người dùng.
* **Chính sách Ưu tiên & Cài đặt Tùy chọn Nhận Thông báo (User Preferences):**
  * *Thông báo Bắt buộc (Mandatory):* Thông báo hệ thống `SYSTEM` (duyệt giảng viên) là BẮT BUỘC, luôn được phát tới người dùng mà không bị ảnh hưởng bởi tùy chọn cá nhân.
  * *Thông báo Tùy chọn (Configurable):* Người dùng có quyền bật/tắt nhận thông báo cho các danh mục `ANNOUNCEMENT`, `COMMUNITY`, `ACADEMIC` trên từng kênh (Nội sàn In-App, Email) thông qua Modal `NotificationPreferencesModal` (`BR_NOTIF_006`).

---

## 4. VAI TRÒ: TỔ CHỨC PHÁT HÀNH (PARTNER / ORGANIZATION ADMIN)

### 4.1. Quản lý Thương hiệu, Ký số RSA & OpenBadges (`/org/[slug]/settings` & `/org/[slug]/settings`)
* **Cấu hình Hồ sơ Tổ chức Self-Service:** Chủ sở hữu Tổ chức (`ORG_OWNER`) và Quản trị viên hệ thống (`SUPER_ADMIN`) cập nhật Tên tổ chức, Mô tả, Website, Logo, Banner, danh sách Tên miền Email ủy quyền (`allowed_domains`), chữ ký đại diện mặc định và danh sách nhiều người ký (Multi-Signatories) thông qua component dùng chung `frontend/src/components/partner/PartnerSelfServiceForm.tsx` gọi RPC `PartnerService.UpdatePartner`.
* **Xoay Khóa Ký số RSA-2048 & Lịch sử Khóa (`historical_public_keys`):** Cho phép `ORG_OWNER` chủ động xoay cặp khóa bất đối xứng qua `PartnerService.RotatePartnerKeyPair`. Khóa công khai cũ được lưu trữ bền vững trong cột PostgreSQL `partners.historical_public_keys` (`TEXT[]`), và hệ thống xuất tệp tĩnh `openbadges-issuer.json` chuẩn Open Badges 3.0 chứa đầy đủ mảng `verificationMethod` (`JsonWebKey`) (cả khóa hiện hành lẫn khóa lịch sử).
* **Tách biệt Ngữ cảnh Hiển thị & Tổ chức Phát hành (`issuer_partner_id`):** Các khóa học và chuỗi chuyên ngành thương mại công khai giữ `organization_id = "partner_community"` để hiển thị rộng rãi cho mọi học viên B2C, đồng thời lưu định danh pháp lý của trường/viện phát hành tại `issuer_partner_id` (`BR_PARTNER_003`).

### 4.2. Bảng Điều khiển Tổ chức Phân tách Theo Bounded Context (`/org/[slug]`)
* **Kiến trúc Truy vấn Song song Theo Bounded Context (DDD Multi-Service Aggregation):** Trang quản trị tổ chức gọi song song 6 RPC chuyên biệt thuộc đúng từng phân hệ sở hữu dữ liệu (không JOIN SQL chéo module ở tầng Application):
  * `IdentityService.GetOrganizationIdentityStats` & `IdentityService.ListOrganizationSeatHolders` (`proto/identity/v1/identity.proto`): Thống kê tổng thành viên, số giảng viên, lời mời đang chờ, hạn mức giấy phép (`used_seats / total_seats`), và danh sách phân trang học viên đang sử dụng Seat kèm trạng thái bảo vệ thu hồi (`can_revoke`, `revoke_reason_hint` theo `BR_ACCESS_003`).
  * `CatalogService.GetOrganizationCatalogStats` & `CatalogService.ListOrganizationCourseMetrics` (`proto/catalog/v1/catalog.proto`): Thống kê số lượng khóa học theo trạng thái (`PUBLISHED`, `PENDING_REVIEW`, `DRAFT`, `REJECTED`), điểm CSAT trung bình, và bảng phân trang hiệu quả khóa học (ghi danh, tỷ lệ hoàn thành, đánh giá, doanh thu). Cho phép `ORG_OWNER` phê duyệt (`APPROVE`) hoặc từ chối (`REJECT`) trực tiếp các khóa học thuộc tổ chức qua `CatalogService.ReviewCourse` (`BR_AUTH_006`).
  * `CertificateService.GetOrganizationCertificateStats` & `CertificateService.ListOrganizationCertificates` (`proto/certificate/v1/certificate.proto`): Tổng hợp số chứng chỉ đã cấp/đã thu hồi cho các khóa học của tổ chức và bảng tra cứu chứng chỉ phân trang phía máy chủ kèm liên kết xác minh công khai `/verify/[certId]`.
* **Cấp phát & Thu hồi Suất học Doanh nghiệp:** Hỗ trợ tự động cấp Seat khi người dùng đăng ký/đăng nhập qua email đã xác minh OTP/OAuth2 khớp `Partner.allowed_domains` (`CompleteRegistration`, `CompleteGoogleRegistration`, `GoogleLogin` — không tự gán cho `Register` chưa xác minh email), gửi lời mời cấp Seat qua email (`CreateInvitation` với `ENTERPRISE_SEAT`), và thu hồi hoàn quỹ Seat an toàn (`RevokeEnterpriseSeat`).
