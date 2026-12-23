# Phase 4A Stage 4 — Đồng bằng, bờ biển, sa mạc, núi lửa, rạn san hô: `[1]`, `[7]`, `[10]`, `[14]`, `[15]`, `[18]`, `[19]`, `[6]`, `[6b]`

Nhóm vùng cuối còn dùng hình khối low-poly của `WorldScatter`. Thay `broadleaf`, `bush`, `rock`, `spire`, `deadtree`, `palm`, `cactus`, `coral`. Gameplay, `packages/shared/src` và vật liệu nền đất không đổi. Vị trí giữ đúng hàm băm ô `14 m` cũ. Công trình điểm mốc (tháp san hô, đá ngầm, kim tự tháp, tường thành) không thuộc đợt này.

## Tiêu chí (viết trước khi sửa và đo, 2026-12-13)

| Hạng mục | Mục tiêu |
| :--- | :--- |
| GPU `1920×1080`, T500, trung vị 3 lượt | Medium `≤ 14.0 ms`, High `≤ 33.3 ms` ở cả 9 vùng |
| VRAM High qua 20 vùng | `≤ 600 MB`, tính cả atlas imposter. Đợt này cần atlas mới, nên phải giảm atlas cũ để bù |
| Nền đất 13 % đáy ảnh | Luma lệch `≤ 12 %` và `R/G` lệch `≤ 0.08` so với ảnh trước cùng góc |
| Draw call | Không quá `2×` so với trước ở cùng góc (tiêu chí nghiệm thu Giai đoạn 4) |
| Nhận diện | Mỗi vùng có loài riêng: `[1]` sồi đồng cỏ + cỏ vàng, `[7]` keo tán dù + cỏ xanh, `[10]` cây cháy + bazan đen, `[14]` cọ trên đá núi lửa, `[15]` cọ + cỏ cát, `[18]` bạch dương và liễu ven hồ, `[19]` xương rồng + đá sa thạch đỏ, `[6]`/`[6b]` san hô thật |
| Hồi quy | Các vùng đã duyệt không đổi hình; imposter bộ 1 giảm độ phân giải pháp tuyến thì ảnh `[2]` lệch trung bình `≤ 1.0 / 255` |
| Dọn dẹp | Xóa mã low-poly cũ khi không còn vùng nào dùng |

Góc chụp: bộ `LOWLANDS` trong `apps/client/scripts/qaForestCanopy.ts` (`[10]` giữ góc cũ). Góc `R6` và `R6b` đứng trên đáy biển.

## Kết quả (2026-12-13)

| Vùng | GPU Medium / High (trước → sau) | Nền noon: luma, `R/G` (trước → sau) | Draw call High | Đạt? |
| :---: | :---: | :--- | :---: | :---: |
| `[1]` | `8.87 → 10.19` / `11.96 → 14.26 ms` | `119.8 → 112.7`, `1.27 → 1.28` | `413 → 388` | ĐẠT |
| `[7]` | `9.45 → 10.35` / `16.25 → 14.34 ms` | `103.2 → 102.3`, `0.88 → 0.88` | `296 → 278` | ĐẠT |
| `[10]` | `13.01 → 11.47` / `21.09 → 17.08 ms` | `48.7 → 47.3`, `1.29 → 1.30` | `1314 → 1333` | ĐẠT |
| `[14]` | `9.82 → 8.42` / `18.19 → 13.59 ms` | `85.5 → 83.7`, `0.99 → 0.98` | `296 → 256` | ĐẠT |
| `[15]` | `11.89 → 9.88` / `15.82 → 12.69 ms` | `158.1 → 157.6`, `1.15 → 1.15` | `292 → 262` | ĐẠT |
| `[18]` | `12.09 → 11.98` / `17.38 → 17.09 ms` | `115.6 → 105.1`, `0.76 → 0.73` | `358 → 338` | ĐẠT |
| `[19]` | `11.79 → 9.67` / `17.65 → 13.40 ms` | `105.2 → 105.1`, `1.58 → 1.58` | `374 → 364` | ĐẠT |
| `[6]` | `8.01 → 7.46` / `11.08 → 8.79 ms` | `117.1 → 117.1`, `1.12 → 1.12` | `282 → 261` | ĐẠT |
| `[6b]` | `8.47 → 7.65` / `12.30 → 9.19 ms` | `125.6 → 125.6`, `0.94 → 0.94` | `291 → 246` | ĐẠT |
| Hub (nhìn ra `[1]`) | `11.28 → 9.86` / `16.37 → 12.62 ms` | — | `1004 → 977` | ĐẠT |

> Lượt "trước" đo lúc GPU nóng hơn (`59–69 °C`, so với `56–61 °C`), nên **không** kết luận được là bản mới nhanh hơn. Đo A/B cùng điều kiện ở `[18]` và `[10]` High thì bản mới chậm hơn bản cũ. Số "sau" so với ngân sách thì hợp lệ.

- **Chạng vạng:** luma nền lệch nhiều nhất `-5.6 %` (`[18]`), `R/G` lệch nhiều nhất `0.04`: ĐẠT.
- **VRAM High qua 20 vùng + Hub:** cao nhất `562.7 MB` (Stage 3: `~588 MB`). Bộ imposter 3 thêm `20 MB`; bù lại, pháp tuyến của bộ 1 giảm nửa độ phân giải.
- **Hồi quy ảnh** (22 góc của `[2]`, `[4]`, `[5]`, `[8]`, `[9]`, `[11]`, `[12]`, `[13]`, `[17]`, `[20]`, `[21]`, bản cũ và mới chụp cùng phiên): lệch trung bình nhiều nhất `0.08 / 255`.
- **Hồi quy GPU** (Medium / High): `[11]` `9.50` / `13.93`, `[2]` `11.97` / `17.53`, `[9]` `12.76` / `19.51`, `[13]` `12.35` / `18.63`, `[20]` `12.70` / `20.00`, `[8]` `10.60` / `14.96`, `[4]` `9.38` / `13.81`, `[5]` `13.52` / `21.60`, `[12]` `10.56` / `17.27`, `[17]` `10.43` / `14.38`, `[21]` `12.31` / `17.26 ms`: ĐẠT.

### Mô hình mới
- **Cây:** cọ (cuống lá gập chữ V, 19 tàu), keo tán dù, cây chết trụi lá (cháy đen ở `[10]`, bạc màu ở `[19]`). Atlas lá thứ ba `dryland_atlas` `1024²`.
- **Xương rồng:** 3 dáng có gân và hàng gai. **San hô:** sừng nai, san hô bàn, san hô não kèm bọt biển ống; thêm quạt biển và cỏ biển.
- **Dưới nước:** `BiomePropStreamer` giờ vẫn chạy khi máy quay ở dưới mặt nước, nhưng chỉ dựng rạn san hô.

### Dọn dẹp
- Đã xóa 16 kiểu low-poly và lưới gộp theo chunk (`buildScatterGeometry`). `WorldScatter.ts` chỉ còn phần tính vị trí.

### Công cụ mới
- `npm run qa:tour`: VRAM qua 20 vùng và thời gian nạp cây khi đi bộ.
- `apps/client/scripts/qaLodPop.ts`: tìm cú nhảy hình khi máy quay tiến tới. Kết quả ở `[1]`, `[7]`, `[15]`, `[18]`, `[2]`: toàn khung không quá `1.14×` mức bình thường; lúc nạp lại danh sách cây có tối đa `8 / 576` ô ảnh đổi đột ngột. Xem bằng mắt các cặp khung lệch nhất của `[7]` và `[18]` không thấy cây đổi dáng.
- `qaPerfProtocol.ts`: `--stage4`, `--regions=`, `--dist=` (đo A/B hai bản dựng), cảnh báo khi chương trình khác đang dùng GPU.

### Còn tồn
- Độ sáng tán imposter so với cây gần: `[18]` `+7 %` trưa, `+17 %` chạng vạng; `[1]` `+13 %` / `+26 %` (mẫu nhỏ, `6 100` điểm ảnh).
- Khi đi bộ ở `[18]`, việc nạp lại cây có một khung hình tốn `57 ms`; các vùng mở khác tối đa `16 ms`.
- Công trình điểm mốc vẫn là khối đơn giản và giờ lộ rõ hơn: tháp san hô `[6]`, đá ngầm `[6b]`, tường thành `[10]`.
- Cây và bụi trong lòng Hub City (`VegetationAndProps.ts`) vẫn là low-poly, vì nằm ngoài `WorldScatter`.
