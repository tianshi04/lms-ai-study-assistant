/**
 * Decides how the assistant may use a control found on the page. Owned by the app, never by
 * the model, and fails closed: a button that matches no rule always needs a manual approval.
 */
export type UiControlKind = "button" | "tab" | "toggle" | "input" | "select";
export type UiControlRisk = "write" | "external" | "destructive" | "unclassified";

export type UiControlVerdict =
  | { policy: "auto" }
  | { policy: "confirm"; risk: UiControlRisk }
  /** The user has to press it themselves. */
  | { policy: "manual" };

export interface UiControlFacts {
  kind: UiControlKind;
  label: string;
  /** Title of the open dialog the control belongs to, if any. */
  dialogTitle?: string;
  /** Inside a dialog or a form, where nothing is stored until a save button is pressed. */
  isDraft: boolean;
  isSubmit: boolean;
  /** Only opens a menu, a list or a collapsible section. */
  isDisclosure: boolean;
}

/** Whole-word matcher: `\b` does not understand Vietnamese letters. */
function words(...patterns: string[]): RegExp {
  return new RegExp(`(?<![\\p{L}\\d])(?:${patterns.join("|")})(?![\\p{L}\\d])`, "u");
}

function startsWithWords(...patterns: string[]): RegExp {
  return new RegExp(`^(?:${patterns.join("|")})(?![\\p{L}\\d])`, "u");
}

const CREDENTIALS = words("mật khẩu", "otp", "mã xác thực", "mã khôi phục", "số thẻ", "cvv");

/** Payments, sessions, graded work and final grades. */
const MANUAL = words(
  "thanh toán",
  "vnpay",
  "mua",
  "nâng cấp",
  "gia hạn",
  "lms ai plus",
  "đăng ký gói",
  "đăng nhập",
  "đăng xuất",
  "bắt đầu làm bài",
  "tiếp tục làm bài",
  "làm bài mới",
  "làm lại bài thi",
  "nộp bài",
  "nộp lại bài",
  "chốt điểm",
  "lưu điểm",
  "gửi điểm",
  "xác nhận điểm",
  "hoàn tất chấm",
);

const DISMISS =
  /^(hủy|huỷ|hủy bỏ|huỷ bỏ|đóng|giữ lại|đã hiểu|quay lại|quay lại sửa|tiếp tục soạn)$/u;

const CLEAR_INPUT = startsWithWords(
  "(?:xóa|xoá|đặt lại) (?:bộ )?lọc",
  "(?:xóa|xoá|đặt lại) (?:từ khóa )?tìm kiếm",
  "xóa lựa chọn",
  "hủy sửa",
);

const DESTRUCTIVE = words(
  "xóa",
  "xoá",
  "gỡ",
  "gỡ bỏ",
  "thu hồi",
  "hủy",
  "huỷ",
  "rời",
  "bỏ môn",
  "bỏ khỏi",
  "tạm khóa",
  "vô hiệu",
  "thay hết",
  "thay thế toàn bộ",
  "đặt lại",
  "khóa ký số",
);

const EXTERNAL = words(
  "gửi",
  "đăng",
  "phát hành",
  "xuất bản",
  "duyệt",
  "phê duyệt",
  "từ chối",
  "mời",
  "lời mời",
  "nhắc",
  "nộp",
  "ghi danh",
  "đăng ký",
  "kích hoạt",
  "chấp nhận",
  "đồng ý",
  "báo cáo",
  "khiếu nại",
  "phúc khảo",
  "hẹn giờ",
  "lên lịch",
  "cấp seat",
  "cấp phát",
  "suất học",
  "chứng chỉ",
);

const VIEW_ONLY = startsWithWords(
  "mở",
  "xem",
  "đóng",
  "thu gọn",
  "thu nhỏ",
  "ẩn",
  "hiển thị",
  "quay lại",
  "quay về",
  "trở về",
  "về",
  "trang",
  "tìm",
  "tìm kiếm",
  "lọc",
  "làm mới",
  "tải lại",
  "tải thêm",
  "tra cứu",
  "chi tiết",
  "câu hỏi tiếp theo",
  "câu hỏi trước",
  "bảng điều khiển",
  "xuất file csv",
  "xuất csv",
  "sao chép liên kết",
  "copy link",
);

const WRITE = startsWithWords(
  "lưu",
  "tạo",
  "thêm",
  "cập nhật",
  "sửa",
  "chỉnh sửa",
  "chèn",
  "di chuyển",
  "gán",
  "ghim",
  "bỏ ghim",
  "đánh dấu",
  "hữu ích",
  "chọn",
  "áp dụng",
  "nhập",
  "trích xuất",
  "soạn",
  "viết",
  "đổi",
  "thay đổi",
  "khởi tạo",
  "xác nhận tạo",
  "xác nhận import",
);

const FILTER_LABEL = words("lọc", "sắp xếp", "tìm", "tìm kiếm", "hiển thị", "số dòng");

function normalize(text = ""): string {
  return text.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
}

export function classifyUiControl(facts: UiControlFacts): UiControlVerdict {
  const label = normalize(facts.label);
  const title = normalize(facts.dialogTitle);

  if (CREDENTIALS.test(label)) return { policy: "manual" };
  if (facts.kind === "input" || facts.kind === "tab") return { policy: "auto" };

  if (facts.kind === "select" || facts.kind === "toggle") {
    // Outside a form, changing one of these is usually stored right away.
    return facts.isDraft || FILTER_LABEL.test(label)
      ? { policy: "auto" }
      : { policy: "confirm", risk: "write" };
  }

  if (MANUAL.test(label)) return { policy: "manual" };

  // "Hủy" closes a dialog, but cancels an invitation or an order everywhere else.
  if (title && DISMISS.test(label)) return { policy: "auto" };
  if (CLEAR_INPUT.test(label)) return { policy: "auto" };

  // A generic "Xác nhận" only makes sense together with the title of its dialog.
  const meaning = `${label} ${title}`;
  if (MANUAL.test(title) || CREDENTIALS.test(title)) return { policy: "manual" };
  if (DESTRUCTIVE.test(meaning)) return { policy: "confirm", risk: "destructive" };
  if (!facts.isSubmit && !title && (facts.isDisclosure || VIEW_ONLY.test(label))) {
    return { policy: "auto" };
  }
  if (EXTERNAL.test(meaning)) return { policy: "confirm", risk: "external" };
  if (!facts.isSubmit && (facts.isDisclosure || VIEW_ONLY.test(label))) return { policy: "auto" };
  if (WRITE.test(label)) return { policy: "confirm", risk: "write" };
  return { policy: "confirm", risk: "unclassified" };
}
