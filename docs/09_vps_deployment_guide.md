# Hướng Dẫn Triển Khai Hệ Thống Trên VPS (All-in-One Docker Stack)

Tài liệu này hướng dẫn chi tiết quy trình triển khai toàn bộ hệ thống LMS trên máy chủ ảo (VPS) theo kiến trúc **Docker Compose toàn phần (All-in-One)** kết hợp **Caddy Reverse Proxy tự động cấp phát SSL/TLS** và **CI/CD tự động cập nhật qua GitHub Actions**.

---

## 1. Yêu Cầu Hạ Tầng VPS

- **Hệ điều hành**: Ubuntu 22.04 LTS / 24.04 LTS hoặc Debian 12.
- **Cấu hình tối thiểu**:
  - CPU: 2 Cores
  - RAM: 2 GB - 4 GB (Đã tối ưu chạy pre-built image từ GHCR nên không tốn RAM build code).
  - Dung lượng ổ cứng: Tối thiểu 20GB SSD/NVMe.
- **Tên miền hoặc Địa chỉ IP**:
  - Có tên miền: Bản ghi DNS `A` trỏ về IP công khai của VPS (ví dụ: `lms.yourdomain.com -> 103.x.x.x`).
  - Chưa có tên miền: Sử dụng trực tiếp địa chỉ IP hoặc tên miền miễn phí `sslip.io` (xem chi tiết ở Mục 4).
  - Mở các port tường lửa (Firewall / UFW): `80/tcp`, `443/tcp`, `443/udp` (cho HTTP/3 QUIC).

---

## 2. Chuẩn Bị Môi Trường Trên VPS (Thực Hiện 1 Lần)

Cài đặt Docker và khởi tạo thư mục dự án:

```bash
# 1. Cập nhật hệ thống
sudo apt update && sudo apt upgrade -y

# 2. Cài đặt các gói phụ thuộc
sudo apt install -y curl ufw

# 3. Cài đặt Docker engine chính thức
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER

# 4. Kích hoạt tường lửa UFW
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw enable

# 5. Tạo thư mục làm việc cho dự án (KHÔNG CẦN GIT CLONE)
mkdir -p /root/lms
cd /root/lms
```

---

## 3. Kiến Trúc Dịch Vụ Trong Docker Compose

Tất cả các thành phần được đóng gói và kết nối an toàn qua mạng nội bộ Docker (`coursera_network`). Chỉ có **Caddy** mở cổng `80` và `443` ra Internet công cộng:

```text
[ Internet Client ]
       │  (HTTPS :443 / HTTP :80)
       ▼
 ┌──────────────┐
 │    Caddy     │ (Tự động cấp SSL, Edge Rate Limiter mholt/caddy-ratelimit, nén zstd/gzip, HTTP/3)
 └──────┬───────┘
        │
        ├─► /                                 ──► Next.js Frontend (:3000)
        ├─► /_next/static/* (Immutable Cache) ──► Next.js Frontend (:3000)
        ├─► /rpc/*, /copilotkit/*, /api/ai/*  ──► Next.js Frontend (:3000, streaming)
        ├─► /rum/* (Browser RUM & Replay)     ──► OpenObserve (:5080)
        ├─► /api/*                            ──► Python Backend API (:8000)
        └─► /coursera-assets/* (Video/Stream) ──► Python Backend API (:8000)
                                                        │
              ┌───────────────────────┬─────────────────┼─────────────────┐
              ▼                       ▼                 ▼                 ▼
       PostgreSQL 17              MinIO S3           Redis 7         OpenObserve
      (+ pgvector :5432)       (Storage :9000)    (Cache :6379)    (OTLP gRPC :5081)
```

- **Database Migration**: Service `migration` chạy tự động lệnh `alembic upgrade head` mỗi khi khởi động stack trước khi backend nhận request.
- **Sandbox chấm bài lập trình**: Service `sandbox` chạy code của học viên trong container riêng (`network_mode: none`, chỉ đọc, 256MB RAM mỗi lần chạy). Backend gửi bài qua Unix socket trên volume `sandbox_socket`, không cần quyền truy cập Docker daemon.
- **Bảo mật cơ sở dữ liệu & quản trị**: PostgreSQL, MinIO, Redis và giao diện quản trị OpenObserve (`:5080`) chỉ bind vào `127.0.0.1` trên VPS (ngăn ngừa hoàn toàn nguy cơ brute-force từ Internet; truy cập an toàn qua SSH Port Forwarding `ssh -L 5080:localhost:5080 root@<ip>`).
- **OpenObserve All-in-One Observability (Rust)**: Giải pháp giám sát hợp nhất thu thập **Backend OpenTelemetry Traces + Metrics** (qua cổng gRPC `:5081`) và **Frontend Browser RUM, Core Web Vitals, Error Logs & Session Replay** (qua đường dẫn `/rum/*` trên cùng domain, chống AdBlock và không cần cấu hình CORS).
- **Bảo toàn dữ liệu (Data Persistence)**: Toàn bộ dữ liệu PostgreSQL, video MinIO, cache Redis và dữ liệu giám sát OpenObserve được lưu ở Docker Named Volumes (`postgres_data`, `minio_data`, `redis_data`, `openobserve_data`). Khi cập nhật image mới hoặc khởi động lại container, **dữ liệu không bao giờ bị mất hay bị reset**.
- **Kiểm soát Tần suất Biên (Edge Rate Limiting - mholt/caddy-ratelimit)**: Caddy được build từ `caddy/Dockerfile` tích hợp sẵn module rate-limiting theo địa chỉ IP (`{client_ip}`), chia thành 5 zones:
  - `otp_zone`: 5 requests / phút / IP cho các endpoint Email OTP (`SendEmailOtp`, `VerifyEmailOtp`) chống spam/quét mã OTP.
  - `auth_zone`: 20 requests / phút / IP cho `/rpc/identity.v1.IdentityService/*`, `/api/auth/*` (chống brute-force / credential stuffing).
  - `ai_zone`: 30 requests / phút / IP cho `/copilotkit/*` và `/api/ai/*` (bảo vệ hạn ngạch và chi phí LLM).
  - `api_zone`: 150 requests / phút / IP cho toàn bộ `/rpc/*` và `/api/*`.
  - `global_zone`: 600 requests / phút / IP cho toàn hệ thống (ngoại trừ tài nguyên tĩnh `/_next/static/*`, hỗ trợ dung sai mạng NAT).
  - Tích hợp `ipv6_prefix 64` trên toàn bộ các zone để ngăn chặn nguy cơ xoay vòng IP trong dải IPv6 subnet.
  - Khi vượt ngưỡng, Caddy trả HTTP 429 dạng JSON chuẩn (`code: resource_exhausted`) cho `/rpc/*`, `/api/*`, `/copilotkit/*` và trang HTML thông báo thân thiện cho các route giao diện web, kèm header `Retry-After`.
- **Hàng đợi Outbound Email (`email_outbox` + Worker nền)**: Backend tự động chạy background worker đọc bảng `email_outbox` trong PostgreSQL (`FOR UPDATE SKIP LOCKED`, exponential backoff 4 lần) để gửi Email OTP, lời mời tổ chức/khóa học, chứng chỉ, biên lai thanh toán và thông báo từ bảng quản trị `/admin/emails`. Hỗ trợ `SMTP` (Mailpit ở local, Gmail App Password / Resend SMTP / SES / Brevo ở VPS) hoặc `Resend HTTPS API`.

---

## 4. Thiết Lập Triển Khai Ban Đầu Trên VPS (Chỉ cần 3 File)

Trên VPS, bạn **hoàn toàn không cần clone mã nguồn**. Thư mục `/root/lms` chỉ cần đúng 3 file:

```text
/root/lms/
 ├── .env                 # File biến môi trường chứa mật khẩu
 ├── Caddyfile            # File cấu hình reverse proxy
 └── docker-compose.yml   # File compose khởi chạy dịch vụ
```

### Bước 1: Tạo file cấu hình môi trường `.env`

Tạo file `/root/lms/.env`:
```bash
nano /root/lms/.env
```
Dán nội dung cấu hình mẫu:
```env
# --- 1. TÊN MIỀN HOẶC IP ---
# Cách A (Có domain chính thức):
DOMAIN=lms.yourdomain.com

# Cách B (Chưa có domain, muốn có SSL HTTPS miễn phí tự động qua sslip.io):
# Thay các dấu chấm trong IP của bạn bằng dấu gạch ngang (ví dụ IP: 103.12.34.56):
# DOMAIN=103-12-34-56.sslip.io

# Cách C (Chưa có domain, chỉ dùng IP thuần qua HTTP cổng 80):
# DOMAIN=http://103.12.34.56

# --- 2. CƠ SỞ DỮ LIỆU POSTGRESQL ---
POSTGRES_USER=coursera_admin
POSTGRES_PASSWORD=MatKhauDatabaseManh_123456
POSTGRES_DB=coursera_lms

# --- 3. LƯU TRỮ TỆP S3 MINIO ---
MINIO_ROOT_USER=minio_admin
MINIO_ROOT_PASSWORD=MatKhauMinioManh_123456

# --- 4. GIÁM SÁT HỆ THỐNG OPENOBSERVE (LOGS, METRICS, TRACES, RUM) ---
ZO_ROOT_USER_EMAIL=admin@coursera.local
ZO_ROOT_USER_PASSWORD=MatKhauOpenObserveManh_123456
# Sau khi đăng nhập OpenObserve UI (http://localhost:5080 -> Ingestion -> RUM), dán Client Token vào đây:
OPENOBSERVE_CLIENT_TOKEN=

# --- 5. BẢO MẬT & AI COPILOTKIT ---
JWT_SECRET=chuoi_ky_tu_bi_mat_jwt_khoang_32_ky_tu_tro_len_ngau_nhien
GOOGLE_API_KEY=your_gemini_api_key_o_day
COPILOT_MODEL=google/gemini-3.5-flash-lite
# Tùy chọn model riêng cho AI Import câu hỏi (mặc định dùng COPILOT_LEARN_MODEL hoặc COPILOT_MODEL):
COPILOT_IMPORT_MODEL=
COPILOT_IMPORT_CONCURRENCY=
GOOGLE_CLIENT_ID=your_google_client_id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your_google_client_secret

# --- 6. ĐƯỜNG DẪN DOCKER IMAGE TRÊN GHCR ---
FRONTEND_IMAGE=ghcr.io/<your-username>/<your-repo>/frontend:latest
BACKEND_IMAGE=ghcr.io/<your-username>/<your-repo>/backend:latest
CADDY_IMAGE=ghcr.io/<your-username>/<your-repo>/caddy:latest

# --- 7. HỆ THỐNG GỬI EMAIL GIAO DỊCH (OUTBOUND MAIL) ---
# Nếu VPS dùng IP/sslip.io (chưa có domain riêng): khuyến nghị Gmail App Password hoặc Gmail SMTP Relay
# Nếu đã mua tên miền chính thức: dùng Resend/Brevo SMTP (smtp.resend.com:465) kèm bản ghi DNS SPF/DKIM/DMARC
EMAIL_PROVIDER=smtp
EMAIL_FROM_ADDRESS=your_sender@yourdomain.com
EMAIL_FROM_NAME=LMS AI Platform
EMAIL_REPLY_TO=support@yourdomain.com
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USERNAME=your_sender@gmail.com
SMTP_PASSWORD=your_16_char_app_password
SMTP_STARTTLS=true
SMTP_USE_TLS=false
# Tùy chọn Resend HTTP API nếu VPS chặn port SMTP 587/465 (đặt EMAIL_PROVIDER=resend):
RESEND_API_KEY=
```

> [!TIP]
> **Lưu ý chọn SMTP theo tên miền**: Khi đang dùng địa chỉ dạng `*.sslip.io` (chưa sở hữu domain gốc để cấu hình bản ghi DNS **SPF / DKIM / DMARC**), hãy sử dụng `smtp.gmail.com` với **App Password** làm relay gửi mail thử nghiệm. Khi đã có tên miền thật, chuyển sang **Resend / Amazon SES / Brevo SMTP** và xác thực đầy đủ SPF, DKIM, DMARC trên nhà cung cấp DNS để email luôn vào Hộp thư đến (Inbox).

> [!IMPORTANT]
> **Nguyên tắc khởi tạo Database lần đầu**: PostgreSQL Docker sẽ đọc `POSTGRES_USER` và `POSTGRES_PASSWORD` để tạo tài khoản superuser **duy nhất trong lần khởi động đầu tiên** khi ổ cứng database đang trống. Hãy điền mật khẩu mong muốn vào file `.env` trước khi khởi động stack.

### Bước 2: Tải `docker-compose.yml` và `Caddyfile` về VPS

Bạn chỉ cần tải trực tiếp 2 file này từ repository:
```bash
# Tải docker-compose.yml
curl -fsSL https://raw.githubusercontent.com/<your-username>/<your-repo>/main/docker-compose.yml -o /root/lms/docker-compose.yml

# Tải Caddyfile
curl -fsSL https://raw.githubusercontent.com/<your-username>/<your-repo>/main/Caddyfile -o /root/lms/Caddyfile
```

### Bước 3: Khởi động hệ thống
```bash
cd /root/lms
docker compose pull
docker compose up -d
```

### Bước 4: Nạp dữ liệu Demo E2E an toàn (Không mất dữ liệu cũ)

Để đẩy bộ dữ liệu **Demo E2E kiểm duyệt chặt** (2 khóa học 1 tuần đủ cả 6 loại học liệu: Video, Bài đọc, Luyện tập, Lab Python, Tự luận, Kiểm tra cuối khóa) lên VPS mà **tuyệt đối không xóa/ghi đè dữ liệu hiện có**:

```bash
# Nạp / cập nhật bộ Demo E2E (idempotent upsert theo namespace demo-e2e-*, an toàn 100% trên production)
docker compose exec -T backend python -m src.seed --demo

# Tùy chọn truyền link YouTube tự chọn cho bài Video trên khóa DRAFT (để demo tạo phụ đề & dịch AI):
docker compose exec -T backend python -m src.seed --demo --demo-video-url "https://www.youtube.com/watch?v=YOUR_VIDEO_ID"

# Sau buổi demo, tua ngược RIÊNG trạng thái của bộ demo-e2e-* về mốc sẵn sàng demo lại (không ảnh hưởng dữ liệu khác):
docker compose exec -T backend python -m src.seed --demo --demo-reset
```

*(Nếu thực sự muốn nạp bộ dữ liệu mở rộng 151 khóa học mẫu, vẫn có thể chạy thủ công `docker compose exec -T backend python -m src.seed --full`, nhưng lệnh này không còn tự động chạy trong CI/CD để tránh làm lẫn dữ liệu trên VPS.)*

---

## 5. Tự Động Hóa Triển Khai (CI/CD với GitHub Actions)

File workflow `.github/workflows/deploy.yml` đã được tích hợp sẵn chu trình Continuous Deployment (CD). Mỗi khi có code mới hợp nhất vào `main`:
1. GitHub Actions tự động build 3 image `frontend`, `backend`, và `caddy`.
2. Đẩy 3 image lên GitHub Container Registry (`ghcr.io`).
3. Dùng giao thức SCP copy đè các file `docker-compose.yml`, `Caddyfile`, và thư mục `caddy/` mới nhất sang `/root/lms` trên VPS.
4. Tự động SSH vào VPS chạy `docker compose pull && docker compose up -d --remove-orphans && docker compose up -d --force-recreate --no-deps frontend && docker compose restart caddy` (giữ nguyên 100% dữ liệu PostgreSQL hiện có, không tự động chạy `--full` seed).
5. Tự động dọn dẹp các layer Docker cũ bằng `docker image prune -f` để chống tràn ổ cứng VPS.

> [!NOTE]
> **Khi chưa có VPS**: Pipeline có cơ chế kiểm tra an toàn `if: secrets.VPS_HOST != ''`. Nếu bạn chưa khai báo Secret `VPS_HOST`, GitHub Actions vẫn build và push image lên GHCR bình thường (hiện tích xanh `✓`) và **tự động bỏ qua (Skip)** bước deploy sang VPS mà không gây lỗi.

### Các Bước Cấu Hình SSH Key (Thực Hiện 1 Lần Khi Có VPS):

1. **Trên VPS**: Tạo cặp SSH Key riêng cho GitHub Actions:
   ```bash
   ssh-keygen -t ed25519 -C "github-actions-deploy" -f ~/.ssh/github_actions -N ""
   cat ~/.ssh/github_actions.pub >> ~/.ssh/authorized_keys
   chmod 600 ~/.ssh/authorized_keys
   ```
2. **Lấy nội dung Private Key**:
   ```bash
   cat ~/.ssh/github_actions
   ```
   *(Copy toàn bộ nội dung từ `-----BEGIN OPENSSH PRIVATE KEY-----` đến `-----END OPENSSH PRIVATE KEY-----`).*
3. **Trên trang GitHub Repository**:
   - Vào repository $\rightarrow$ **Settings** $\rightarrow$ **Secrets and variables** $\rightarrow$ **Actions** $\rightarrow$ bấm **New repository secret**:
     - `VPS_HOST`: Địa chỉ IP của VPS (ví dụ: `103.12.34.56`).
     - `VPS_USERNAME`: User đăng nhập (ví dụ: `root`).
     - `VPS_SSH_KEY`: Dán nội dung private key vừa copy ở trên.
     - `VPS_PROJECT_PATH`: `/root/lms`

---

## 6. Các Lệnh Quản Trị Hệ Thống Thường Dùng Trên VPS

| Thao tác | Lệnh |
| :--- | :--- |
| **Xem logs tất cả dịch vụ** | `docker compose logs -f` |
| **Xem logs riêng cho Caddy** | `docker compose logs -f caddy` |
| **Xem logs riêng cho Backend** | `docker compose logs -f backend` |
| **Xem logs riêng cho Frontend** | `docker compose logs -f frontend` |
| **Xem logs riêng cho OpenObserve** | `docker compose logs -f openobserve` |
| **Mở giao diện OpenObserve UI qua SSH Tunnel** | `ssh -L 5080:localhost:5080 root@<ip-vps>` (sau đó mở `http://localhost:5080`) |
| **Khởi động lại toàn bộ** | `docker compose restart` |
| **Dừng toàn bộ hệ thống** | `docker compose down` |
| **Kiểm tra trạng thái container** | `docker compose ps` |
| **Chạy Alembic migration thủ công** | `docker compose run --rm migration` |
| **Ký huy hiệu Open Badges 3.0 cho chứng chỉ chưa có** (chạy một lần sau khi nâng cấp) | `docker compose exec backend python -m src.scripts.sign_open_badges` |
| **Dọn dẹp image cũ giải phóng dung lượng** | `docker image prune -f` |
