# Kế hoạch đồ họa Photorealistic & hai địa điểm mới

Dự án: Hub City / lục địa Aurelia (Three.js + TypeScript + Vite)
Phạm vi: nâng đồ họa web lên mức photorealistic, tạo địa hình đặc trưng, thêm **Nghịch Thiên thành** (đảo bay) và **Cung điện đáy biển**, rồi chuẩn bị dữ liệu để chuyển sang UE5/Unity.

> Tài liệu kế hoạch gốc đã được cập nhật theo các quyết định đã duyệt từ Giai đoạn 0, 1A và 1B (`WORLD_SCALE = 7.68`, quần đảo `46.08 × 46.08 km` gồm 7 khối đất liền `~972 km²`, dữ liệu địa hình Option C `8 m` tiles / `32 m` macro, và đo hiệu năng thực tế trong [`docs/PERF_BASELINE.md`](PERF_BASELINE.md)).

## Trạng thái (cập nhật 2026-12-20)

**Đã xong Giai đoạn 0 → 7 (Giai đoạn 7 — Nghịch Thiên thành đã hoàn tất và được duyệt 7A → 7B → 7C rev4 → 7D, bật mặc định trong game với vỏ mây ma lực + 15 mây trời thường, bookmark `S2`/`S2_eye` và điểm SCORECARD `4.13 / 5`).** Bảng chi tiết theo pha: [`docs/REBUILD_BLUEPRINT.md`](REBUILD_BLUEPRINT.md), mục 8.

| Giai đoạn | Trạng thái | Tài liệu / bằng chứng |
| --- | --- | --- |
| 0 — Nền tảng & chuẩn mực | Xong | [`SCORECARD.md`](SCORECARD.md), [`PERF_BASELINE.md`](PERF_BASELINE.md), `docs/baseline/` |
| 1 — Hình dạng thế giới (1A, 1B, 1C) | Xong (mốc `phase1c-complete`) | [`WORLD_MAP.md`](WORLD_MAP.md), `docs/phase1b_shots/`, `docs/phase1c_shots/`, `docs/phase1c_verify/` |
| 2 — Ánh sáng, bầu trời, khí quyển, hậu kỳ, chân trời xa | Xong (mốc `phase2b-complete`) | `docs/phase2a_shots/`, `docs/phase2b_shots/`, điểm S1 ở [`SCORECARD.md`](SCORECARD.md) mục 4 |
| 3 — Mặt đất PBR | Xong | [`REGION_MATERIALS.md`](REGION_MATERIALS.md), `docs/phase3a_shots/` → `phase3c_shots/` |
| 4 — Thực vật, đá, clutter | Xong (4A Stage 1–4) | [`PHASE4A_STAGE2.md`](PHASE4A_STAGE2.md), [`PHASE4A_STAGE3.md`](PHASE4A_STAGE3.md), [`PHASE4A_STAGE4.md`](PHASE4A_STAGE4.md); tồn đọng chuyển sang [`PHASE4B_NOTES.md`](PHASE4B_NOTES.md) |
| 5 — Nước mặt | Xong | [`PHASE5_WATER.md`](PHASE5_WATER.md), `docs/phase5_shots/` |
| 6 — Hạ tầng "địa điểm mesh" | Xong | [`PHASE6_MESH_LANDMARKS.md`](PHASE6_MESH_LANDMARKS.md), `packages/shared/scripts/qaMultiLayer.ts` trong `qa:world` |
| **7 — Nghịch Thiên thành** | **Xong (7A–7D đã duyệt)** | [`PHASE7_FLOATING_CITADEL.md`](PHASE7_FLOATING_CITADEL.md), [`SCORECARD.md`](SCORECARD.md) (mục 5, `S2 = 4.13 / 5`), `docs/phase7_shots/`, `packages/shared/scripts/qaMultiLayer.ts` |
| **8 — Cung điện đáy biển** | **Xong, chờ duyệt ảnh và luật bơi** | [`PHASE8_UNDERSEA.md`](PHASE8_UNDERSEA.md), `docs/phase8_shots/`, `npm run qa:swim` |
| **9 — Tối ưu, tier, QA tổng** | **Xong phần tự làm được**; tự chấm `S1` 4.05, `S2` 4.13, `S3` 4.09, chờ duyệt; chưa thử trên GPU tích hợp và Apple M | [`PERF_BASELINE.md`](PERF_BASELINE.md), [`SCORECARD.md`](SCORECARD.md) Mục 7 |
| **10 — Xuất sang UE5/Unity** | **Xong script và kiểm tra dữ liệu; chưa nhập thử vào engine** | [`PHASE10_EXPORT.md`](PHASE10_EXPORT.md), `npm run qa:export` |

**Việc còn treo trước khi sang Giai đoạn 7–8:**
- Chấm lại [`SCORECARD.md`](SCORECARD.md) cho S1: tiêu chí 4 (mặt đất) và 5 (cây bụi) vẫn ghi "chưa đổi" từ sau Pha 2B, chưa chấm lại sau Giai đoạn 3–4.
- Chốt luật bơi và cách lên đảo bay (mục 7) trước khi bắt đầu Giai đoạn 7 và 8.
- Các tag `phase1c-complete`, `phase2b-complete` chưa có trong repo này: cần đẩy lên nếu muốn dùng làm mốc.

> Mục 1 bên dưới mô tả hiện trạng **trước** Giai đoạn 2, giữ lại làm mốc so sánh.

---

## 1. Trả lời nhanh: đồ họa hiện tại đã "chuẩn" chưa?

**Về kỹ thuật: đúng chuẩn Three.js/WebGL.** Project dùng `MeshStandardMaterial`, `EffectComposer` (bloom + pass GLSL riêng), shader bầu trời tự viết, đổ bóng hai tầng (2048 + 1024), tone mapping ACES, chunk địa hình 3 mức LOD. Không có lỗi kiến trúc nào cản việc nâng cấp.

**Về chất lượng photorealistic: chưa.** Các điểm cụ thể:

| Hạng mục | Hiện trạng | Vấn đề |
| --- | --- | --- |
| Mặt đất | Vertex color × texture canvas 256 px (`plaster`) lặp lại, bump nhẹ | Không có PBR, không normal map, lặp rõ |
| Hậu kỳ | Viền anime, bóng tím, tăng bão hòa 1.16, grade Shinkai | Phong cách hoạt hình, đi ngược photorealistic |
| Ánh sáng | 2 đèn mặt trời + hemisphere + `FogExp2` | Không thấy IBL/envMap, không AO, sương không theo vật lý |
| Cây, đá | 16 kiểu low-poly gộp một mesh mỗi chunk | Silhouette thô, không LOD thật, không gió |
| Nước | Mặt nước theo chunk | Chưa có khúc xạ, bọt bờ, hấp thụ theo độ sâu |
| Antialias | `antialias: true` trên renderer | Không có tác dụng khi đi qua EffectComposer, cần SMAA/TAA |
| Asset | Quy ước "100% procedural, không asset ngoài" | Phải bỏ quy ước này mới đạt photoreal |

Thông số nền đã chốt: Three **`0.172.0`** (đã ghim cứng cùng `@types/three`), `WORLD_SCALE = 7.68` (`46.08 × 46.08 km`, `972.14 km²` đất liền trên 7 khối lục địa/đảo), dữ liệu địa hình `144` tile `8 m` + `macro` `32 m` (`12.44 MB` gz), camera `fov 46`, `far 6500` *(sẽ mở rộng ở Giai đoạn 2 cùng lớp địa hình chân trời xa)*, chunk `240 m`, bước lưới `2.5/5/15/30 m`, tầm nhìn chunk `VISIBLE = 2700 m`.

---

## 2. Mức chất lượng mục tiêu (từ ảnh tham chiếu)

Ảnh tham chiếu là khung hình tĩnh: trạm xăng sa mạc lúc hoàng hôn, xe van cổ, dãy núi tím phía xa.

### 2.1 Ảnh này làm gì để trông "thật"

1. **Bầu trời** có dải màu hồng-cam-tím và các vệt mây dài, dải động rất rộng.
2. **Núi nhiều lớp** mờ dần về xa (aerial perspective), chuyển sắc tím.
3. **Ánh sáng thấp, ấm**, bóng dài, có viền sáng (rim) trên xe và mái.
4. **Vật phát sáng**: mái đèn neon xanh, biển hiệu, cửa sổ ấm. Ánh sáng tràn ra mặt đất.
5. **Mặt đất** là sỏi và đất khô, vô số hạt nhỏ, không lặp.
6. **Tiền cảnh**: bụi cây khô, hơi mờ (độ sâu trường ảnh).
7. **Quang học máy ảnh**: DOF, bloom nhẹ, hạt phim, grade màu.
8. **Vật thể có chi tiết**: xe, bơm xăng, biển hiệu.

### 2.2 Trần chất lượng (nói thẳng)

- Khung hình trên có vẻ đến từ ảnh chụp hoặc render offline/AI: có GI thật, DOF thật và hàng chục nghìn chi tiết nhỏ. Web real-time (WebGL2) **không đạt 100%** ở mọi hướng nhìn.
- Mục tiêu thực tế: **70–85% cảm giác** ở các "shot mẫu" được dàn dựng (ánh sáng baked, góc camera chọn trước, clutter dày ở tiền cảnh), và thấp hơn một chút khi đi tự do.
- Mức 100% là việc của UE5 (Lumen, Nanite, Megascans), đúng với kế hoạch chuyển engine của bạn. Phiên bản web dùng để **chốt phong cách và dữ liệu thế giới**.
- Mức High cần GPU rời hoặc chip Apple M-series. Máy yếu dùng tier Medium/Low.

### 2.3 Cách đo "đạt hay chưa": thang chấm 8 tiêu chí

Mỗi shot mẫu được chấm 0–5 cho từng tiêu chí, so cạnh ảnh tham chiếu:

1. Bầu trời & dải màu 2. Khí quyển / độ sâu lớp 3. Hướng sáng, bóng, rim 4. Vật liệu mặt đất 5. Cây bụi & clutter tiền cảnh 6. Phát sáng & ánh sáng tràn 7. Quang học máy ảnh 8. Chi tiết vật thể

**Đạt** khi điểm trung bình **≥ 4/5** ở cả 3 shot mẫu trên tier High, và không tiêu chí nào dưới 3.

### 2.4 Ba shot mẫu cố định (camera bookmark)

| Shot | Cảnh | Vì sao chọn |
| --- | --- | --- |
| S1 | Hoàng hôn sa mạc, giống ảnh tham chiếu (vùng [19] hoặc [11], tông cam-nâu) | Thử bầu trời, núi xa, mặt đất sỏi, đèn neon |
| S2 | Nghịch Thiên thành nhìn từ xa lúc bình minh | Thử khí quyển, mây, công trình đồ sộ |
| S3 | Trong nước, nhìn cung điện từ xa | Thử hấp thụ nước, caustics, tia sáng |

---

## 3. Quyết định kỹ thuật cần chốt

1. **Địa hình bake thay vì hàm thuần.** Xói mòn và sông cần tính trên cả lưới. Script `build:terrain` sinh từ seed và xuất `data/world_height` (16-bit) + bản đồ vùng + độ ẩm. `getTerrainHeight` đọc heightmap cộng noise chi tiết. Đổi lại: Reroll SEED cho thế giới ngoài Hub phải bake lại. Dữ liệu này cũng là thứ mang sang UE5/Unity.
2. **Bỏ quy ước "100% procedural".** Dùng texture PBR CC0 (Poly Haven, ambientCG), glTF cho cây, đá, công trình. Megascans trên Fab có điều khoản riêng theo engine, kiểm tra giấy phép trước khi dùng cho web.
3. **Giữ WebGL2.** `WebGPURenderer` của Three còn đang trưởng thành, chỉ đánh giá lại sau Giai đoạn 9.
4. **Công trình đồ sộ không làm bằng heightfield.** Heightfield chỉ là mặt 2.5D, không có vách ngược hay đảo lơ lửng. Cần hệ "địa điểm mesh" riêng (Giai đoạn 6).
5. **Asset hero cần họa sĩ 3D hoặc Blender.** Công cụ agent viết code (như Antigravity) lo hạ tầng, shader, script bake, kiểm thử. Mô hình thành, cung điện, cây có chất lượng cao phải đến từ Blender, kit có sẵn hoặc nguồn ngoài, rồi agent tích hợp.

---

## 4. Các giai đoạn

Kích thước ước lượng: **S** nhỏ, **M** vừa, **L** lớn, **XL** rất lớn. Thứ tự: 0 → 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8 → 9 → 10 (Giai đoạn 2 và 3 có thể song song nếu có hai người).

### Giai đoạn 0 — Nền tảng & chuẩn mực (S) — ✅ Hoàn thành

**Việc cần làm**
- Chốt bảng ảnh tham chiếu (ảnh hiện có + 1 ảnh cho mỗi shot S2, S3).
- Thêm 3 camera bookmark S1–S3 và chụp ảnh baseline bằng chức năng chụp PNG có sẵn (F1).
- Ghim phiên bản Three.js, thiết lập đo FPS/triangles/draw calls/VRAM theo từng tier.
- Đặt ngân sách đề xuất: tier High 60 fps ở 1080p trên GPU tầm trung (khoảng ≤ 1.5 triệu tam giác nhìn thấy, ≤ 1500 draw call); tier Low chạy được trên GPU tích hợp.
- Tạo file chấm điểm 8 tiêu chí (mục 2.3).

**Nghiệm thu:** có ảnh baseline S1–S3, có bảng đo ban đầu, có file chấm điểm.

### Giai đoạn 1 — Hình dạng thế giới (L, chia 1A → 1B → 1C) — ✅ Hoàn thành

Giải quyết vấn đề địa hình vuông vắn cũ và nâng cấp Aurelia lên **quần đảo `46.08 × 46.08 km` (`WORLD_SCALE = 7.68`, `~972 km²` đất liền trên 7 khối tách biệt bởi biển)** với định dạng dữ liệu **Option C (`144` tile `8 m` + `macro` `32 m`)**:

- **Pha 1A (hoàn thành):** Pipeline dữ liệu Option C (`packages/shared/scripts/buildTerrain.ts`, `worldTerrainData.ts`), nạp buffer thuần TS vào `packages/shared/src` (cấm fallback âm thầm sang macro cho gameplay), giữ Hub `0.0000 m` và `applySites` analytic, đo biên giới `±5°` và diện tích vùng trong `qa:worldmap`.
- **Pha 1B (hoàn thành — Phương án B đã chốt):** Chuyển sang `WORLD_SCALE = 7.68`, 7 khối lục địa/đảo (`L1`–`L7`, xem chi tiết từng vùng trên từng khối trong [`docs/WORLD_MAP.md`](WORLD_MAP.md)), biên giới Voronoi đa tầng trộn `500–800 m` world space mỗi bên (`11.7%` biên song song trục `±5°`), dãy núi spline liên tục, bờ biển fractal (giữ bán đảo `[21]` & vịnh `[15]`), giữ 2 lớp núi trong `2.7 km` tại `S1`, trời trống cố định `y = 1100 m` cho Nghịch Thiên thành tại `(2040, -6000)` (`S2`), và rãnh biển `~97 m` tại `(-16100, -180)` cho Cung điện đáy biển (`S3`).
  - *Lỗi hình ảnh phát hiện từ ảnh baseline `S1.png` cũ:* Các vệt thẳng đứng mảnh lơ lửng trên đỉnh núi bên trái là **`site_thunder_pillars`** (vùng `[5]`, cách camera `4,000 m`) vẫn được `RegionLandmarks` dựng lên không có culling khi `TerrainBuilder` đã cắt bỏ địa hình ngoài `VISIBLE = 2,700 m`. Lỗi này được xử lý bằng địa hình chân trời xa (Giai đoạn 2) và culling/impostor landmark (Giai đoạn 6).
- **Pha 1C (hoàn thành — mốc `phase1c-complete`):**
  1. Xói mòn thủy lực và nhiệt (offline, xác định từ seed, không đường ghép giữa tile `8 m`).
  2. Sông và hồ sinh từ dòng chảy: định nghĩa sông dạng spline và khắc analytic (để kênh hẹp không bị vỡ trên lưới `8 m`), tuyệt đối không chảy ngược dốc, khớp sông Hub và sông `[13]`; tạo cầu/ngầm nơi đường cắt sông.
  3. Hình dáng đặc trưng từng vùng: núi lửa `[10]`, cồn cát `[19]`, bậc thang `[9]`/`[12]`, hồ sụt `[18]`, đầm lầy `[8]`, quần đảo `[14]` và các vùng còn lại theo GDD; sinh bản đồ độ ẩm từ dòng chảy.
  4. Chạy lại `build:roads`, kiểm tra điểm dịch chuyển, vị trí thị trấn, collider và ảnh trước/sau `qa:shots`.

**Nghiệm thu**
- `qa:world` đạt: độ cao Hub không đổi (`0.0000 m`), **mọi vùng đi bộ được (`≤ 46°`) bên trong chính khối đất liền của nó, và mọi khối đất liền chính (`L1`–`L7`) đều có ít nhất 1 điểm dịch chuyển (teleport) hợp lệ** (liệt kê rõ từng vùng thuộc khối nào).
- `qa:worldmap`: dưới `15%` đoạn biên giới song song trục X/Z (`±5°`); không vùng nào mất hoặc biến dạng bất hợp lý.
- Ảnh bản đồ (M) và close-up hill-shade cho thấy bờ biển, núi, sông, xói mòn và địa hình đặc trưng từng vùng rõ nét.

### Giai đoạn 2 — Ánh sáng, bầu trời, khí quyển, hậu kỳ & chân trời xa (M) — ✅ Hoàn thành (`phase2b-complete`)

Đây là bước đem lại thay đổi thị giác lớn nhất, và là nền để chấm S1.

**Việc cần làm**
- Gỡ hậu kỳ hoạt hình: viền anime, bóng tím, tăng bão hòa, grade Shinkai.
- Bầu trời vật lý (Rayleigh/Mie) với dải hoàng hôn rộng và preset bình minh (`dawn`); mây nhiều lớp theo camera.
- IBL: chụp sky vào cubemap, `PMREMGenerator`, gán `scene.environment`.
- Mặt trời với 3–4 cascade bóng bám camera (thay hai đèn khóa Hub hiện tại), GTAO hoặc SSAO, đèn viền (rim) cho vật thể chính; thêm culling cho nhóm mesh Hub City.
- **Địa hình chân trời xa ngoài tầm nhìn chunk `2.7 km` (Backlog mới cho thế giới `46 km`):** dựng lớp lưới địa hình xa nhẹ đọc từ `macro 32 m` phủ ngoài `VISIBLE = 2,700 m` (kèm khớp mép và mở rộng `camera.far`) để người chơi thấy dãy núi và các lục địa/đảo bên kia eo biển, tránh cảnh khoảng không rỗng hoặc landmark xa treo lơ lửng.
- Sương theo độ cao có màu in-scatter lấy từ bầu trời, thay `FogExp2` và tint theo vùng. Tạo **perspective khí quyển** cho núi nhiều lớp.
- Tone mapping AgX hoặc Neutral, SMAA/TAA, bloom phát sáng theo vật lý (ngưỡng theo emissive), DOF nhẹ, hạt phim, vignette tinh tế.
- Ánh sáng đèn: điểm sáng (đuốc, tinh thể ma pháp, cửa sổ ấm, điểm mốc) cần ánh sáng tràn ra mặt đất bằng light thật gần hoặc decal/projected light giả.

**File liên quan:** `scene/SkyAndLighting.ts`, `scene/PostProcessing.ts`, `scene/AtmosphereEffects.ts`, `world/FarHorizonTerrain.ts`, `main.ts` (renderer).

**Nghiệm thu:** shot S1 đạt tiêu chí 1, 2, 3, 6, 7 ở mức ≥ 4, chân trời xa nối liền mượt ngoài `2.7 km`, các shot khác không tụt FPS quá ngân sách.

### Giai đoạn 3 — Mặt đất PBR (L) — ✅ Hoàn thành

**Việc cần làm**
- Thay vật liệu terrain bằng shader splat: vertex color hiện tại đổi thành trọng số vật liệu. Mỗi vùng 3–4 vật liệu (cỏ, đất, đá, cát, sỏi, tuyết, bùn...), pha theo độ dốc, độ cao, độ ẩm.
- Triplanar cho vách đá; chống lặp (xoay/sampling ngẫu nhiên); biến thiên màu quy mô lớn; chi tiết mờ dần theo khoảng cách.
- Dùng texture array (WebGL2) để không vượt giới hạn sampler; nén KTX2 (Basis).
- Normal map + roughness + AO cho từng vật liệu; vùng sa mạc có **sỏi lớn nhỏ** như ảnh tham chiếu.
- Tăng chi tiết gần: giảm bước lưới gần người chơi, hoặc thêm detail normal.

**File liên quan:** `world/TerrainBuilder.ts`, `textures/PainterlyTextures.ts` (đổi tên/thay thế).

**Nghiệm thu:** S1 đạt tiêu chí 4 ≥ 4; không thấy lặp texture ở góc nhìn bình thường; VRAM trong ngân sách.

### Giai đoạn 4 — Thực vật, đá, clutter (L) — ✅ Hoàn thành

**Việc cần làm**
- Thay 16 kiểu low-poly trong `WorldScatter.ts` bằng glTF có LOD: 3D gần, đơn giản ở tầm trung, impostor/billboard ở xa. Nén meshopt/Draco.
- Instancing; shader gió; cỏ instancing quanh người chơi; rác nền (sỏi, lá, cành).
- Bụi cây khô và cỏ khô cho sa mạc (khớp ảnh tham chiếu); bộ loài riêng cho từng vùng theo bảng quần xã.
- Giữ nguyên nguyên tắc: tránh nước, Hub, pad điểm mốc, đường.

**Nghiệm thu:** S1 đạt tiêu chí 5 ≥ 4; draw call mỗi chunk không tăng so với hiện tại quá 2×.

### Giai đoạn 5 — Nước mặt (M) — ✅ Hoàn thành (xem `PHASE5_WATER.md`)

**Việc cần làm**
- Nước PBR: Fresnel, hấp thụ theo độ sâu (đọc depth texture), khúc xạ, phản chiếu (planar hoặc SSR đơn giản), bọt bờ, hướng chảy cho sông.
- Mở rộng `WaterSystem` (đang theo chunk) để hỗ trợ độ sâu và vùng nước sâu của Giai đoạn 8.

**Nghiệm thu:** nhìn từ bờ thấy đáy nông và màu chuyển theo độ sâu; không lộ đường ghép giữa các chunk.

### Giai đoạn 6 — Hạ tầng "địa điểm mesh" (L, bắt buộc trước 7 và 8) — ✅ Hoàn thành (xem `PHASE6_MESH_LANDMARKS.md`)

Heightfield chỉ cho mặt đất 2.5D, nên hai địa điểm mới cần hệ riêng.

**Việc cần làm**
- Định nghĩa `MeshLandmark`: mesh glTF + LOD + bounding volume + vùng streaming (tải khi camera lại gần, giống cách thị trấn dựng ở ~1.1 km).
- **Va chạm đa tầng (multi-layer):** theo code, mặt đất được lấy từ hàm độ cao 2.5D. Một người chơi đứng trên đảo bay (ở độ cao 900–1500 m) và một người ở mặt đất bên dưới cần hai mặt đi bộ khác nhau. Cần: patch heightfield cục bộ cho từng địa điểm hoặc mesh collider, mở rộng `ColliderGrid`/`collision.ts` với khóa theo tầng Y. Giữ trong `packages/shared/src` không phụ thuộc Three.js để server dùng chung.
- Hệ **impostor xa** cho công trình lớn nhìn từ hàng km.
- Kiểm tra độ chính xác số thực ở độ cao lớn và `camera.far = 6500` (có thể cần logarithmic depth hoặc đổi near/far theo vùng).
- Quy trình asset: Blender → glTF → nén → danh mục `assets/` kèm file giấy phép (cập nhật `CREDITS.md`).

**Nghiệm thu:** đặt một mesh thử trôi lơ lửng; đi lên được và đứng yên trên nó; server (headless) tính đúng chiều cao theo tầng; `qa:world` có thêm ca kiểm thử đa tầng.

### Giai đoạn 7 — Nghịch Thiên thành (XL) — 🚧 Đang làm (7C rev3 chờ duyệt)

**Quyết định đã chốt (chủ dự án chốt lại ở 7C rev2):**
- **Vỏ mây ma lực che kín hoàn toàn từ bên ngoài:** Người chơi ở ngoài **KHÔNG được thấy thành**. Một trường ma lực bảo vệ khiến cả hòn đảo trông như một đám mây tích khổng lồ (`~1–1,2 km` rộng, `~700–900 m` cao), di chuyển theo đảo (không trôi theo gió trời; ban đêm chỉ lóe ánh rune rất mờ bên trong lõi, tắt được). Thành chỉ lộ ra kiểu **"mắt bão"** (tường mây bao quanh và bên dưới, bầu trời mở phía trên) khi camera đi vào bên trong lớp vỏ mây dày nhất.
- **Đảo bay di động:** Quỹ đạo giả ngẫu nhiên có hạt giống, độ cao `900–1500 m` so với mặt đất bên dưới (không bao giờ `< 900 m`), chưa có cơ chế gameplay lên đảo (chỉ có công cụ debug kiểm thử).
- **Ảnh hưởng tới 7D (bản đồ):** Bỏ kế hoạch hiện biểu tượng đảo theo thời gian thực trên mini-map và bản đồ `M` (nếu cần chỉ hiện như một đám mây bình thường hoặc không hiện).

**Khái niệm (đề xuất, cần xác nhận với lore)**
- Hòn đảo lơ lửng với tòa thành đồ sộ, bề rộng khoảng 300–500 m, treo ở độ cao 900–1500 m so với mặt đất. Gợi ý đặt phía trên vùng núi [5]/[4] hoặc giữa lục địa để nhìn thấy từ xa.
- Chủ đề "Nghịch Thiên" (đi ngược trời): thác nước chảy **lên**, đá nhỏ quay quanh đảo, vòng rune phát sáng, xích đá nối các mảnh trôi. Chỉ là gợi ý thẩm mỹ.
- Cách lên đảo (thang mây, thuyền bay, cổng dịch chuyển, bậc đá trôi...) là quyết định gameplay, chưa có trong GDD hiện tại.

**Việc cần làm**
1. **Thiết kế & block-out:** silhouette từ xa (đáy đảo hình nón ngược, nhũ đá), bố cục tường thành, tháp, cầu, cổng chính. Block-out bằng mesh đơn giản để duyệt tỷ lệ trước khi làm chi tiết.
2. **Mô hình hóa:** địa hình đỉnh đảo (patch heightfield riêng), vách đá đáy đảo, kit module (tháp, tường, mái, cầu, cổng), trim sheet PBR (đá, vàng, kim loại cũ, rune emissive). Dựng bằng Blender hoặc kit ngoài; mã lo phần tích hợp và LOD.
3. **Vật liệu & ánh sáng:** emissive cho rune/pha lê, bounce sáng từ trời lên đáy đảo, AO baked cho các khe.
4. **Hiệu ứng khí quyển:** lớp mây dưới đảo, sương mù ở rìa, thác nước hóa mù (particles), cờ/dây dải có gió.
5. **Thảm thực vật & chi tiết:** cây, cỏ trên đảo bằng cùng hệ Giai đoạn 4.
6. **LOD & streaming:** LOD0–3 + impostor xa; chỉ tải khi gần.
7. **Tích hợp:** va chạm (Giai đoạn 6), điểm dịch chuyển, mini-map/bản đồ (M) hiển thị đảo, tên vùng, NPC/quái nếu có.
8. **Nội thất (tùy chọn, làm sau):** chỉ làm cổng, sảnh chính, điện ngai trước; phần còn lại là bên ngoài.

**Ngân sách đề xuất:** tối đa khoảng 300–500k tam giác ở LOD0 cho cả thành, mỗi module chia sẻ vật liệu để giữ draw call thấp.

**Nghiệm thu:** S2 đạt ≥ 4/5 ở các tiêu chí 2, 3, 8; đi bộ được trên đảo; FPS trong ngân sách ở tier High và Medium.

### Giai đoạn 8 — Cung điện đáy biển (XL)

**Khái niệm (đề xuất, cần xác nhận với lore)**
- Đặt trong vùng [6] Biển Lam Ngọc, nơi GDD ghi là chỗ ở của tộc Người cá ("thành phố san hô dưới đáy biển"). Cung điện nằm trong một rãnh biển sâu khoảng 60–120 m dưới mặt nước.
- Hiện thềm [6] chỉ sâu ~3 m (`shelf ≈ -3.2`), nên cần khoét một rãnh sâu trong heightmap (có thể bằng heightfield vì đáy biển vẫn là mặt 2.5D) rồi đặt cung điện làm mesh landmark.
- Cách vào cho người không phải Người cá (bong bóng khí, cổng ma pháp, thuật thở nước) là quyết định gameplay cần chốt.

**Việc cần làm**
1. **Địa hình đáy biển:** rãnh sâu, vách đá, rạn san hô quanh cung điện, cát đáy. Tránh tạo chỗ lộ khe giữa chunk ở độ sâu lớn (kiểm tra skirt ở `TerrainBuilder`).
2. **Trạng thái dưới nước:** khi camera nằm dưới mặt nước đổi sang pipeline dưới nước:
   - hấp thụ theo kênh màu (đỏ biến mất trước, xanh lam còn lại) và sương nước;
   - caustics chiếu lên đáy biển và vật thể;
   - tia sáng (god rays) xuyên mặt nước;
   - cửa sổ Snell khi nhìn lên mặt nước;
   - bụi biển (marine snow), bong bóng;
   - méo nhẹ do dòng chảy.
3. **Cơ chế bơi:** `PlayerController` hiện không có bơi (README: không lội nước sâu, rơi xuống nước sâu thì hồi sinh ở bờ). Cần trạng thái bơi 3D, khí thở, nổi/chìm, va chạm camera dưới nước, điều khiển lên/xuống. Đây là phần gameplay lớn, cần chốt luật trước khi code.
4. **Cung điện:** mô hình module (vòm san hô, cột ngọc trai, mái vỏ sò...), vật liệu PBR có độ ẩm, phát quang sinh học (bioluminescence) làm nguồn sáng chính; tối giản số light thật, ưu tiên emissive + bloom + ánh sáng baked.
5. **Sinh vật:** rong biển và san hô instancing, đàn cá (instanced, steering đơn giản), sứa phát sáng; hạt trôi.
6. **Nhìn từ mặt nước:** cung điện phải thấy lờ mờ qua mặt nước (độ trong, hấp thụ theo độ sâu của Giai đoạn 5).
7. **Âm thanh & chuyển cảnh:** tiếng đục khi vào nước, tiếng bong bóng, chuyển cảnh mềm khi qua mặt nước.
8. **Tích hợp:** va chạm, điểm dịch chuyển, bản đồ, quái/NPC dưới nước nếu có.

**Nghiệm thu:** S3 đạt ≥ 4/5 ở các tiêu chí 2, 3, 6, 8; chuyển qua mặt nước không nháy; bơi xuống cung điện và ra lại không rơi xuyên địa hình; FPS trong ngân sách.

### Giai đoạn 9 — Tối ưu, tier chất lượng, QA tổng (M)

- Ba tier Low/Medium/High (đã có chọn tier trong Debug Panel) với bảng bật/tắt: số cascade bóng, GTAO, độ phân giải texture, mật độ cỏ, tầm nhìn, caustics, DOF.
- Tối ưu: gộp draw call, occlusion theo chunk, nén texture, giảm VRAM, tải bất đồng bộ (worker) cho việc bake chunk.
- Chấm điểm lần cuối S1–S3 bằng thang mục 2.3, ghi lại ảnh so sánh cạnh ảnh tham chiếu.
- Kiểm thử trên ít nhất ba cấu hình: GPU rời tầm trung, laptop tích hợp, Apple M-series.
- Cập nhật README và `docs/WORLD_MAP.md`.

### Giai đoạn 10 — Xuất sang UE5/Unity (M)

Mã render không mang sang được. Dữ liệu và quyết định thẩm mỹ thì mang được:

- Heightmap 16-bit chia tile (UE5: Landscape + World Partition; Unity: Terrain hoặc raw 2ⁿ+1).
- Splat/region map, đường dẫn sông và đường (spline), vị trí site, spawn, điểm dịch chuyển, collider.
- Bảng vật liệu và thông số ánh sáng đã chốt ở web (hướng mặt trời, màu hoàng hôn, độ dày sương).
- Mô hình Nghịch Thiên thành và cung điện: xuất từ Blender dùng lại trực tiếp (nên làm sạch UV/LOD ngay từ Giai đoạn 7–8 để khỏi làm lại).
- Script `export:unreal` / `export:unity` đặt cạnh `export:data`.

**Nghiệm thu:** nhập thử heightmap + splat vào UE5 hoặc Unity, so với ảnh bản đồ `qa:worldmap`, thấy đúng hình dạng.

---

## 5. Cách giao việc cho Antigravity

- Mỗi giai đoạn (hoặc mỗi mục lớn của Giai đoạn 1, 7, 8) là **một task riêng**, kèm: file được phép sửa, lệnh QA phải đạt, bookmark camera cần chụp, tiêu chí nghiệm thu ở trên.
- Luôn yêu cầu agent chụp S1–S3 trước và sau mỗi thay đổi, đối chiếu với baseline và ảnh tham chiếu.
- Thay đổi địa hình ảnh hưởng đường đi, collider, spawn và server (`packages/shared/src`): không để agent sửa đồng thời Giai đoạn 1 và các giai đoạn render.
- Việc agent **không thay được:** tạo asset 3D hero, duyệt thẩm mỹ cuối cùng, chốt luật gameplay (cách lên đảo, cách xuống nước).

## 6. Rủi ro chính

| Rủi ro | Hướng giảm |
| --- | --- |
| Kỳ vọng "giống 100% ảnh" trên web | Thang chấm 8 tiêu chí, shot mẫu, nói rõ trần 70–85% |
| Hiệu năng sụp ở tier High | Ngân sách và đo từ Giai đoạn 0, tier hóa ở Giai đoạn 9 |
| Đổi địa hình làm hỏng đường/collider/spawn | Bake lại và chạy QA ngay trong Giai đoạn 1 |
| Va chạm đa tầng ảnh hưởng server | Thiết kế trong `packages/shared/src` ngay từ Giai đoạn 6 |
| Giấy phép asset (Megascans, mô hình AI) | Ưu tiên CC0; ghi nguồn vào `CREDITS.md`; kiểm tra điều khoản trước khi dùng |
| Cơ chế bơi và lên đảo chưa có trong GDD | Chốt luật trước khi bắt đầu Giai đoạn 7 và 8 |

## 7. Câu hỏi mở cần chốt trước khi bắt đầu

1. Vùng nào làm shot S1 (đề xuất [19] hoặc [11], tông cam-nâu giống ảnh)?
2. Nghịch Thiên thành đặt phía trên vùng nào, và người chơi lên bằng cách nào?
3. Cung điện đáy biển thuộc vùng [6] như đề xuất không, và người không phải Người cá vào bằng cách nào?
4. Bạn có họa sĩ 3D hoặc nguồn asset (Blender/kit) cho thành và cung điện không?
5. Tier tối thiểu cần chạy được: GPU tích hợp hay chỉ GPU rời?
