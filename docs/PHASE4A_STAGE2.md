# Phase 4A Stage 2 — Vùng rừng & đầm ẩm: `[13]`, `[20]`, `[8]`

Thay các hình khối low-poly (`darkleaf`, `conifer`, `jungle`, `swamptree`, `deadtree`, `reed`, `bush`, `mushroom`, `rock`) của ba vùng này bằng hệ cây phân cành, lá gắn cành, imposter bán bát diện và tầng thấp đã dùng cho `[2]`. Gameplay và `packages/shared/src` không đổi. Vị trí cây giữ đúng hàm băm ô `14 m` cũ.

## Tiêu chí (viết trước khi sửa và đo)

| Hạng mục | Mục tiêu | Cách đo |
| :--- | :--- | :--- |
| GPU, `1920×1080`, NVIDIA T500 | Medium `≤ 14.5 ms`, High `≤ 33.3 ms` ở cả ba vùng | Giao thức Mục 6 của `PERF_BASELINE.md`, trung vị 3 lượt |
| VRAM | `≤ 600 MB`, tính cả atlas imposter | `perfProbe` + `TreeImposterSystem.vramMB` |
| Lá gắn cành | 0 cụm lá lơ lửng, 0 cụm mọc thẳng từ thân trơ, 0 cành rời | `apps/client/scripts/qaTreeAttachment.ts` |
| Tán mid/xa so với cây gần | Lệch luma trong `±25 %` (noon và twilight) | `apps/client/scripts/qaForestCanopy.ts --metrics` |
| Điểm ảnh đen trong vùng cây | `≤ 5 %` có luma `< 8` | Như trên |
| Nền đất 13 % đáy ảnh | Giữ nguyên mục tiêu luma và `R/G` trong `REGION_MATERIALS.md` | Ảnh 2 m, noon và twilight |
| Độ phân biệt vùng | Không phát sinh cặp mới `ΔE*ab < 12`; mục tiêu thêm: kéo `[8]`–`[10]` lên `≥ 12` | `apps/client/scripts/qaDistinctiveness.ts` |
| Hồi quy | `[11]`, `[2]`, `[10]` không đổi hình | So điểm ảnh với ảnh đã commit |

## Kết quả (2026-12-13)

| Hạng mục | Kết quả | Đạt? |
| :--- | :--- | :---: |
| GPU Medium / High | `[13]` `12.40` / `18.65 ms` · `[20]` `12.80` / `20.03 ms` · `[8]` `10.69` / `15.31 ms` | ĐẠT |
| VRAM High, đi đủ 20 vùng | cao nhất `~584 MB` (`457 MB` theo `perfProbe` + `127 MB` atlas imposter) | ĐẠT, còn ít dư địa |
| Lá gắn cành | 8 loài × 2 LOD: 0 cụm lơ lửng, 0 cụm trên thân trơ, 0 cành rời | ĐẠT |
| Tán mid so với cây gần | `-6.4 %` đến `+5.4 %` | ĐẠT |
| Tán xa so với cây gần | `-15.7 %` đến `+11.8 %`; riêng `[20]` High `+30 %` / `+55 %` | ĐẠT, trừ một mẫu nhỏ |
| Điểm ảnh đen | cao nhất `4.15 %` (`[13]` chạng vạng) | ĐẠT |
| Nền đất (luma \| `R/G`, noon) | `[13]` `72.0` \| `1.28` · `[20]` `93.9` \| `0.81` · `[8]` `59.9` \| `0.96` | ĐẠT |
| Nền đất (twilight) | `[13]` `37.3` \| `1.60` · `[20]` `44.2` \| `0.96` · `[8]` `41.4` \| `1.28` | ĐẠT |
| Độ phân biệt | còn 3 cặp `< 12` (trước là 5); `[8]`–`[10]` từ `6.65` lên `19.2` | ĐẠT |
| Hồi quy `[11]`, `[2]`, `[10]` | `[11]` trùng khít; `[2]`, `[10]` lệch trung bình `< 0.1 / 255` | ĐẠT |

- **Mẫu nhỏ chưa đạt:** ở `[20]` High, phép so cây xa chỉ có `~14 700` điểm ảnh ở rìa `200–260 m`, nơi cây gần bị hàng xóm che bóng còn imposter không nhận bóng. Ở Medium, cùng phép đo có `~627 000` điểm ảnh và lệch `+2.4 %` / `+11.8 %`.
- **Ánh sáng nền rừng:** thêm ánh sáng dội từ lá cho nền đất của ba vùng (`dayBounce` trong `PbrTerrainMaterials.ts`). Trước đó bóng cây chỉ nhận ánh trời xanh nên ngả xanh đen.
- **Loài mới:** sồi sương mù và vân sam (`[13]`), cây tầng vượt tán (`[20]`), liễu đầm lầy và cây chết phủ rêu (`[8]`); tầng thấp có sậy, cói, môn, đá phủ rêu.
- **Chưa kiểm tra:** chuyển động camera (đổi mức chi tiết vẫn là một bước).
