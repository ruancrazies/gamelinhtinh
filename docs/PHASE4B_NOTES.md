# Ghi chú tồn đọng cho Phase 4B / Phase 6 (`docs/PHASE4B_NOTES.md`)

Tài liệu ghi nhận các lỗi hình ảnh/kiến trúc đã phát hiện trong Phase 4A Stage 1 nhưng **cố ý không sửa ngay** vì nằm ngoài phạm vi địa hình / thực vật của Stage 1.

---

## 1. Đường kẻ dọc 1–2 px trên tường thành (`TownsAndRoads.ts:buildWalls`)

> **ĐÃ XONG (2026-12-25):** cả vòng tường là một mesh liên tục, mạch gạch tính theo chiều dài tường (`townWall`). Bớt được khoảng 200 lệnh vẽ ở mỗi thủ đô.

- **Hiện tượng quan sát được:** Trong `R10_noon.png` (tại khoảng `x ≈ 717` và `x ≈ 1203` ở độ phân giải `1920 px`), mặt tường đá thị trấn xuất hiện các vạch dọc mảnh 1–2 px.
- **Nguyên nhân đã xác minh:** Hàm `buildWalls` trong [TownsAndRoads.ts](file:///c:/linh%20tinh/hub-city/src/client/world/TownsAndRoads.ts) ghép tường thành từ các khối `BoxGeometry(1, 1, 1)` độc lập nối đầu vào nhau theo đa giác (`w.segments`). Tại mỗi mối nối:
  1. UV gạch đá reset lại từ `u = 0..1` trên từng đoạn box nên mạch gạch bị cắt đột ngột thành đường thẳng đứng.
  2. Mép tiếp giáp giữa hai box xoay lệch góc tạo khe/cạnh giao tuyến mỏng 1–2 px dưới ánh nắng trực tiếp và SMAA.
- **Hướng xử lý đề xuất (Phase 6 — Kiến trúc thị trấn):** Thay chuỗi box rời bằng một dải tường liên tục (extruded polyline / ribbon wall mesh) có tọa độ `u` tích lũy liên tục theo chiều dài cung (`arcLen / tileMeters`) và đặt trụ cột/tháp canh che các góc gãy.

---

## 2. Nhà ban ngày quá tối tại Vùng `[17]` Băng Nguyên Cực Bắc

> **ĐÃ XONG (2026-12-25):** nhà vùng `[17]` dùng bảng màu riêng (`FROZEN` trong `worldTowns.ts`): tường vôi sáng, mái phủ tuyết.

- **Hiện tượng quan sát được:** Ở chế độ `noon` tại `[17]` Băng Nguyên Cực Bắc, các ngôi nhà thị trấn có mặt tường/mái tối bất thường so với nền tuyết sáng xung quanh.
- **Nguyên nhân dự kiến cần kiểm tra khi vào pha kiến trúc:** Vật liệu tường/mái nhà trong bộ thị trấn (albedo gốc tối + nhận bóng đổ/IBL chưa cân bằng phơi sáng với nền tuyết độ phản xạ cao, hoặc thiếu bounce sáng từ tuyết).
- **Hướng xử lý đề xuất (Phase 6 — Kiến trúc & Vật liệu công trình):** Kiểm tra albedo tuyến tính của bảng vật liệu nhà vùng `[17]` trong `TownsAndRoads.ts` / bộ kit nhà gỗ-đá phương Bắc, nâng độ sáng tường đá/gỗ tuyết và hiệu chỉnh hệ số nhận IBL/bounce tuyết ban ngày.

---

## 3. Tách màu nền `[8]` Đầm Lầy Vảy Xanh khỏi `[10]` Vùng Đất Cháy

> **ĐÃ XONG ở Phase 4A Stage 2 (2026-12-13):** `ΔE*ab` giữa `[8]` và `[10]` giờ là `19.2`.

- **Hiện trạng:** sau khi `[10]` chuyển sang tro than gần trung tính, `ΔE*ab` giữa `[8]` và `[10]` là `6.65` (ngưỡng `≥ 12`). Người dùng đã chấp nhận tạm thời ngày 2026-12-12.
- **Nguyên nhân:** hai khung 13 % đáy ảnh đều tối và gần trung tính; riêng khung của `[8]` còn bị nhà kho đỏ, bóng cây và lau sậy chiếm khoảng một nửa. So nền đất trống với nền đất trống thì `ΔE*ab = 15.55`.
- **Hướng xử lý khi tới giai đoạn của `[8]`:** chỉnh màu bùn/rêu của `[8]` (xanh rêu hơn) và chọn góc chụp `[8]` không bị nhà kho che, rồi chạy lại `apps/client/scripts/qaDistinctiveness.ts`.
