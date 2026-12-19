# Giai đoạn 7 — Nghịch Thiên thành (đảo bay di động)

Nghịch Thiên thành là một tòa thành đồ sộ trên hòn đảo bay không cố định, trôi giả ngẫu nhiên trên bầu trời quần đảo Aurelia ở độ cao danh định `900–1500 m` so với mặt đất bên dưới (đã chốt giữ `900–1500 m`; khi vượt dãy núi cao được phép tạm nâng trên `1500 m` so với thung lũng để giữ tốc độ lên/xuống mượt, nhưng không bao giờ xuống dưới `900 m`). Giai đoạn này mở rộng hạ tầng địa điểm mesh của [Giai đoạn 6](PHASE6_MESH_LANDMARKS.md) cho địa điểm di động, xây dựng khối thô (block-out) để duyệt tỷ lệ, sau đó hoàn thiện chi tiết kiến trúc, vật liệu PBR tự sinh, hiệu ứng "Nghịch Thiên", bóng chiếu và tích hợp đầy đủ vào game.

## Tiêu chí (viết trước khi sửa và đo, 2026-12-19; cập nhật 7A fix cùng ngày)

### Phần 7A — Chuyển động của đảo (`src/shared`, không có đồ họa)

| Hạng mục | Mục tiêu |
| :--- | :--- |
| Hàm quỹ đạo thuần | `islandPose(seed, worldTimeSeconds)` trả `{ x, y, z, rotationY }`, đặt trong `src/shared`, không import Three.js, tất định từng bit giữa client và server headless |
| Đường bay trơn & tốc độ | Quỹ đạo giả ngẫu nhiên theo `seed`, vận tốc và gia tốc liên tục (`C²`), tốc độ ngang chậm trong `3–8 m/s` (hằng số dễ chỉnh), xoay hướng từ từ |
| Tốc độ & gia tốc dọc | Ở mọi thời điểm trong `24 giờ`: `|vy| ≤ 1,0 m/s` và `|ay| ≤ 0,02 m/s²`; bao địa hình mượt tầm `2–3 km` để đảo nâng dần từ xa trước khi tới núi |
| Biên thế giới & độ cao (`24 giờ`) | Luôn nằm trong `TERRAIN_BOUNDS` cách biên tối thiểu `4.000 m`; không bao giờ dưới `900 m`; trung vị độ cao trong `1100–1200 m`, `≥ 80%` thời gian trong `900–1500 m` (cho phép tạm vượt `> 1500 m` khi vượt núi) |
| Địa điểm mesh di động | Các hàm `supportHeight`, `blocks`, `ceiling`, `worldColliders`, `isWorldSolid`, `segmentClear` nhận được tư thế hiện tại của đảo; địa điểm tĩnh (bệ thử Phase 6) hoạt động y như cũ |
| Đứng yên trên đảo đang bay | Đứng yên `60 s` ở `60 Hz` trên đảo đang bay và xoay: độ cao so với mặt đảo lệch `≤ 1 mm`, vị trí cục bộ trên đảo trôi `≤ 1 cm`, `0` khung hình lơ lửng |
| Đi bộ trên đảo đang xoay | Đi bộ mượt trên đảo đang bay/xoay, collider trên đảo di chuyển cùng đảo; không trượt, không rung, không lọt xuống khi đảo lên/xuống dốc |
| Giữ quán tính khi rời đảo | Khi nhảy, né (`dodge`) hay bước khỏi mép, người chơi nhận vận tốc 3D của đảo tại điểm chân (tịnh tiến + tiếp tuyến xoay) và giữ khi trên không. Nhảy tại chỗ lúc đảo leo và hạ nhanh nhất: điểm đáp lệch `≤ 5 cm` theo tọa độ cục bộ của đảo. Nhảy liên tục `20` lần: không rơi khỏi đảo, `0` khung hình kẹt trong đảo |
| Rơi khỏi mép đảo | Bước/né khỏi mép đảo đang bay thì mang quán tính đảo, rơi tự do và đáp đúng mặt đất bên dưới (`≤ 1 cm`) |
| Người dưới đất cùng `(x, z)` | Actor đứng và đi dưới mặt đất ngay bên dưới đảo đang bay không bị kéo theo đảo và không bị nâng/chặn |
| Đồng hồ thế giới | Một hàm chung `worldTime()` dùng cho cả client và server, hỗ trợ đóng băng (`freeze`) và đặt thời gian (`setTime`) khi debug |
| Hồi quy & QA | `npm run qa:world` (gồm mục `13–21` trong `scripts/qaMultiLayer.ts`), `npm run qa:spells`, `npm run qa:data`, `npm run build` đều đạt; không đổi ảnh hay GPU khi chưa bật đảo |

### Phần 7B — Block-out và duyệt tỷ lệ *(đã dựng — chờ chủ dự án duyệt trước khi vào 7C)*

| Hạng mục | Mục tiêu |
| :--- | :--- |
| Phân tích ảnh mẫu | Phân tích silhouette, tỷ lệ, vật liệu chính, chi tiết đặc trưng từ `docs/phase7_reference/` |
| Hình khối thô | Đảo rộng `450–500 m` (nghiêng mức trên vì bay cao `900–1500 m`), đáy hình nón ngược có nhũ đá, tường thành, tháp, cổng, cầu; có mặt đi bộ trên đỉnh |
| Ảnh duyệt | Chụp từ mặt đất ở độ cao trung vị (`~1173 m`) và `1500 m`, từ xa (`2–6 km`) và từ trên đảo; dừng chờ chủ dự án duyệt trước khi vào 7C |

### Phần 7C & 7D — Chi tiết, hiệu ứng, tích hợp & ngân sách *(chưa làm)*

| Hạng mục | Mục tiêu |
| :--- | :--- |
| Ngân sách hình học & draw call | LOD0 cả thành `≤ 300–500k` tam giác; gộp mesh theo vật liệu; thêm tối đa `~+40` draw call ở gần và `+10` ở xa |
| Hiệu ứng & thực vật | Trim sheet PBR tự tạo bằng code (ghi nhận `CREDITS.md`), thác nước chảy ngược, đá vụn quay, vòng rune, xích đá, mây/sương dưới đáy, cây cỏ dùng hệ Giai đoạn 4, bóng đổ xuống mặt đất |
| LOD & Impostor | `LOD0 → LOD2 → impostor` nhìn đúng từ dưới lên; ghi rõ xử lý rune xa khi impostor không có emissive |
| Tích hợp & Debug | Mini-map & bản đồ `M` hiển thị vị trí thời gian thực; `enabledByDefault: true`, tắt bằng `?island=0`; `__HUB_CITY__.island` (`teleportOnto`, `freeze`, `setTime`, `pose`, `stats`); bookmark `S2` cố định thời gian |
| Nghiệm thu hình ảnh & hiệu năng | `S2` đạt `≥ 4/5` ở tiêu chí 2, 3, 8 của [SCORECARD.md](SCORECARD.md); đo `npm run qa:perf` có/không có đảo (trung vị 3 lượt, Medium & High); tắt đảo thì ảnh và GPU không đổi |

---

## Kết quả

### Phần 7A — Chuyển động của đảo (2026-12-19, đã cập nhật `Phase 7A fix` & `Phase 7A tune`)

| Hạng mục | Kết quả | Đạt? |
| :--- | :--- | :---: |
| Hàm quỹ đạo thuần (`islandPose`) | Đặt tại `src/shared/floatingIsland.ts`, không import Three.js/DOM/I/O; 500 mẫu trong 24 h khớp từng bit giữa 2 lượt (`0` sai khác); đổi `seed` cho quỹ đạo khác | ĐẠT |
| Biên thế giới (24 giờ, `86.401` mẫu 1 s) | Khoảng cách nhỏ nhất tới biên `TERRAIN_BOUNDS`: `6.817,5 m` (yêu cầu `≥ 4.000 m`) | ĐẠT |
| Phân bố độ cao (`24 giờ`, đỉnh cao nhất `982,6 m`) | `p10 / trung vị / p90` = **`1.092,9 / 1.173,1 / 1.531,7 m`**; trong `900–1500 m` đạt **`86,7%`** (so với mặt đất/biển) và **`84,9%`** (so với địa hình 8 m); biên `[917,5 .. 1.889,8] m` (không bao giờ `< 900 m`) | ĐẠT |
| Tốc độ & gia tốc dọc (24 giờ + 60 Hz tại đỉnh) | `|vy|` trung vị / p99 / max = **`0,1626 / 0,7013 / 0,7321 m/s`** (`≤ 1,0 m/s`; 60 Hz peak `0,7321`, leo `+0,732` @ `t=25743 s`, hạ `-0,714` @ `t=18294 s`). `|ay|` trung vị / p99 / max = **`0,00038 / 0,00263 / 0,00403 m/s²`** (`≤ 0,02 m/s²`; 60 Hz peak `0,00403`) | ĐẠT |
| Tốc độ ngang, xoay & độ trơn `C²` | Tốc độ ngang `[3,32 .. 7,20] m/s` (trong `3–8 m/s`), xoay tối đa `0,193°/s`; 60 Hz tại đỉnh: `max |dv| = 0,00008 m/s`, `max |da| = 0,00000 m/s²`; toàn 24 h (`1 s`): `max |da| = 0,00002 m/s²` | ĐẠT |
| 6 hàm truy vấn theo tư thế động | `supportHeight`, `blocks`, `ceiling`, `worldColliders`, `isWorldSolid`, `segmentClear` nhận cả tư thế hiện tại và `poses` truyền tường minh (`t + 1800 s`, đảo đi `10.760 m`) | ĐẠT |
| Đứng yên trên đảo bay `60 s` @ `60 Hz` | Đảo dịch ngang `399,3 m`, đổi cao `43,8 m`, xoay `11,39°`: lệch độ cao `0,0000 mm` (`≤ 1 mm`), trôi cục bộ `0,0000 mm` (`≤ 10 mm`), `0` khung hình lơ lửng; 2 lượt khớp từng bit | ĐẠT |
| Đi bộ trên đảo đang xoay & collider động | Đi theo hướng cục bộ `(0, 0) → (8,40, 0,00) → (8,40, 4,20)`, `0` khung hình lơ lửng; cột collider động chặn đúng ở `1,11 m` từ trục (`r 0,72 + 0,40`) | ĐẠT |
| Nhảy tại chỗ trên đảo đang bay & xoay (lúc leo & hạ nhanh nhất) | Leo nhanh nhất (`+0,732 m/s`, đảo đi `4,33 m`, `+0,476 m` trong 37 frame): lệch điểm đáp cục bộ **`0,056 cm`** (`≤ 5 cm`), `0` kẹt. Hạ nhanh nhất (`-0,714 m/s`, đảo đi `4,59 m`, `-0,464 m` trong 37 frame): lệch **`0,065 cm`** (`≤ 5 cm`), `0` kẹt | ĐẠT |
| Nhảy liên tục `20` lần (lúc leo & hạ nhanh nhất) | Leo nhanh nhất: `20/20` đáp trên đảo (đảo đi `86,7 m`), `0` kẹt, không rơi, trôi tích lũy `1,12 cm`. Hạ nhanh nhất: `20/20` đáp trên đảo (đảo đi `91,9 m`), `0` kẹt, không rơi, trôi tích lũy `1,30 cm` | ĐẠT |
| Bước / né khỏi mép đảo mang quán tính | Bước khỏi mép nhận `v = 6,66 m/s`, rơi `1.322,4 m`, đáp đất sau `12,73 s`, `|y - ground| = 0,00 mm`. Né (`11 m/s`) khỏi mép ở `0,22 s` nhận đúng `v = 6,68 m/s` của đảo | ĐẠT |
| Người dưới đất cùng `(x, z)` | Đứng yên dưới đảo đang bay `10 s`: trôi ngang `0 m`, lệch cao `0 m`, không bị kéo; đi xuyên dưới cột `4,20 m` không bị chặn | ĐẠT |
| Đồng hồ thế giới (`worldTime`) | Chạy liên tục, đóng băng (`freezeWorldTime`), đặt thời gian (`setWorldTime`), tiến rời rạc (`advanceWorldTime`), tiếp tục không nhảy cóc | ĐẠT |
| Địa điểm tĩnh Phase 6 & hồi quy | Toàn bộ 12 ca tĩnh Phase 6 giữ nguyên kết quả (`0` sai khác); `qa:world`, `qa:spells`, `qa:data`, `npm run build` đạt | ĐẠT |

---

### Phần 7B — Phân tích ảnh mẫu & Block-out (2026-12-19, chờ duyệt)

#### Phân tích 10 ảnh mẫu trong `docs/phase7_reference/`
- **Silhouette:** Đảo bay mang dáng **thoi kép bất đối xứng** (như `images.jpg`, `upf78ydl55l51.jpg`, `SHnH8dMZVPatVxRVmozyNo.jpg`): nửa dưới là khối đá hình nón ngược sâu, vát gân dọc sắc cạnh cùng chùm **nhũ đá lớn nhỏ** nhô xuống và các **mảnh đá vệ tinh** trôi quanh rìa; nửa trên là tòa thành **giật cấp nhiều tầng leo dần về trung tâm**, đạt đỉnh bằng **cụm tháp chóp nhọn trung tâm** vươn cao (không phải mái bằng phẳng).
- **Tỷ lệ:** Chọn bề rộng mặt thành nghiêng mức trên **`480 × 424 m`** (dài **`~526 m`** Bắc–Nam tính cả cầu đá & sân tiền sảnh Nam), chiều cao tổng **`429 m`** (đáy nhũ đá `-231 m` tới đỉnh Tháp Nghịch Thiên `+198 m`, tỷ lệ rộng:cao `~1,12:1`). Với tầm bay `900–1500 m`, đường kính `480 m` tạo góc nhìn ngang `~21°` ở độ cao trung vị `1.173 m` và `~17°` ở `1.500 m` — đủ áp đảo bầu trời mà vẫn đọc rõ khối từ `2–6 km`. Bố cục trục nghi lễ 3 tầng bậc thang (`y = 0 / +20 / +42 m`, cầu thang dốc `19,6–20,1°` đi bộ liền mạch) kết hợp cảm giác đăng quang trục thẳng (`tu-dai-co-do-trung-quoc-bac-kinh.jpg.webp`, `Dark-Souls-3-Anor-Londo-Cropped.avif`, `images (2).jpg`) với độ dày kiến trúc tầng bậc và cụm tháp (`Featured-Image-Leyndell-Royal-Capital-Elden-Ring-1536x864.jpg`, `FntiU8nXEAAt5Wq.jpg`, `images (1).jpg`, `Screenshot 2026-12-19 123446.png`).
- **Vật liệu chính (định hướng cho 7C; 7B dùng khối màu phân tách rõ):**
  1. Đá bazan/phiến xám lạnh trầm cho đáy hình nón ngược, nhũ đá và mảnh vệ tinh.
  2. Đá vôi/hoa cương sáng xám-kem cho tường thành, tháp, bậc thang, Đại Điện (bắt nắng bình minh tốt, tách lớp rõ trên nền trời).
  3. Mái ngói/chóp vàng đồng cổ ánh kim nhẹ (gợi Leyndell & Tử Cấm Thành) tạo điểm nhấn tương phản với đá lạnh.
  4. Đá đen / kim loại cũ cho gờ tầng, khung vòm, lan can, trụ cầu và trụ bay.
- **Chi tiết đặc trưng (dành cho 7C sau khi duyệt tỷ lệ):** trụ bay Gothic sườn Đại Điện, vòm cổng song tháp, đài tròn trung tâm Tầng 2 (`Screenshot 2026-12-19 123446.png`), vòng rune phát sáng quanh lõi đáy (`SHnH8dMZVPatVxRVmozyNo.jpg`), thác nước chảy ngược từ rìa đảo, đá vệ tinh nối xích, lớp mây/sương dưới bụng đảo và cây tán vàng/tím trong sân thành.

#### Kết quả Block-out 7B

| Hạng mục | Kết quả | Đạt? |
| :--- | :--- | :---: |
| Kích thước & bố cục | Mặt thành `480 × 424 m` (+ Cầu Đá `54 m` & Sân Tiền Sảnh Nam → dài `526 m`), cao `429 m` (`-231 .. +198 m`): đáy nón ngược có `14` nhũ đá + mỏm tiền sảnh + `8` đá vệ tinh; `3` tầng bậc thang (`0 / +20 / +42 m`), tường ngoài khép kín, `10` tháp canh, Cổng Chính song tháp (`90 m`), `10` cánh điện mái vàng, `4` tháp nội thành (`128–140 m`), Đại Điện chữ thập có trụ bay + `2` tháp mặt tiền (`162 m`) + Tháp Trung Tâm (`198 m`) | ĐẠT |
| Hình học, LOD & draw call (`npm run build:landmarks`) | Gộp theo vật liệu (`5–6` draw call): `LOD0` **`8.002` tris** (`156,1 KB`), `LOD1` **`4.574` tris** (`100,8 KB`), `LOD2` **`1.524` tris** (`38,6 KB`); `walk.bin` `244 × 267 @ 2 m` (`yStep = 4,17 mm`); giấy phép tự tạo trong `CREDITS.md` hợp lệ | ĐẠT |
| Đứng & đi bộ trên đảo | `teleportOnto(0, 285)` trong trình duyệt đặt nhân vật đúng mặt Sân Tiền Sảnh (`deck offset = 0,001 m`); 3 cầu thang dốc `19,6–20,1°` đi liền mạch từ Tầng 1 → Tầng 3 qua vòm Cổng Chính (`24 m` rộng) | ĐẠT |
| Chuyển LOD & Impostor | Kiểm chứng trong Chrome: `298–553 m` (`LOD0`), `1.283–2.052 m` (`LOD1`), `2.326–4.070 m` (`LOD2`), `6.069 m` (`imposter`, `2` tris) | ĐẠT |
| Ảnh duyệt (`docs/phase7_shots/`) | 9 ảnh: từ mặt đất ở trung vị `1.173 m` (`blockout_ground_median.png`, `blockout_ground_horizon_median.png`) và `1.500 m` (`blockout_ground_1500m.png`, `blockout_ground_horizon_1500m.png`); từ xa `2 / 4 / 6 km` lúc bình minh (`blockout_far_2km.png`, `blockout_far_4km.png`, `blockout_far_6km.png`); trên đảo (`blockout_on_island_gate.png`, `blockout_on_island_overview.png`) | CHỜ DUYỆT |
| Hồi quy khi tắt đảo | `enabledByDefault: false` (chỉ bật bằng `?ml=citadel`); không có `?ml=` thì không tải gì; `qa:world`, `qa:spells`, `qa:data`, `npm run build` đạt | ĐẠT |

## Cách hoạt động

### Phần 7B — Block-out Nghịch Thiên thành
- **`scripts/lib/citadelBlockout.ts` & `scripts/buildMeshLandmarks.ts`:** generator khối thô thuần TypeScript, gộp mesh theo `5` vật liệu (`citadel_under_rock`, `citadel_deck_stone`, `citadel_wall_stone`, `citadel_dark_trim`, `citadel_gold_roof`) + `DECOR_satellites`. Đáy đá, 3 bậc sân, cầu và cầu thang tạo thành thân đặc và lớp đi bộ (`WALK`); tường, tháp, mái và vòm cổng dùng prefix `DECOR_` kết hợp collider hộp/trụ (`COL_BOX`/`COL_CYL`) để lối cổng `24 m` thông hành mà vẫn chặn va chạm chính xác.
- **`src/shared/meshLandmarkCatalog.ts`:** đăng ký `NGHICH_THIEN_CITADEL` gắn `poseAt: islandPose`, ngưỡng `lodDistances: [900, 2200, 4200]`, `imposterMaxDistance: 16000`, `imposterTile: 96`, `enabledByDefault: false` (bật tạm bằng `?ml=citadel` để duyệt 7B; bật mặc định ở 7D).
- **`scripts/qaPhase7BlockoutShots.ts`:** tự tìm hai mốc thời gian thực trên quỹ đạo có độ cao `1.173 m` (trung vị) và `1.500 m` trên đất liền khô, rồi chụp đủ 9 góc duyệt vào `docs/phase7_shots/` bằng Chrome GPU thật.

### Phần 7A — Chuyển động của đảo, địa điểm mesh di động & quán tính rời đảo
- **`src/shared/worldClock.ts`:** đồng hồ thế giới dùng chung (`worldTime`, `setWorldTime`, `freezeWorldTime`, `advanceWorldTime`, `isWorldTimeFrozen`, `resetWorldClock`), không phụ thuộc Three.js/DOM, để client và server headless đọc cùng thời gian thế giới và đóng băng/đặt mốc thời gian khi debug hoặc chụp shot.
- **`src/shared/floatingIsland.ts`:** hàm thuần `islandPose(seed, worldTimeSeconds)` trả `{ x, y, z, rotationY }`.
  - Đường bay ngang là tổng 4 vòng epicycle tỷ số tần số lệch nhau (`C^∞`), pha và hướng sinh tất định từ `SeededRNG`, biên độ tổng bị chặn chặt bên trong `TERRAIN_BOUNDS` (lề tối thiểu `≥ 4.000 m`), vận tốc ngang bị chặn toán học trong `3–8 m/s` (chỉnh qua `ISLAND_CRUISE_SPEED = 5.4`).
  - Bao độ cao `y` dùng **bao nón giới hạn độ dốc** trên lưới cố định bước `1.536 m` (bội chẵn của `macro.atrn` `32 m`): mỗi nút tính `E(p) = max_{|q - p| ≤ 8192} (ground(q) - 0,115 · |q - p|)` (kẹp tại `SEA_LEVEL`), rồi nội suy cubic B-spline 4×4 (`C²`) và cộng `1.105 m` cùng sóng độ cao `±50 m`. Thiết kế này giữ đỉnh núi không bị hạ, đảm bảo độ dốc Lipschitz nên đảo nâng dần từ xa trước núi (`|vy| ≤ 0,73 m/s`, `|ay| ≤ 0,004 m/s²`), đồng thời không làm phồng độ cao trên đồng bằng (trung vị `1.173 m`, `86,7%` thời gian trong `900–1500 m`, tối thiểu `917,5 m`). Các nút lưới được memoize thuần theo `(seed, terrainData.isActive)`.
- **`src/shared/meshLandmarks.ts` & `src/shared/collision.ts`:** `MeshLandmarkPlacement` hỗ trợ `poseAt?: LandmarkPoseFn`. `MeshLandmarkRegistry` lưu `pose`, `prevPose` và mốc thời gian `poseTime` / `prevPoseTime` (`poseStepDt`), cập nhật bounding circle và collider động tại chỗ không cấp phát thừa, đồng thời cho phép truyền `poses?: LandmarkPoseMap` vào `samplesAt`, `supportSurface`, `supportHeight`, `blocks`, `ceiling`, và `poseOverride` vào `worldColliders`. `ColliderGrid` thêm `setDynamicGroup` / `removeDynamicGroup` kiểm tra bằng vòng tròn bao trước khi đẩy va chạm, không ảnh hưởng bucket tĩnh.
- **`src/shared/walkPhysics.ts` & client (`PlayerController`, `MeshLandmarkStreamer`, `LandmarkImposter`, `main.ts`):**
  - `WalkerState` theo dõi `ridingLandmarkId`, vận tốc tức thời tại điểm chân đảo (`platformVx/Vy/Vz`) và quán tính ngang trên không (`airVx/Vz`).
  - Đầu mỗi bước, `updateDynamic` cập nhật tư thế đảo và collider động, sau đó `carryOnMovingLandmark` biến đổi cứng `worldToLandmark(prev) → landmarkToWorld(curr)` (gồm cả tịnh tiến lẫn thành phần tiếp tuyến `ω × r` do đảo xoay), đồng thời ghi nhận `platformVx/Vy/Vz` theo đúng `poseStepDt`.
  - Khi người chơi nhảy (`jumpSpeed > 0`) hoặc bước/né qua mép (`ground.y < s.y - SNAP_DOWN`), `stepVertical` trao `(platformVx, platformVy, platformVz)` vào `(airVx, vy, airVz)`. Khi đang trên không (`!grounded`), `PlayerController` (cả khi đứng/WASD, `dodge` và `stagger`) và `stepAirMomentum` cộng `(airVx * dt, airVz * dt)` vào di chuyển ngang; lúc đáp đất hoặc mặt đảo thì xóa về `0`. Khi không có landmark động (`dynamicCount === 0`), mọi nhánh động bỏ qua ngay.
- **QA:** mục `13–21` trong `scripts/qaMultiLayer.ts` (chạy tự động trong `npm run qa:world`).

---

## Việc còn tồn

- Phần 7B đã dựng xong block-out và 9 ảnh duyệt, **đang chờ chủ dự án duyệt hình khối & tỷ lệ** trước khi triển khai 7C (chi tiết module, trim sheet PBR, thác ngược, rune, xích đá, mây đáy, cây cỏ Giai đoạn 4, bóng chiếu) và 7D (bật mặc định, mini-map/bản đồ `M`, bookmark `S2`, đo `qa:perf`).
- Ở LOD2 block-out hiện còn `minSurfaceGap = 0,48 m` tại đường nối đáy tường với mặt sân `y = 0`; sang 7C sẽ cho chân tường ăn sâu xuống thân đảo để `minSurfaceGap ≥ 2,5 m`.
- Chưa có cơ chế gameplay để người chơi tự lên đảo (chỉ có lệnh debug `__HUB_CITY__.island.teleportOnto()`).
- Quái và NPC trên đảo ngoài phạm vi Giai đoạn 7.

---

## Câu hỏi mở cần chủ dự án chốt

1. **Cách lên và xuống đảo:** Cơ chế gameplay chính thức để người chơi di chuyển lên/xuống Nghịch Thiên thành (thang mây, thuyền bay, cổng dịch chuyển, bậc đá trôi, v.v.).
2. **Sát thương rơi từ đảo:** Rơi từ độ cao `900 m` trở lên xuống đất có mất máu hay chết không? *(Tạm thời: rơi và đáp đất bình thường theo vật lý hiện có.)*
3. **Vùng cấm bay / giới hạn vùng bay:** Đảo có cần tránh bay qua vùng nào không (ví dụ Hub City, vùng an toàn), và có giới hạn vùng bay hẹp hơn toàn quần đảo `TERRAIN_BOUNDS` không?
4. **Quái và NPC trên đảo:** Có bố trí quái hay NPC trên Nghịch Thiên thành ở giai đoạn sau không? *(Ngoài phạm vi Giai đoạn 7.)*
