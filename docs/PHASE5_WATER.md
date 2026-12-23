# Giai đoạn 5 — Nước mặt

Thay shader nước một màu bằng nước có quang học thật: Fresnel, khúc xạ, hấp thụ theo độ sâu thật (đọc depth của cảnh), phản chiếu trời và cảnh vật, gợn sóng theo tần số, bọt bờ, dòng chảy của sông. Biển xa dùng cùng vật liệu với biển gần. Gameplay, mực nước và `packages/shared/src` không đổi. Trạng thái nhìn từ dưới nước thuộc Giai đoạn 8.

## Tiêu chí (viết trước khi sửa và đo, 2026-12-13)

| Hạng mục | Mục tiêu |
| :--- | :--- |
| Nghiệm thu của kế hoạch | Nhìn từ bờ thấy đáy nông, màu chuyển theo độ sâu; không lộ đường ghép giữa các chunk |
| Ranh biển gần / biển xa | Ở ảnh `R10_aerial`, `W_sea_aerial`: không còn bậc thang; luma hai bên chỗ ghép lệch `≤ 3 / 255` |
| GPU `1920×1080`, T500, trung vị 3 lượt | 5 góc nước (`npm run qa:perf -- --water`): Medium `≤ 14.0 ms` (đầm lầy `≤ 14.5`), High `≤ 33.3 ms`. Riêng góc sông `river`: bản cũ đã `14.73 ms` ở Medium (nền đất và đá của `[12]`, không phải do nước), nên mục tiêu là không chậm thêm quá `1.0 ms`. Các vùng đã duyệt giữ ngân sách cũ (`[5]` Medium `≤ 14.0`, `[9]` `≤ 13.5 / 20.0`) |
| VRAM High qua 20 vùng + Hub | `≤ 600 MB` |
| Hồi quy | Ảnh không có nước lệch trung bình `≤ 0.3 / 255` so với trước |
| Chuyển động | Biên độ sóng hình học `≤ 0.12 m`, để mực nước gameplay vẫn khớp hình. Gợn mịn phải lọc theo khoảng cách, không nhấp nháy ở xa |
| Low | Không có ảnh cảnh để đọc: dùng độ sâu của đỉnh lưới, vẫn phải thấy đáy nông |

Góc chụp: bộ `WATER` trong `apps/client/scripts/qaForestCanopy.ts` (`W_*_noon/_twilight/_medium/_low`).

## Kết quả (2026-12-13)

| Góc | GPU Medium (trước → sau) | GPU High (trước → sau) | Đạt? |
| :---: | :---: | :---: | :---: |
| Hồ Gương Bạc | `8.57 → 12.70 ms` | `13.19 → 18.47 ms` | ĐẠT |
| Bờ Đông | `9.02 → 10.65 ms` | `11.61 → 13.57 ms` | ĐẠT |
| Sông (`[12]`) | `14.73 → 15.17 ms` | `22.50 → 23.11 ms` | ĐẠT mục tiêu riêng (`≤ +1.0 ms`), vẫn trên `14.0` như trước |
| Cửa sông đầm lầy | `10.49 → 13.76 ms` | `15.17 → 19.41 ms` | ĐẠT |
| Hub City, sông | `8.49 → 9.39 ms` | `10.85 → 11.74 ms` | ĐẠT |

- **Các vùng đã duyệt** (Medium / High): `[11]` `9.43` / `14.13`, `[2]` `12.25` / `18.11`, `[9]` `13.38` / `19.40`, `[13]` `13.08` / `19.30`, `[20]` `13.15` / `20.51`, `[8]` `11.19` / `15.67`, `[4]` `10.01` / `14.40`, `[12]` `11.24` / `17.64`, `[17]` `10.84` / `14.61`, `[21]` `12.70` / `17.86`, `[1]` `10.66` / `14.49`, `[7]` `10.81` / `15.03`, `[10]` `11.70` / `18.23`, `[14]` `10.10` / `14.46`, `[15]` `10.41` / `13.19`, `[18]` `12.46` / `17.79`, `[19]` `10.30` / `13.92 ms`: ĐẠT.
- **`[5]` sát trần:** lượt đo chính `14.01 ms` ở Medium (trần `14.0`), đo lại khi GPU rảnh `13.51 ms`. Bật hay ẩn nước ở góc này không đổi thời gian, nên đây là dao động giữa các lần đo. Bản cũ đo cùng buổi cũng dao động `13.24–13.83 ms`.
- **VRAM High qua 20 vùng + Hub:** cao nhất `587 MB` (trước: `562.7 MB`), còn `13 MB` dự phòng.
- **Ranh biển gần / xa** (`R10_aerial`): bậc độ sáng `13.5 → 1.5 / 255`; không còn hình bậc thang.
- **Hồi quy ảnh:** 20 góc; nơi không thấy biển lệch `≤ 0.15 / 255`. `[5]` và `[19]` lệch `2.14` và `0.45` vì có biển ở xa trong khung hình.
- **Chuyển động** (`apps/client/scripts/qaWaterMotion.ts`, 12 khung cách nhau `1/30 s`): nhiều nhất `0.75 %` số điểm ảnh đang chuyển động bị nhấp nháy.
- **Biên độ sóng hình học:** tối đa khoảng `0.11 m` khi ba sóng cùng đỉnh; tắt dần ở bờ, ở sông và ngoài `420 m`.

### Cách hoạt động
- **`WaterSceneGrab.ts`:** ngay trước khi vẽ nước, chép màu và độ sâu của cảnh. Màu dùng lại bộ đệm rảnh của composer nên chỉ tốn thêm một texture độ sâu. Truy vấn che khuất của GPU bỏ bước chép khi không điểm ảnh nước nào hiện ra.
- **`waterShader.ts`:** hấp thụ Beer–Lambert theo độ dày nước thật, khúc xạ có loại mẫu nằm trước mặt nước, phản chiếu trời (PMREM) cộng phản chiếu màn hình (`9` bước Medium, `15` bước High), vệt nắng dưới đáy nông, bọt bờ, dòng chảy theo độ dốc sông.
- **Biển xa** (`WATER_FAR`): cùng công thức, độ sâu lấy từ đỉnh lưới, không cần bản sao cảnh.
- **Low:** không có bản sao cảnh, trộn alpha theo độ sâu đỉnh; không phản chiếu cảnh vật.
- **Độ đục** theo vùng: `[8]` nâu xanh, `[13]` và `[20]` hơi đục, biển trong.

### Còn tồn
- Phản chiếu màn hình chỉ thấy vật đang có trong khung hình; ở mép ảnh, cột điểm ảnh ngoài cùng được kéo dài để thay phần khuất.
- Bờ sông vẫn gãy khúc vì lưới địa hình `5 m`.
- Vệt nắng dưới đáy không xét bóng đổ.
- Nước không đổ xuống thành thác ở chỗ dốc đứng, chỉ là mặt nước nghiêng có bọt.
- Mặt nước nhìn từ dưới lên: để Giai đoạn 8.
- Bể nước trang trí ở thị trấn và đài phun của Hub (`TownsAndRoads.ts`, `Landmarks.ts`) vẫn là mặt phẳng một màu.
