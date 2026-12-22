import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { classifyUiControl, type UiControlFacts } from "./ui_control_policy.ts";

function verdict(label: string, facts: Partial<UiControlFacts> = {}): string {
  const result = classifyUiControl({
    kind: "button",
    label,
    isDraft: Boolean(facts.dialogTitle),
    isSubmit: false,
    isDisclosure: false,
    ...facts,
  });
  return result.policy === "confirm" ? result.risk : result.policy;
}

function expectAll(expected: string, labels: string[]) {
  for (const label of labels) assert.equal(verdict(label), expected, label);
}

describe("classifyUiControl", () => {
  it("leaves payments, credentials and graded work to the user", () => {
    expectAll("manual", [
      "Thanh toán trọn gói qua VNPay",
      "Nâng cấp LMS AI Plus ngay",
      "Gia hạn Gói Năm (+365d)",
      "Chọn Mua Lẻ Khóa",
      "Nộp bài thi",
      "Đồng ý & Nộp bài ngay",
      "Bắt đầu làm bài",
      "Lưu điểm",
      "Đăng xuất",
      "Gửi mã OTP",
    ]);
    assert.equal(verdict("Mật khẩu hiện tại", { kind: "input" }), "manual");
    assert.equal(verdict("Xác nhận", { dialogTitle: "Thanh toán đơn hàng" }), "manual");
  });

  it("still fills settings that merely mention graded work", () => {
    assert.equal(verdict("Số lần làm bài tối đa", { kind: "input" }), "auto");
  });

  it("always asks before deleting or reaching other people", () => {
    expectAll("destructive", [
      "Xóa",
      "Xoá đối tác",
      "Thu hồi Seat",
      "Hủy",
      "Hủy lời mời",
      "Rời tổ chức",
      "Tạo Cặp Khóa Ký số Mới",
    ]);
    expectAll("external", [
      "Gửi lời mời",
      "Đăng Thông báo Ngay",
      "Phê duyệt & Phát hành",
      "Từ chối",
      "Gửi duyệt khóa học",
      "Đăng bài",
    ]);
  });

  it("reads a generic confirm button together with its dialog title", () => {
    assert.equal(verdict("Xác nhận", { dialogTitle: "Xóa bài học?" }), "destructive");
    assert.equal(verdict("Tiếp tục", { dialogTitle: "Gửi thông báo" }), "external");
    assert.equal(verdict("Hủy", { dialogTitle: "Xóa bài học?" }), "auto");
  });

  it("lets auto-run handle plain edits and view changes", () => {
    expectAll("write", ["Lưu thay đổi", "Tạo bài học", "Thêm lựa chọn", "Ghim bài viết"]);
    expectAll("auto", ["Xem chi tiết", "Trang sau", "Xóa bộ lọc", "Làm mới", "Xuất file CSV"]);
    assert.equal(verdict("Tìm kiếm", { isSubmit: true }), "unclassified");
  });

  it("does not match a keyword inside another word", () => {
    assert.equal(verdict("Trang trí"), "auto");
    assert.equal(verdict("Muasao"), "unclassified");
  });

  it("asks for a select or toggle that is stored right away", () => {
    assert.equal(verdict("Vai trò", { kind: "select" }), "write");
    assert.equal(verdict("Vai trò", { kind: "select", isDraft: true }), "auto");
    assert.equal(verdict("Lọc theo trạng thái", { kind: "select" }), "auto");
  });

  it("fails closed for unknown buttons", () => {
    expectAll("unclassified", ["", "OK", "Xác nhận", "Chạy"]);
  });
});
