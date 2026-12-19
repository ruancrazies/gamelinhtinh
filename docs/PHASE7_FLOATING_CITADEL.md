# Giai đoạn 7 — Nghịch Thiên thành (đảo bay di động)

Nghịch Thiên thành là một tòa thành đồ sộ trên hòn đảo bay không cố định, trôi giả ngẫu nhiên trên bầu trời quần đảo Aurelia ở độ cao `900–1500 m` so với mặt đất bên dưới. Giai đoạn này mở rộng hạ tầng địa điểm mesh của [Giai đoạn 6](PHASE6_MESH_LANDMARKS.md) cho địa điểm di động, xây dựng khối thô (block-out) để duyệt tỷ lệ, sau đó hoàn thiện chi tiết kiến trúc, vật liệu PBR tự sinh, hiệu ứng "Nghịch Thiên", bóng chiếu và tích hợp đầy đủ vào game.

> **Lưu ý về dải độ cao:** Mục 1 (Quyết định đã chốt) quy định độ cao bay **`900–1500 m`** so với mặt đất bên dưới, trong khi Mục 3 (7A) còn ghi con số cũ `600–900 m`. Triển khai 7A bám theo Mục 1 (`ISLAND_ALTITUDE_MIN = 900`, `ISLAND_ALTITUDE_MAX = 1500` trong `src/shared/floatingIsland.ts`), đồng thời tách thành hằng số để dễ chỉnh ngay nếu chủ dự án đổi lại.

## Tiêu chí (viết trước khi sửa và đo, 2026-12-19)

### Phần 7A — Chuyển động của đảo (`src/shared`, không có đồ họa)

| Hạng mục | Mục tiêu |
| :--- | :--- |
| Hàm quỹ đạo thuần | `islandPose(seed, worldTimeSeconds)` trả `{ x, y, z, rotationY }`, đặt trong `src/shared`, không import Three.js, tất định từng bit giữa client và server headless |
| Đường bay trơn & tốc độ | Quỹ đạo giả ngẫu nhiên theo `seed`, vận tốc và gia tốc liên tục (không nhảy cóc), tốc độ ngang chậm trong `3–8 m/s` (hằng số dễ chỉnh), xoay hướng từ từ |
| Biên thế giới & độ cao (24 giờ mô phỏng) | Trong `24 giờ` (`86.400 s`), đảo luôn nằm trong `TERRAIN_BOUNDS` cách biên một khoảng an toàn và luôn giữ độ cao `900–1500 m` so với địa hình thật ngay bên dưới (kể cả khi bay qua núi cao và biển sâu) |
| Địa điểm mesh di động | Các hàm `supportHeight`, `blocks`, `ceiling`, `worldColliders`, `isWorldSolid`, `segmentClear` nhận được tư thế hiện tại của đảo; địa điểm tĩnh (bệ thử Phase 6) hoạt động y như cũ |
| Đứng yên trên đảo đang bay | Đứng yên `60 s` ở `60 Hz` trên đảo đang bay và xoay: độ cao so với mặt đảo lệch `≤ 1 mm`, vị trí cục bộ trên đảo trôi `≤ 1 cm`, `0` khung hình lơ lửng |
| Đi bộ trên đảo đang xoay | Đi bộ mượt trên đảo đang bay/xoay, collider trên đảo di chuyển cùng đảo; không trượt, không rung, không lọt xuống khi đảo lên/xuống dốc |
| Rơi khỏi mép đảo | Bước khỏi mép đảo đang bay thì rơi tự do và đáp đúng mặt đất bên dưới (`≤ 1 cm`) |
| Người dưới đất cùng `(x, z)` | Actor đứng và đi dưới mặt đất ngay bên dưới đảo đang bay không bị kéo theo đảo và không bị nâng/chặn |
| Đồng hồ thế giới | Một hàm chung `worldTime()` dùng cho cả client và server, hỗ trợ đóng băng (`freeze`) và đặt thời gian (`setTime`) khi debug |
| Hồi quy & QA | `npm run qa:world` (gồm các ca mới trong `scripts/qaMultiLayer.ts`), `npm run qa:spells`, `npm run qa:data`, `npm run build` đều đạt; không đổi ảnh hay GPU khi chưa bật đảo |

### Phần 7B — Block-out và duyệt tỷ lệ *(chưa làm)*

| Hạng mục | Mục tiêu |
| :--- | :--- |
| Phân tích ảnh mẫu | Phân tích silhouette, tỷ lệ, vật liệu chính, chi tiết đặc trưng từ `docs/phase7_reference/` |
| Hình khối thô | Đảo rộng `300–500 m`, đáy hình nón ngược có nhũ đá, tường thành, tháp, cổng, cầu; có mặt đi bộ trên đỉnh |
| Ảnh duyệt | Chụp từ dưới đất, từ xa (`2–6 km`) và từ trên đảo; dừng chờ chủ dự án duyệt trước khi vào 7C |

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

### Phần 7A — Chuyển động của đảo (2026-12-19)

| Hạng mục | Kết quả | Đạt? |
| :--- | :--- | :---: |
| Hàm quỹ đạo thuần (`islandPose`) | Đặt tại `src/shared/floatingIsland.ts`, không import Three.js/DOM/I/O; 500 mẫu trong 24 h khớp từng bit giữa 2 lượt (`0` sai khác); đổi `seed` cho quỹ đạo khác | ĐẠT |
| Biên thế giới (24 giờ, `86.401` mẫu 1 s) | Khoảng cách nhỏ nhất tới biên `TERRAIN_BOUNDS`: `6.817,5 m` (yêu cầu `≥ 4.000 m`) | ĐẠT |
| Dải độ cao (24 giờ, gồm núi cao & biển sâu) | Trên địa hình 8 m thật: `[971,0 .. 1.417,3] m`; trên mặt đất/mặt biển: `[971,0 .. 1.403,0] m` (dải mục tiêu `900–1500 m`; đỉnh núi cao nhất bay qua `982,6 m`) | ĐẠT |
| Tốc độ, xoay & độ trơn `C²` | Tốc độ ngang `[3,32 .. 7,20] m/s` (trong `3–8 m/s`), xoay tối đa `0,193°/s`. Tại sườn dốc nhất (`60 Hz`, `|vy| = 8,77 m/s`): `max |dv| = 0,00207 m/s`, `max |da| = 0,00014 m/s²`; toàn 24 h (`1 s`): `max |da| = 0,00837 m/s²` | ĐẠT |
| 6 hàm truy vấn theo tư thế động | `supportHeight`, `blocks`, `ceiling`, `worldColliders`, `isWorldSolid`, `segmentClear` nhận cả tư thế hiện tại và `poses` truyền tường minh (`t + 1800 s`, đảo đi `10.098 m`) | ĐẠT |
| Đứng yên trên đảo bay `60 s` @ `60 Hz` | Đảo dịch ngang `306,3 m`, đổi cao `318,8 m`, xoay `11,18°`: lệch độ cao `0,0000 mm` (`≤ 1 mm`), trôi cục bộ `0,0000 mm` (`≤ 10 mm`), `0` khung hình lơ lửng; 2 lượt khớp từng bit | ĐẠT |
| Đi bộ trên đảo đang xoay & collider động | Đi theo hướng cục bộ `(0, 0) → (8,40, 0,00) → (8,40, 4,20)`, `0` khung hình lơ lửng; cột collider động chặn đúng ở `1,12 m` từ trục (`r 0,72 + 0,40`) | ĐẠT |
| Rơi khỏi mép đảo đang bay | Bước khỏi mép lúc `0,43 s`, rơi tự do `1.117,7 m`, đáp đất lúc `10,50 s`, sai số `|y - ground| = 0,00 mm`, `ridingLandmarkId = null` | ĐẠT |
| Người dưới đất cùng `(x, z)` | Đứng yên dưới đảo đang bay `10 s`: trôi ngang `0 m`, lệch cao `0 m`, không bị kéo; đi xuyên dưới cột `4,20 m` không bị chặn | ĐẠT |
| Đồng hồ thế giới (`worldTime`) | Chạy liên tục, đóng băng (`freezeWorldTime`), đặt thời gian (`setWorldTime`), tiến rời rạc (`advanceWorldTime`), tiếp tục không nhảy cóc | ĐẠT |
| Địa điểm tĩnh Phase 6 & hồi quy | Toàn bộ 12 ca tĩnh Phase 6 giữ nguyên kết quả (`0` sai khác); `qa:world`, `qa:spells`, `qa:data`, `npm run build` đạt | ĐẠT |

---

## Cách hoạt động

### Phần 7A — Chuyển động của đảo & địa điểm mesh di động
- **`src/shared/worldClock.ts`:** đồng hồ thế giới dùng chung (`worldTime`, `setWorldTime`, `freezeWorldTime`, `advanceWorldTime`, `isWorldTimeFrozen`, `resetWorldClock`), không phụ thuộc Three.js/DOM, để client và server headless đọc cùng thời gian thế giới và đóng băng/đặt mốc thời gian khi debug hoặc chụp shot.
- **`src/shared/floatingIsland.ts`:** hàm thuần `islandPose(seed, worldTimeSeconds)` trả `{ x, y, z, rotationY }`. Đường bay ngang là tổng 4 vòng epicycle tỷ số tần số lệch nhau (`C^∞`), pha và hướng sinh tất định từ `SeededRNG`, biên độ tổng bị chặn chặt bên trong `TERRAIN_BOUNDS` (lề tối thiểu `≥ 4.000 m`), vận tốc bị chặn toán học trong `3–8 m/s` (chỉnh qua `ISLAND_CRUISE_SPEED = 5.4`). Độ cao `y` trượt trên lưới tham chiếu `256 m` làm mượt bằng tensor-product cubic B-spline 4×4 (`C²`) đọc từ bản đồ `macro.atrn` luôn nạp sẵn (kẹp tại `SEA_LEVEL`), cộng sóng độ cao chậm, nên vừa trơn `C²` vừa giữ chặt trong `900–1500 m` trên cả núi cao lẫn biển sâu mà không bị `TerrainTileMissingError`.
- **`src/shared/meshLandmarks.ts` & `src/shared/collision.ts`:** `MeshLandmarkPlacement` hỗ trợ hàm `poseAt?: LandmarkPoseFn`. `MeshLandmarkRegistry` lưu `pose` và `prevPose`, hỗ trợ `setPose` / `updateDynamic` (cập nhật bounding circle và collider động tại chỗ, không cấp phát thừa mỗi frame) và cho phép truyền `poses?: LandmarkPoseMap` vào `samplesAt`, `supportSurface`, `supportHeight`, `blocks`, `ceiling`, đồng thời `worldColliders(p, asset, poseOverride?)` nhận tư thế tùy chọn. `ColliderGrid` thêm `setDynamicGroup` / `removeDynamicGroup` kiểm tra bằng vòng tròn bao trước khi đẩy va chạm, không ảnh hưởng bucket tĩnh.
- **`src/shared/walkPhysics.ts` & client (`PlayerController`, `MeshLandmarkStreamer`, `LandmarkImposter`, `main.ts`):** `WalkerState` theo dõi `ridingLandmarkId` từ `supportSurface`. Đầu mỗi bước, `updateDynamic` cập nhật tư thế đảo và collider động, sau đó `carryOnMovingLandmark` (dùng `worldToLandmark(prev) → landmarkToWorld(curr)`) dịch chuyển và xoay người chơi (cả `yaw` và `camYaw`) theo thân cứng của đảo trước khi nhận input WASD và `stepVertical`. Khi không có landmark động (`dynamicCount === 0`), mọi nhánh động bị bỏ qua ngay.
- **QA:** mục `13–19` trong `scripts/qaMultiLayer.ts` (chạy tự động trong `npm run qa:world`).

---

## Việc còn tồn

- Phần 7B (block-out & duyệt tỷ lệ), 7C (chi tiết, vật liệu, hiệu ứng, bóng, LOD/impostor) và 7D (tích hợp mini-map/bản đồ, debug API, bookmark S2, đo hiệu năng) chưa triển khai.
- Chưa có cơ chế gameplay để người chơi tự lên đảo (chỉ có công cụ debug ở 7D).
- Quái và NPC trên đảo ngoài phạm vi Giai đoạn 7.

---

## Câu hỏi mở cần chủ dự án chốt

1. **Dải độ cao bay:** Mục 1 (Quyết định đã chốt) ghi `900–1500 m`, còn Mục 3 (7A) và Mục 2 ghi `600–900 m`. Chủ dự án xác nhận giữ `900–1500 m` hay chỉnh về `600–900 m`?
2. **Cách lên và xuống đảo:** Cơ chế gameplay chính thức để người chơi di chuyển lên/xuống Nghịch Thiên thành (thang mây, thuyền bay, cổng dịch chuyển, bậc đá trôi, v.v.).
3. **Sát thương rơi từ đảo:** Rơi từ độ cao hàng trăm mét xuống đất có mất máu hay chết không? *(Tạm thời: rơi và đáp đất bình thường theo vật lý hiện có.)*
4. **Vùng cấm bay / giới hạn vùng bay:** Đảo có cần tránh bay qua vùng nào không (ví dụ Hub City, vùng an toàn), và có giới hạn vùng bay hẹp hơn toàn quần đảo `TERRAIN_BOUNDS` không?
5. **Quái và NPC trên đảo:** Có bố trí quái hay NPC trên Nghịch Thiên thành ở giai đoạn sau không? *(Ngoài phạm vi Giai đoạn 7.)*
