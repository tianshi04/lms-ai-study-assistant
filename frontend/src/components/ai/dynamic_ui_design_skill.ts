/**
 * General visualization & interactive widget design guidelines injected into
 * `generateSandboxedUi` (Dynamic Sandboxed UI) across all LMS workspaces.
 */
export const DYNAMIC_UI_DESIGN_SKILL = `
Thiết kế widget / biểu đồ / mô phỏng tương tác chạy trong iframe sandbox, tự co giãn mượt từ sidebar (~360px) đến chế độ mở rộng (~720px) và hộp thoại phóng to (~860px):
- Bố cục: Luôn dùng chiều rộng linh hoạt 100% (\`width: 100%\`, \`box-sizing: border-box\`, \`max-width: 100%\`, padding gọn \`12px\`), tuyệt đối không tràn ngang và không đặt \`max-width\` cố định nhỏ. Chọn \`initialHeight\` vừa gọn (340–460px); SVG/Canvas co giãn theo \`viewBox\` + \`width: 100%\`.
- Thẩm mỹ (Academic Calm): Nền sáng sạch (\`#ffffff\` trên \`#f8fafc\`), chữ chính \`#0f172a\`, chữ phụ \`#475569\`, màu nhấn chính \`#2563eb\`, xanh tích cực \`#059669\`, đỏ cảnh báo \`#e11d48\`, viền \`1px solid #e2e8f0\`, bo góc \`12px\`, font \`system-ui, -apple-system, sans-serif\`.
- Tương tác: Khi phù hợp, cung cấp 1–3 điều khiển rõ ràng (thanh trượt, nút bật/tắt/đặt lại, bộ lọc nhanh) cập nhật trực tiếp kèm số liệu.
- Biểu đồ & Sơ đồ: Ưu tiên SVG inline hoặc HTML5 Canvas nhẹ tự chạy (không phụ thuộc tài nguyên ngoài); chỉ dùng Chart.js qua CDN khi biểu đồ thống kê phức tạp thực sự cần thiết.
- Ngôn ngữ: Toàn bộ tiêu đề, nhãn trục, chú giải, tooltip và nút điều khiển dùng tiếng Việt ngắn gọn, tự nhiên.
- Tự chứa: Không gọi API mạng ngoài, không dùng ảnh URL ngoài, đảm bảo JS chạy sạch không lỗi console.
`.trim();
