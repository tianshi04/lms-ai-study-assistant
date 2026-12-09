from dataclasses import dataclass

from jinja2 import Environment, select_autoescape

_jinja_env = Environment(
    autoescape=select_autoescape(
        enabled_extensions=("html", "xml"),
        default_for_string=True,
        default=True,
    )
)

_BASE_HTML = """<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{{ subject }}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f7fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f4f7fb;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#ffffff;border-radius:16px;border:1px solid #e2e8f0;overflow:hidden;box-shadow:0 4px 16px rgba(15,23,42,0.06);">
          <tr>
            <td style="background:linear-gradient(135deg,#2563eb,#1d4ed8);padding:24px 32px;color:#ffffff;">
              <table role="presentation" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="width:40px;height:40px;background-color:rgba(255,255,255,0.18);border-radius:10px;text-align:center;vertical-align:middle;font-size:20px;line-height:40px;">
                    🎓
                  </td>
                  <td style="padding-left:12px;">
                    <div style="font-size:18px;font-weight:800;letter-spacing:-0.02em;color:#ffffff;">{{ brand_name }}</div>
                    <div style="font-size:12px;color:#dbeafe;margin-top:2px;">{{ header_subtitle }}</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              {% if badge_label %}
              <div style="display:inline-block;padding:4px 12px;border-radius:999px;background-color:#eff6ff;color:#1d4ed8;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:16px;">
                {{ badge_label }}
              </div>
              {% endif %}
              <h1 style="margin:0 0 12px;font-size:20px;line-height:1.35;font-weight:700;color:#0f172a;">
                {{ heading }}
              </h1>
              {{ body_content | safe }}
              {% if action_url and action_label %}
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:24px 0 8px;">
                <tr>
                  <td style="border-radius:10px;background-color:#2563eb;">
                    <a href="{{ action_url }}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px;">
                      {{ action_label }}
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin:12px 0 0;font-size:12px;color:#64748b;word-break:break-all;">
                Nếu nút bấm không hoạt động, hãy sao chép liên kết sau vào trình duyệt:<br>
                <a href="{{ action_url }}" style="color:#2563eb;text-decoration:underline;">{{ action_url }}</a>
              </p>
              {% endif %}
            </td>
          </tr>
          <tr>
            <td style="background-color:#f8fafc;padding:20px 32px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b;line-height:1.6;">
              <div style="font-weight:600;color:#334155;">{{ brand_name }}</div>
              <div>Email này được gửi tự động từ hệ thống đào tạo trực tuyến {{ brand_name }}.</div>
              {% if unsubscribe_url %}
              <div style="margin-top:6px;">
                <a href="{{ unsubscribe_url }}" style="color:#2563eb;text-decoration:underline;">Quản lý tùy chọn nhận thông báo qua Email</a>
              </div>
              {% endif %}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
"""

_OTP_BODY = """
<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#334155;">
  Xin chào, bạn vừa yêu cầu mã xác thực cho thao tác <strong>{{ purpose_label }}</strong> trên <strong>{{ brand_name }}</strong>.
</p>
<div style="margin:20px 0;padding:20px;background-color:#f8fafc;border:1px dashed #93c5fd;border-radius:12px;text-align:center;">
  <div style="font-size:12px;font-weight:600;color:#64748b;text-transform:uppercase;letter-spacing:0.08em;margin-bottom:8px;">Mã xác thực OTP</div>
  <div style="font-family:'Courier New',Courier,monospace;font-size:32px;font-weight:800;letter-spacing:0.35em;color:#1d4ed8;">{{ otp_code }}</div>
</div>
<p style="margin:0;font-size:13px;line-height:1.6;color:#475569;">
  Mã có hiệu lực trong <strong>{{ expires_minutes }} phút</strong> và chỉ sử dụng được một lần. Tuyệt đối không chia sẻ mã này cho bất kỳ ai.
</p>
"""

_INVITATION_BODY = """
<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#334155;">
  <strong>{{ inviter_name }}</strong> đã gửi cho bạn lời mời tham gia <strong>{{ target_name }}</strong> ({{ invitation_type_label }}) với vai trò <strong>{{ role_label }}</strong>.
</p>
{% if personal_message %}
<div style="margin:16px 0;padding:14px 16px;background-color:#f8fafc;border-left:4px solid #2563eb;border-radius:0 8px 8px 0;font-size:14px;font-style:italic;color:#334155;">
  "{{ personal_message }}"
</div>
{% endif %}
<p style="margin:0;font-size:13px;line-height:1.6;color:#475569;">
  Lời mời có hiệu lực trong <strong>{{ expires_days }} ngày</strong>. Hãy nhấn nút bên dưới để xem chi tiết và phản hồi lời mời.
</p>
"""

_CERTIFICATE_BODY = """
<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#334155;">
  Xin chúc mừng <strong>{{ recipient_name }}</strong>! Bạn đã hoàn thành xuất sắc 100% chương trình học và đạt điều kiện cấp chứng chỉ khóa học <strong>{{ course_title }}</strong>.
</p>
<div style="margin:16px 0;padding:16px;background-color:#f0fdf4;border:1px solid #bbf7d0;border-radius:12px;">
  <div style="font-size:12px;color:#15803d;font-weight:700;text-transform:uppercase;">Mã xác thực chứng chỉ</div>
  <div style="font-family:'Courier New',Courier,monospace;font-size:16px;font-weight:700;color:#166534;margin-top:4px;">{{ certificate_code }}</div>
</div>
{% if pdf_url %}
<p style="margin:12px 0 0;font-size:14px;line-height:1.6;color:#334155;">
  Bạn có thể <a href="{{ pdf_url }}" style="color:#2563eb;font-weight:600;text-decoration:underline;">tải xuống bản in PDF chính thức</a> hoặc bấm nút bên dưới để mở trang xác thực công khai kèm mã QR.
</p>
{% endif %}
"""

_PAYMENT_BODY = """
<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#334155;">
  Xin chào <strong>{{ recipient_name }}</strong>, thanh toán của bạn trên <strong>{{ brand_name }}</strong> đã được xác nhận thành công.
</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="8" style="margin:16px 0;background-color:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;font-size:14px;">
  <tr>
    <td style="color:#64748b;border-bottom:1px solid #e2e8f0;">Nội dung</td>
    <td align="right" style="font-weight:700;color:#0f172a;border-bottom:1px solid #e2e8f0;">{{ item_title }}</td>
  </tr>
  <tr>
    <td style="color:#64748b;border-bottom:1px solid #e2e8f0;">Số tiền</td>
    <td align="right" style="font-weight:700;color:#16a34a;border-bottom:1px solid #e2e8f0;">{{ amount_formatted }}</td>
  </tr>
  <tr>
    <td style="color:#64748b;border-bottom:1px solid #e2e8f0;">Mã giao dịch</td>
    <td align="right" style="font-family:'Courier New',Courier,monospace;color:#0f172a;border-bottom:1px solid #e2e8f0;">{{ order_ref }}</td>
  </tr>
  <tr>
    <td style="color:#64748b;">Thời gian</td>
    <td align="right" style="color:#0f172a;">{{ paid_at_display }}</td>
  </tr>
</table>
"""

_NOTIFICATION_BODY = """
{% if recipient_name %}
<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#334155;">
  Xin chào <strong>{{ recipient_name }}</strong>,
</p>
{% endif %}
<div style="font-size:15px;line-height:1.7;color:#334155;white-space:pre-line;">{{ content }}</div>
"""

_base_tpl = _jinja_env.from_string(_BASE_HTML)
_otp_tpl = _jinja_env.from_string(_OTP_BODY)
_invitation_tpl = _jinja_env.from_string(_INVITATION_BODY)
_certificate_tpl = _jinja_env.from_string(_CERTIFICATE_BODY)
_payment_tpl = _jinja_env.from_string(_PAYMENT_BODY)
_notification_tpl = _jinja_env.from_string(_NOTIFICATION_BODY)


@dataclass(frozen=True)
class RenderedEmail:
    subject: str
    html_body: str
    text_body: str


def _render_base(
    *,
    subject: str,
    header_subtitle: str,
    badge_label: str,
    heading: str,
    body_html: str,
    text_body: str,
    brand_name: str = "LMS AI Platform",
    action_label: str = "",
    action_url: str = "",
    unsubscribe_url: str = "",
) -> RenderedEmail:
    html_body = _base_tpl.render(
        subject=subject,
        brand_name=brand_name,
        header_subtitle=header_subtitle,
        badge_label=badge_label,
        heading=heading,
        body_content=body_html,
        action_label=action_label,
        action_url=action_url,
        unsubscribe_url=unsubscribe_url,
    )
    return RenderedEmail(subject=subject, html_body=html_body, text_body=text_body)


def render_otp_email(
    *,
    otp_code: str,
    purpose_label: str,
    expires_minutes: int,
    brand_name: str = "LMS AI Platform",
) -> RenderedEmail:
    subject = f"[{brand_name}] Mã xác thực OTP của bạn"
    body_html = _otp_tpl.render(
        otp_code=otp_code,
        purpose_label=purpose_label,
        expires_minutes=expires_minutes,
        brand_name=brand_name,
    )
    text_body = (
        f"[{brand_name}] Mã xác thực cho {purpose_label} của bạn là: {otp_code}\n"
        f"Mã có hiệu lực trong {expires_minutes} phút và chỉ dùng một lần.\n"
        "Tuyệt đối không chia sẻ mã này cho bất kỳ ai."
    )
    return _render_base(
        subject=subject,
        header_subtitle="Bảo mật & Xác thực Tài khoản",
        badge_label="Xác thực OTP",
        heading=f"Mã xác thực {purpose_label}",
        body_html=body_html,
        text_body=text_body,
        brand_name=brand_name,
    )


def render_invitation_email(
    *,
    inviter_name: str,
    target_name: str,
    role_label: str,
    invitation_type_label: str,
    personal_message: str,
    accept_url: str,
    expires_days: int,
    brand_name: str = "LMS AI Platform",
) -> RenderedEmail:
    subject = f"[{brand_name}] Lời mời tham gia {target_name}"
    body_html = _invitation_tpl.render(
        inviter_name=inviter_name,
        target_name=target_name,
        role_label=role_label,
        invitation_type_label=invitation_type_label,
        personal_message=personal_message,
        expires_days=expires_days,
    )
    msg_line = f'\nLời nhắn: "{personal_message}"\n' if personal_message else "\n"
    text_body = (
        f"{inviter_name} đã mời bạn tham gia {target_name} ({invitation_type_label}) "
        f"với vai trò {role_label}.{msg_line}"
        f"Truy cập liên kết sau để phản hồi (hiệu lực {expires_days} ngày): {accept_url}"
    )
    return _render_base(
        subject=subject,
        header_subtitle="Lời mời Cộng tác & Học tập",
        badge_label=invitation_type_label,
        heading=f"Bạn được mời tham gia {target_name}",
        body_html=body_html,
        text_body=text_body,
        brand_name=brand_name,
        action_label="Xem & Phản hồi lời mời",
        action_url=accept_url,
    )


def render_certificate_email(
    *,
    recipient_name: str,
    course_title: str,
    certificate_code: str,
    verify_url: str,
    pdf_url: str = "",
    brand_name: str = "LMS AI Platform",
    is_specialization: bool = False,
) -> RenderedEmail:
    display_name = recipient_name or "Học viên"
    display_course = course_title or (
        "chương trình chuyên ngành trên hệ thống"
        if is_specialization
        else "khóa học trên hệ thống"
    )
    cert_label = "Chứng chỉ Chuyên ngành" if is_specialization else "Chứng chỉ"
    subject = f"[{brand_name}] Chúc mừng bạn nhận {cert_label}: {display_course}"
    body_html = _certificate_tpl.render(
        recipient_name=display_name,
        course_title=display_course,
        certificate_code=certificate_code,
        pdf_url=pdf_url,
    )
    pdf_line = f"\nTải bản PDF: {pdf_url}" if pdf_url else ""
    program_noun = "chương trình chuyên ngành" if is_specialization else "khóa học"
    text_body = (
        f"Xin chúc mừng {display_name}! Bạn đã được cấp {cert_label.lower()} cho {program_noun} {display_course}.\n"
        f"Mã chứng chỉ: {certificate_code}\n"
        f"Xác thực công khai: {verify_url}{pdf_line}"
    )
    return _render_base(
        subject=subject,
        header_subtitle=(
            "Chứng nhận Hoàn thành Chương trình Chuyên ngành"
            if is_specialization
            else "Chứng nhận Hoàn thành Khóa học"
        ),
        badge_label=(
            "Specialization Certificate"
            if is_specialization
            else "Verified Certificate"
        ),
        heading=(
            "Chứng chỉ Chuyên ngành của bạn đã sẵn sàng!"
            if is_specialization
            else "Chứng chỉ của bạn đã sẵn sàng!"
        ),
        body_html=body_html,
        text_body=text_body,
        brand_name=brand_name,
        action_label="Xem & Xác thực Chứng chỉ",
        action_url=verify_url,
    )


def render_payment_receipt_email(
    *,
    recipient_name: str,
    order_ref: str,
    item_title: str,
    amount_formatted: str,
    paid_at_display: str,
    action_url: str,
    brand_name: str = "LMS AI Platform",
) -> RenderedEmail:
    display_name = recipient_name or "Quý học viên"
    subject = f"[{brand_name}] Xác nhận thanh toán thành công #{order_ref}"
    body_html = _payment_tpl.render(
        recipient_name=display_name,
        order_ref=order_ref,
        item_title=item_title,
        amount_formatted=amount_formatted,
        paid_at_display=paid_at_display,
        brand_name=brand_name,
    )
    text_body = (
        f"Xin chào {display_name}, giao dịch #{order_ref} ({item_title}) "
        f"với số tiền {amount_formatted} vào lúc {paid_at_display} đã thành công.\n"
        f"Truy cập khóa học: {action_url}"
    )
    return _render_base(
        subject=subject,
        header_subtitle="Biên lai Thanh toán Điện tử",
        badge_label="Thanh toán Thành công",
        heading=f"Biên lai giao dịch #{order_ref}",
        body_html=body_html,
        text_body=text_body,
        brand_name=brand_name,
        action_label="Vào học ngay",
        action_url=action_url,
    )


def render_notification_email(
    *,
    subject: str,
    heading: str,
    content: str,
    recipient_name: str = "",
    badge_label: str = "Thông báo",
    header_subtitle: str = "Cập nhật Học tập & Hệ thống",
    action_label: str = "",
    action_url: str = "",
    unsubscribe_url: str = "",
    brand_name: str = "LMS AI Platform",
) -> RenderedEmail:
    body_html = _notification_tpl.render(
        recipient_name=recipient_name,
        content=content,
    )
    action_line = (
        f"\n\n{action_label or 'Xem chi tiết'}: {action_url}" if action_url else ""
    )
    unsub_line = (
        f"\n\nQuản lý tùy chọn email: {unsubscribe_url}" if unsubscribe_url else ""
    )
    text_body = f"{heading}\n\n{content}{action_line}{unsub_line}"
    return _render_base(
        subject=subject,
        header_subtitle=header_subtitle,
        badge_label=badge_label,
        heading=heading,
        body_html=body_html,
        text_body=text_body,
        brand_name=brand_name,
        action_label=action_label or ("Xem chi tiết" if action_url else ""),
        action_url=action_url,
        unsubscribe_url=unsubscribe_url,
    )
