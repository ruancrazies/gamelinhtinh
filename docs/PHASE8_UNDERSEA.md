# Giai đoạn 8 — Cung điện đáy biển

Tình trạng (25/12/2026): **8A (luật bơi) xong. 8B (hình ảnh dưới nước) chạy được, chưa đo hiệu năng. 8C (cung điện, san hô, đàn cá) chưa làm: vòm khí ở `(-16100, -180)` còn trống.**

## Luật đã chốt (đổi được, số liệu nằm ở `packages/shared/src/swim.ts` và `undersea.ts`)

- Nước sâu hơn 1,32 m thì bơi, ở mọi biển, hồ và sông. Bơi 4,2 m/s, bơi nhanh 6,8 m/s (tốn thể lực). Đi theo hướng nhìn; Space lên, C xuống.
- Hơi thở 60 giây. Hết hơi mất 8% máu tối đa mỗi giây. Ngoi lên thì hồi đầy sau 4 giây.
- Người không phải Người cá: Ngọc Hơi Thở (20 phút, ở Thành San Hô và cổng cung điện), mạch bọt khí dọc đường, vòm khí bao quanh cung điện (đi bộ và đánh nhau như trên cạn).
- Hai hải lưu nối Thành San Hô với rãnh sâu, mỗi chiều khoảng một phút.
- Thủy quái lặn theo người bơi; người lặn sâu không bị con ở mặt nước phát hiện.

## Hình ảnh

- `SceneMaterialPatcher.ts`: hấp thụ theo kênh màu, màu nước theo hướng nhìn, lưới sáng, và phần tia nhìn đi qua vòm khí thì không bị mờ.
- `UnderseaFx.ts`: mặt nước nhìn từ dưới (cửa sổ Snell), tia nắng, bụi biển, bọt khí, hải lưu, vòm, ngọc.
- `UnderwaterAudio.ts`: âm thanh tự tổng hợp, không dùng file ngoài. Chưa có nút tắt trên giao diện.

## Còn lại

1. Cung điện: thêm `site_sea_palace` vào `worldSites.ts` (cuối danh sách, để không đổi hạt giống của công trình khác) và bản dựng trong `structurePlans.ts`.
2. San hô, rong, đàn cá, sứa quanh rãnh; NPC Người cá.
3. Bản đồ, điểm dịch chuyển vùng 6 tới Thành San Hô.
4. Chơi thử động tác bơi và camera trong game (mới qua kiểm tra tự động, chưa nhìn tận mắt).
5. Đo GPU Medium/High ở S3, chấm lại `SCORECARD.md`.

Kiểm tra: `npm run qa:swim`.
