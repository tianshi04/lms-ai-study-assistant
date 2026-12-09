# 06. BUSINESS INITIALIZATION & ONBOARDING OPERATIONS BLUEPRINT

Tài liệu này quy định **Toàn bộ Quy trình Vận hành Nghiệp vụ (Pure Business Workflows Blueprint)** của hệ thống **Coursera-style LMS**, hướng dẫn chi tiết cách các Tác nhân Nghiệp vụ (Super Admin, Organization Admin, Giảng viên, Học viên, Nhà tuyển dụng) phối hợp đưa hệ thống từ khi khởi tạo tổ chức đối tác đến khi phát hành chứng chỉ xác minh.

---

## 1. Sơ đồ Chuỗi Nghiệp vụ Vận hành (Business Operations Flow)

```mermaid
flowchart TD
    subgraph B1["1. Nghiệp vụ Khởi tạo & Quản trị Tổ chức (Partner Onboarding & Hub)"]
        B1_1["Super Admin khởi tạo Hồ sơ Đối tác B2B (Stanford, Google...)"]
        B1_2["Gán tài khoản đại diện với vai trò Organization Owner (ORG_OWNER)"]
        B1_3["Org Owner truy cập Hub (/org/[slug]) gửi lời mời thành viên INSTRUCTOR / MEMBER"]
        B1_4["Org Owner thiết lập Nhận diện Logo, Banner, Domain bảo chứng & Cặp khóa ECDSA P-256"]
    end

    subgraph B2["2. Nghiệp vụ Giảng viên & Khai thác Khóa học (Course Launch)"]
        B2_1["Giảng viên đăng ký Hồ sơ, Chức danh & Upload Chữ ký tay (/studio/settings)"]
        B2_2["Biên soạn Nội dung Khóa học (Video, Phụ đề VTT, Quiz Matrix, Rubrics)"]
        B2_3["Phân công Giảng viên đứng tên (owner_id) & Kiểm duyệt Phát hành (Publish)"]
    end

    subgraph B3["3. Nghiệp vụ Học viên & Kích hoạt Quyền học (Learner FTUE & Access)"]
        B3_1["Học viên đăng ký Tài khoản (Auto-Avatar) & Chọn Mục tiêu Học tập"]
        B3_2["Kích hoạt Quyền học Trả phí (Enterprise Key / Financial Aid / Individual Paid)"]
        B3_3["Cam kết Liêm chính Học thuật (Honor Code) & Thiết lập Lịch học Tuần"]
    end

    subgraph B4["4. Nghiệp vụ Cấp & Xác thực Chứng chỉ (Certificate & Verification)"]
        B4_1["Học viên hoàn thành 100% Tiến độ & Đạt điểm Bài kiểm tra >= 80%"]
        B4_2["Tự động ghép Logo Trường + Nét Chữ ký tay Giảng viên lên Bằng"]
        B4_3["Nhà tuyển dụng Tra cứu Mã Chứng chỉ / Quét QR Code Xác thực Công khai"]
    end

    B1 --> B2 --> B3 --> B4
```

---

## 2. NGHIỆP VỤ 1: Đăng ký & Cấu hình Tổ chức Đối tác (B2B Partner Onboarding & Hub)

Giai đoạn này thiết lập tư cách pháp lý, đại diện thương hiệu và phân quyền tự quản trị cho các Trường Đại học hoặc Tập đoàn hợp tác phát hành khóa học.

### 📋 Bảng Chi tiết Quy trình Nghiệp vụ Partner Onboarding & Hub:

| Bước | Vai trò Nghiệp vụ (Actor) | Thao tác Nghiệp vụ | Dữ liệu Đầu vào (Business Input) | Kết quả Nghiệp vụ (Business Outcome) |
| :---: | :--- | :--- | :--- | :--- |
| **1.1** | Super Admin | Khởi tạo Hồ sơ Đối tác B2B | Tên trường (*Stanford Online*), Slug (`stanford`), Tên miền ủy quyền (`["@stanford.edu"]`). | Tổ chức Đối tác được ghi nhận chính thức trên Nền tảng. |
| **1.2** | Super Admin | Bổ nhiệm Chủ sở hữu Tổ chức | Gán tài khoản đại diện với vai trò `Organization Owner` (`ORG_OWNER`). | Người đại diện Trường có toàn quyền tối cao quản lý hồ sơ và thành viên Tổ chức. |
| **1.3a** | Organization Owner | Quản lý & Tuyển dụng Thành viên | Đăng nhập `/org/stanford/members`, gửi lời mời Email với vai trò `INSTRUCTOR` hoặc `MEMBER`. | Tạo Lời mời `PENDING` kèm mã Token duy nhất và tự động xếp hàng gửi Email lời mời (`InvitationSentDomainEvent`) qua `email_outbox` tới cả email nội bộ lẫn email chưa có tài khoản. Chặn tự động nếu email đã là thành viên hoặc đã có lời mời chờ. |
| **1.3b** | Organization Owner | Theo dõi & Gửi lại Lời mời | Mở trang `/org/stanford/members`, sao chép Link Token chia sẻ, bấm **"Gửi lại Email"** (`ResendInvitation`) hoặc Hủy lời mời. | Người nhận bấm Link (`/invitations/[token]`) để gia nhập Tổ chức ngay lập tức hoặc đi qua luồng đăng ký/đăng nhập tự động quay lại trang lời mời. |
| **1.4** | Organization Owner | Thiết lập Nhận diện Thương hiệu | Mở `/org/stanford/settings`, tải lên Logo chính thức, Banner bìa, Website, Tên miền ủy quyền. | Cập nhật nhãn hiệu công khai và cấu hình tự động phân bổ Suất học Enterprise Seat cho sinh viên theo domain email (`@stanford.edu`). |
| **1.5** | Organization Owner | Khởi tạo / Xoay Khóa Ký số | Chọn *"🔄 Tạo Cặp Khóa Ký số Mới"* trên Admin/Org Portal. | Hệ thống cấp Cặp khóa ECDSA P-256 mới. Khóa cũ tự động lưu vết vào danh sách lịch sử. |
| **1.6** | Organization Owner | Ủy quyền Xác thực Tên miền | Bấm *"📥 Tải xuống File openbadges-issuer.json"* dán lên `https://stanford.edu/.well-known/openbadges-issuer.json`. | Minh chứng kỹ thuật công khai việc Trường ủy quyền ký số cho Nền tảng mà không cần máy chủ riêng. |

---

## 3. NGHIỆP VỤ 2: Hồ sơ Giảng viên, Biên soạn & Phát hành Khóa học (Course Launch)

Giai đoạn này đảm bảo chất lượng chuyên môn bài giảng và sự bảo chứng trực tiếp từ đội ngũ Giáo sư / Giảng viên đứng lớp.

### 📋 Bảng Chi tiết Quy trình Nghiệp vụ Course Launch:

| Bước | Vai trò Nghiệp vụ (Actor) | Thao tác Nghiệp vụ | Dữ liệu Đầu vào (Business Input) | Kết quả Nghiệp vụ (Business Outcome) |
| :---: | :--- | :--- | :--- | :--- |
| **2.1a** | Học viên (Learner) | Nộp Đơn đăng ký Giảng viên cá nhân | Đăng nhập `/become-an-instructor`, điền Chức danh, Bio, Link LinkedIn, File CV (.pdf) & Link Video giảng demo. | Đơn xin cấp quyền được khởi tạo ở trạng thái `PENDING_REVIEW`. |
| **2.1b** | Super Admin | Kiểm duyệt & Thẩm định Hồ sơ | Xem xét năng lực trên Admin Portal (`/admin/applications`) và chọn Phê duyệt (**Approve**). | Tài khoản chuyển vai trò `USER_ROLE_INSTRUCTOR`, hệ thống tự động gán vào Partner Mặc định **`Coursera Project Network`** (`partner_id = "partner_community"`). |
| **2.1c** | Giảng viên | Cấu hình Hồ sơ & Chữ ký tay | Đăng nhập `/studio/settings`, điền Chức danh khoa học (*GS. Andrew Ng - Senior AI Expert*) & Upload nét ký tay PNG. | Mẫu chữ ký tay điện tử sẵn sàng để nhúng lên chứng chỉ sau này (`BR_CERT_002`). |
| **2.2** | Giảng viên | Xây dựng Cấu trúc Học tập | Tạo Tuần học (Week 1, Week 2), đăng Video kèm Phụ đề VTT, soạn Bài đọc và Ma trận Quiz. | Khung chương trình bài giảng hoàn thiện dưới dạng Bản nháp (Draft). |
| **2.3** | Giảng viên | Cấu hình Rubric & Peer Review | Nhập tiêu chí chấm điểm tự luận/dự án (Rubric Criteria) và số lượng bài chấm bắt buộc ($N=3$). | Bộ bài tập thực hành & chấm chéo sẵn sàng vận hành. |
| **2.4** | Organization Owner | Phân công Giảng viên phụ trách | Gán Giảng viên chính (`owner_id`) và Giảng viên đồng giảng dạy (`co_instructor_ids`). | Xác định tư cách Giảng viên đứng tên đại diện trên Chứng chỉ (`BR_CATALOG_001`). |
| **2.5** | Giảng viên | Gửi Yêu cầu Phê duyệt (`Submit for Launch`) | Bấm nút *"Submit for Launch"* (Pre-submit checklist PASS). | Khóa học chuyển sang trạng thái **`PENDING_REVIEW`** và tạm khóa quyền chỉnh sửa (Read-only `BR_CATALOG_003`). |
| **2.6** | Organization Owner / Reviewer | Màn hình Kiểm duyệt (*Course Reviewer Portal*) | Xem trước dưới chế độ Học viên (*Student Preview Mode*). | Đánh giá chất lượng thực tế video, phụ đề VTT, bài thi thi thử và bài tập dự án. |
| **2.7** | Organization Owner / Reviewer | Phê duyệt hoặc Từ chối (*Approve / Reject*) | Bấm *"Approve & Publish"* hoặc *"Reject"* kèm Feedback lý do. | Nếu Approve: Khóa học chuyển sang **`PUBLISHED`** mở bán công khai. Nếu Reject: Khóa học về **`DRAFT`** kèm góp ý để Giảng viên sửa lại. |


---

## 4. NGHIỆP VỤ 3: Học viên Đăng ký, Kích hoạt Quyền học & Làm bài (Learner Access & FTUE)

Giai đoạn trải nghiệm của Học viên từ khi mở tài khoản đến khi học tập và tuân thủ các quy chế học thuật.

### 📋 Bảng Chi tiết Quy trình Nghiệp vụ Learner Access:

| Bước | Vai trò Nghiệp vụ (Actor) | Thao tác Nghiệp vụ | Dữ liệu Đầu vào (Business Input) | Kết quả Nghiệp vụ (Business Outcome) |
| :---: | :--- | :--- | :--- | :--- |
| **3.1** | Học viên | Đăng ký Tài khoản mới | Đăng ký bằng **Email OTP 2 bước** (`SendEmailOtp` -> `VerifyEmailOtp` -> `CompleteEmailRegistration`) hoặc Google Single Sign-On (SSO). | Khởi tạo tài khoản, kích hoạt Ảnh đại diện cá nhân hóa DiceBear (`BR_AUTH_003`) và tự động xếp hàng gửi Email Chào mừng (`handle_user_registered`). |
| **3.2** | Học viên | Đăng ký Chế độ Học tập | Chọn Audit Mode (Miễn phí) hoặc Nâng cấp Paid Mode (Qua Thẻ cá nhân, Mã Enterprise Key, hoặc Đơn Financial Aid). | Mở khóa toàn bộ Bài kiểm tra tính điểm, Bài tập thực hành và Quyền nhận Chứng chỉ. |
| **3.3** | Học viên / Admin | Quản lý Suất học Enterprise | Nhập mã Enterprise Key tài trợ từ Doanh nghiệp/Trường học. | Tự động hưởng quyền Paid Mode mà không tốn chi phí. Cho phép thu hồi & tái cấp suất học nếu trễ học (`BR_ACCESS_003`). |
| **3.4** | Học viên | Cam kết Honor Code | Tích chọn cam kết *"Academic Honor Code"* trước bài thi đầu tiên. | Ghi nhận cam kết liêm chính học thuật (`BR_HONOR_001`). |
| **3.5** | Học viên | Học tập & Đặt lại Hạn nộp | Học bài theo đợt học tuần. Nếu bận, bấm *"Reset my deadlines"*. | Chuyển lịch học sang đợt tiếp theo mà không bị trừ điểm thi hay phạt tiến độ. |

---

## 5. NGHIỆP VỤ 4: Phát hành Chứng chỉ Verified Certificate & Xác thực Công khai (Certificate Verification)

Giai đoạn tự động hóa quy trình đánh giá kết quả và phát hành chứng chỉ số hóa xác thực công khai.

### 📋 Bảng Chi tiết Quy trình Nghiệp vụ Certificate & Verification:

| Bước | Vai trò Nghiệp vụ (Actor) | Thao tác Nghiệp vụ | Dữ liệu Đầu vào (Business Input) | Kết quả Nghiệp vụ (Business Outcome) |
| :---: | :--- | :--- | :--- | :--- |
| **4.1** | Học viên | Hoàn thành Khóa học | Đạt 100% Tiến độ xem bài & Đạt điểm tất cả Bài kiểm tra Graded Items >= 80%. | Tự động kích hoạt Động cơ Cấp chứng chỉ (`BR_CERT_001`). |
| **4.2** | Hệ thống LMS | Tự động Cấp Chứng chỉ & Gửi Email | Khóa thông tin cố định (Immutable Snapshot) Tên học viên, Tên khóa học, Logo trường, Chữ ký tay Giảng viên. | Ghi nhận bản ghi `VerifiedCertificate` công khai, sinh mã Hash độc nhất (VD: `CERT-DEMO12345`) và tự động gửi Email chúc mừng kèm link xác thực & tải PDF (`handle_certificate_issued`). |
| **4.3** | Học viên | Xem & Chia sẻ Bằng cấp | Truy cập Danh sách Chứng chỉ (`/certificates`) hoặc Trang Xác thực (`/verify/[certId]`). | Xem tờ Chứng chỉ trang trọng có hiển thị Logo Trường, Khối Chữ ký tay Giảng viên & Mã QR Code. |
| **4.4** | Nhà tuyển dụng | Tra cứu & Xác minh Kỹ thuật | Nhập Mã chứng chỉ hoặc Quét mã QR bằng Camera điện thoại. | Kiểm tra tính chính xác của bằng cấp, đối chiếu chữ ký số ECDSA P-256 và dữ liệu OpenBadges JSON-LD. |

> [!NOTE]
> Dữ liệu danh mục mẫu đầy đủ (20 logo đối tác và 22 chữ ký giảng viên PNG chuẩn hóa trên MinIO S3 cùng bộ khóa học, bài thực hành, kiểm định và chứng chỉ mẫu) được nạp idempotent thông qua `backend/src/seed.py` (`python -m src.seed --full`) và tự động đồng bộ sau mỗi lần triển khai.

---
*Tài liệu tập trung 100% vào Quy trình Nghiệp vụ Vận hành, đồng bộ với Quy tắc Nghiệp vụ (`docs/04_business_rules.md`) và Tiêu chuẩn OpenBadges 2.0/3.0.*
