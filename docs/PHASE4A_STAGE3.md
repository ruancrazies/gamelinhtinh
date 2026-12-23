# Phase 4A Stage 3 — Núi & cao nguyên: `[4]`, `[5]`, `[9]`, `[12]`, `[17]`, `[21]`

Thay `conifer`, `snowpine`, `rock`, `spire`, `icespire`, `deadtree`, `broadleaf` low-poly bằng vân sam (thường và phủ tuyết), tảng đá, khối đá địa tầng 6 dáng, cụm tinh thể băng, cỏ và bụi cao nguyên. Gameplay, `packages/shared/src` và vật liệu nền đất không đổi. Vị trí giữ đúng hàm băm ô `14 m` cũ.

## Tiêu chí (viết trước khi sửa và đo)

| Hạng mục | Mục tiêu |
| :--- | :--- |
| GPU `1920×1080`, T500, trung vị 3 lượt | Medium `≤ 14.0 ms` (`[9]` `≤ 13.5`), High `≤ 33.3 ms` (`[9]` `≤ 20.0`) |
| VRAM High qua 20 vùng | `≤ 600 MB`, tính cả atlas imposter; không thêm atlas mới |
| Nền đất 13 % đáy ảnh | Luma lệch `≤ 12 %` và `R/G` lệch `≤ 0.08` so với ảnh trước cùng góc (nền không sửa; chỉ bóng và cỏ được phép ảnh hưởng) |
| Đá mỗi vùng | Đọc được chất đá riêng: `[4]` xám sắt, `[5]` phiến lam phủ tuyết, `[9]` đá vôi vàng nhạt, `[12]` xám kem, `[17]` đá tuyết + băng, `[21]` xám nâu |
| Hồi quy | `[11]`, `[2]`, `[10]`, `[13]`, `[20]`, `[8]` không đổi hình |

Góc chụp: bộ `HIGHLANDS` trong `apps/client/scripts/qaForestCanopy.ts` (góc gốc của Phase 3C không còn lưu).

## Kết quả (2026-12-13)

| Vùng | GPU Medium / High | Nền noon: luma, `R/G` (trước → sau) | Đạt? |
| :---: | :---: | :--- | :---: |
| `[4]` | `9.40` / `13.91 ms` | `85.1 → 83.7`, `1.04 → 1.04` | ĐẠT |
| `[5]` | `13.70` / `21.59 ms` | `122.7 → 123.0`, `1.06 → 1.05` | ĐẠT, Medium sát trần `14.0` |
| `[9]` | `12.42` / `19.27 ms` | `108.4 → 108.4`, `1.21 → 1.21` | ĐẠT, High sát trần `20.0` |
| `[12]` | `11.02` / `17.14 ms` | `91.2 → 93.8`, `0.94 → 0.98` | ĐẠT |
| `[17]` | `10.62` / `14.42 ms` | `162.2 → 150.5`, `0.96 → 0.93` | ĐẠT |
| `[21]` | `12.19` / `17.75 ms` | `71.8 → 76.2`, `0.87 → 0.93` | ĐẠT |

- **Chạng vạng:** luma nền lệch nhiều nhất `-11 %` (`[21]`), `R/G` lệch nhiều nhất `0.08`: ĐẠT.
- **VRAM High qua 20 vùng:** cao nhất `~588 MB` (`461 MB` theo `perfProbe` + `127 MB` atlas imposter). Không thêm atlas mới: vân sam phủ tuyết dùng chung atlas với vân sam thường (tint đỏ `> 1` = lượng tuyết).
- **Tầm nhìn:** cây và khối đá vùng cao thấy được tới `1 400 m` (Medium) / `1 900 m` (High), thay vì `860` / `1 100 m` như trong rừng.

### Sửa kèm theo
- **Vạch ngang tối cố định trên màn hình** (có từ Pha 2B): GTAO nửa độ phân giải lấy mẫu độ sâu đúng ranh giới hai texel. Đã dời mẫu về tâm texel (`GtaoContactPass.ts`). Vì vậy ảnh mọi vùng lệch nhẹ so với ảnh đã duyệt (trung bình `0.1–0.8 / 255`); không đổi độ sáng.
- **Khựng khi đi sang chunk mới** (có từ Stage 1): lớp cỏ/dương xỉ tốn `~40 ms` mỗi chunk và từng dựng cả hàng trong một khung hình. Giờ chỉ dựng ở gần camera và chia `~3 ms` mỗi khung.
- `qaPerfProtocol.ts` báo lỗi thay vì ghi PASS khi mất ngữ cảnh WebGL (0 lệnh vẽ).

### Hồi quy
`[11]` `9.56` / `14.03`, `[2]` `12.31` / `18.27`, `[13]` `12.65` / `18.77`, `[20]` `12.81` / `20.40`, `[8]` `11.57` / `17.20 ms`: ĐẠT. Ảnh trên không của `[2]` khác ở chân trời vì vùng lân cận đã có đá mới.

### Còn tồn
- Cứ `12 m` di chuyển, việc nạp lại danh sách cây tốn `10–25 ms` trong một khung hình (cao nhất `59 ms` ở `[20]`).
- Chưa xem bằng mắt khi camera chuyển động.
