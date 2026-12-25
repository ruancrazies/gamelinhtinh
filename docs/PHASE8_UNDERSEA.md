# Giai đoạn 8 — Cung điện đáy biển

Tình trạng (25/12/2026): **xong 8A (bơi), 8B (hình ảnh dưới nước), 8C (cung điện, rạn san hô, sinh vật, dân Người cá). Chờ bạn duyệt ảnh trong `docs/phase8_shots/` và luật bơi.**

## Luật (đổi được: `packages/shared/src/swim.ts` và `undersea.ts`)

- Nước sâu hơn 1,32 m thì bơi, ở mọi biển, hồ và sông. Bơi 4,2 m/s, bơi nhanh 6,8 m/s (tốn thể lực). Đi theo hướng nhìn; Space lên, C xuống. Vẫn đánh, né và dùng phép được dưới nước.
- Hơi thở 60 giây. Hết hơi mất 8% máu tối đa mỗi giây. Ngoi lên thì hồi đầy sau 4 giây.
- Người không phải Người cá: Ngọc Hơi Thở (20 phút, ở Thành San Hô và cổng cung điện), mạch bọt khí dọc đường, vòm khí bao quanh cung điện (đi bộ và đánh nhau như trên cạn).
- Hai hải lưu nối Thành San Hô với cung điện, mỗi chiều khoảng một phút.
- Dịch chuyển tới vùng 6 đưa người chơi nổi ngay cạnh Ngọc Hơi Thở. Trước đây điểm này nằm trên bãi biển cách đó 2,6 km.
- Thủy quái lặn theo người bơi; người lặn sâu không bị con ở mặt nước phát hiện. Quái không vào được vòm.

## Cung điện (`seaPalace` trong `structurePlans.ts`, hình ở `structures/seaPalace.ts`)

Cổng san hô, quảng trường có đài phun và chợ, hai tầng thềm, điện hội đồng với bảy ghế cho bảy trưởng lão (theo `NPC_NEN.md`), bốn tháp, 13 nhà vỏ ốc, 15 dân Người cá. Bảy trưởng lão chưa có mặt: họ là NPC có não, thuộc hệ NPC của server.

## Hình ảnh

- `SceneMaterialPatcher.ts`: hấp thụ theo kênh màu, màu nước theo hướng nhìn, lưới sáng dưới đáy; đoạn tia nhìn đi qua vòm khí thì không bị mờ.
- `UnderseaFx.ts`: mặt nước nhìn từ dưới (cửa sổ Snell), tia nắng, bụi biển, bọt khí, hải lưu, vòm, ngọc.
- `UnderseaLife.ts`: 5 kiểu san hô, rong, đá, sao biển, 9 đàn cá, cá đuối, sứa. Tất cả là instancing, cử động trong shader.
- `UnderwaterAudio.ts`: âm thanh tự tổng hợp, không dùng file ngoài. Bật tắt ở mục "Âm thanh dưới nước" trong Cài đặt.

## Hiệu năng (NVIDIA T500, 1920×1080, trung vị GPU)

| Góc | Medium trước khi tối ưu | Medium | Ngân sách |
| --- | --: | --: | --: |
| S3 | 16,4 ms | 10,4 ms | 16,7 ms |
| Quảng trường | 14,8 ms | 9,2 ms | 16,7 ms |
| Điện hội đồng | 21,3 ms | 11,1 ms | 16,7 ms |
| Rạn san hô | 16,8 ms | 12,4 ms | 16,7 ms |

High trước khi tối ưu đã là 18–26 ms (ngân sách 33,3 ms); Low 4–9 ms.

## Kiểm tra

`npm run qa:swim`: 13 ca, gồm đi bộ từ cổng tới ngai, không xuyên đáy, và client phát lại khớp server.
