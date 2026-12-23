# Bản thiết kế xây dựng lại tầng Đồ họa & Địa hình (`REBUILD_BLUEPRINT`)

Tài liệu thiết kế kiến trúc cho quá trình xây dựng lại (ground-up rebuild) tầng render, vật liệu, địa hình và hai địa điểm lớn (**Nghịch Thiên thành**, **Cung điện đáy biển**) trên lục địa Aurelia — đồng thời giữ nguyên gameplay, logic thuần TypeScript trong `packages/shared/src` (sẵn sàng cho server tương lai), Hub City tại `(0, 0)` với `getHubMask`, pad điểm mốc (`applySites`) và hệ ID vùng `[1]`–`[21]` (kèm `[6b]`).

---

## 1. Phân loại toàn bộ module (`KEEP` / `REFACTOR` / `REWRITE`)

### 1.1 `packages/shared/src/` *(bắt buộc giữ thuần TypeScript — 0 import `three` hoặc DOM cho server tương lai)*

| Module | Phân loại | Lý do |
| --- | :---: | --- |
| `constants.ts` | **KEEP** | Chứa `DEFAULT_SEED`, `SCALE_RULES`, `LAYOUT_ANCHORS` của Hub City. Chỉ bỏ dần bảng màu `PALETTE` cũ sau Pha 3. |
| `types.ts` | **KEEP** | Kiểu dữ liệu lõi cho building, collider, zone, layout. Pha 6 mở rộng thêm interface `MeshLandmarkSpec` & `ColliderLayer`. |
| `rng.ts` | **KEEP** | Bộ sinh số giả ngẫu nhiên và `fbm2D`/`hash2D` xác định dùng chung toàn hệ thống. |
| `regions.ts` | **KEEP** | Định nghĩa 22 vùng (`1`–`21` + `6b`), chủng tộc, nguyên tố, mật độ ma lực, quốc gia. Trường `atmosphere` được map sang profile khí quyển mới ở Pha 2. |
| `zones.ts`, `combat.ts`, `spells.ts`, `gameData.ts` | **KEEP** | Toàn bộ luật gameplay, chiến đấu, kỹ năng, bảng quái/vật phẩm từ Excel. Không đụng chạm. |
| `cityGenerator.ts` | **KEEP** | Nguồn sinh Hub City cố định quanh `(0, 0)`. |
| `worldGrid.ts` | **REFACTOR** | Đã cập nhật ở Pha 1B lên **`WORLD_SCALE = 7.68`** (`HEIGHT_SCALE = 3.2`), **`TERRAIN_BOUNDS = 46.08 × 46.08 km`** (`x ∈ [-18432..27648], z ∈ [-23040..23040]`), `CHUNK_SIZE = 240`, và `REGION_CENTERS_V2` cho 7 khối đất liền. Không còn phụ thuộc lưới `4×5` khi chia vùng. |
| `worldTerrain.ts` | **REFACTOR** | Giữ nguyên API công khai (`SEA_LEVEL`, `getHubMask`, `getRegionalHeight`, `getRegionAt`, `getRegionBlend`, `getCoastDistance`, `getSeaRegionAt`) và `applySites`. Đã chuyển sang đọc dữ liệu baked **Option C** (`144` tile `8 m` + `macro` `32 m`) từ `worldTerrainData.ts`, cộng Hub & `applySites` analytic; Pha 1C bổ sung sông spline analytic + độ ẩm từ dòng chảy. |
| `terrainMath.ts` | **REFACTOR** | Giữ nguyên `getHubTerrainHeight`, `getRiverBankSignedDistance`, `getFountainLakeSignedDistance`, `isOnPeninsula`, `getSurfaceKind`. Ở Pha 6 mở rộng `getWalkableSurfaceHeight(x, z, seed, refY?)` để hỗ trợ bề mặt đi bộ đa tầng (đảo bay). |
| `collision.ts` | **REFACTOR** | Giữ `ColliderGrid` và `buildCollisionData`. Ở Pha 6 thêm hỗ trợ tầng Y (layer/band) và local heightfield patch / mesh collider thuần TS cho công trình đa tầng. |
| `worldSites.ts` | **REFACTOR** | Giữ toàn bộ site hiện có và `WORLD_BRIDGES`. Ở Pha 1 thêm khai báo tọa độ tạm/vùng trống cho Nghịch Thiên thành và Cung điện đáy biển; Pha 6 bổ sung metadata `MeshLandmark`. |
| `worldQueries.ts`, `worldRoads.ts`, `worldTowns.ts`, `worldTownLife.ts` | **KEEP** | Giữ nguyên logic sinh thị trấn, vương quốc, collider và đường đi. Chạy lại `npm run build:roads` và kiểm thử lại spawn/collider sau Pha 1. |

### 1.2 `apps/client/src/scene/` & `apps/client/src/textures/`

| Module | Phân loại | Lý do |
| --- | :---: | --- |
| `scene/SkyAndLighting.ts` | **REWRITE** | Hiện dùng shader bầu trời Shinkai, 4 đèn định hướng có `violetBounce` tím và `coarseSunLight` khóa cứng tại Hub, thiếu IBL/envMap, thiếu preset `dawn`, mây/god rays cố định ở Hub. Viết lại hoàn toàn ở Pha 2 (Rayleigh/Mie, mây nhiều lớp theo camera, PMREM IBL, CSM 3–4 tầng theo camera, aerial perspective theo độ cao). |
| `scene/PostProcessing.ts` | **REWRITE** | Hiện chứa viền anime, bóng tím, tăng bão hòa 1.16, không có AA sau `EffectComposer`, `medium` ≈ `high` ở `dpr=1`. Viết lại ở Pha 2 (AgX/Neutral, SMAA, GTAO/SSAO, bloom vật lý, DOF nhẹ, hạt phim, pipeline dưới nước ở Pha 8, phân tầng Low/Med/High rõ rệt). |
| `scene/AtmosphereEffects.ts` | **REWRITE** | Hiện khóa cứng bụi/cánh hoa/chim trong hộp nhỏ quanh Hub City. Viết lại thành hệ hạt khí quyển theo camera & biome (bụi cát sa mạc, mây mù núi cao, bụi biển & bong bóng dưới nước). |
| `textures/PainterlyTextures.ts` | **REWRITE** | Hiện sinh texture canvas 256 px phong cách hoạt hình. Thay ở Pha 3 bằng hệ nạp PBR KTX2/Basis (`TextureArray` cho địa hình + PBR material library cho kiến trúc/đá/cây). |

### 1.3 `apps/client/src/world/`

| Module | Phân loại | Lý do |
| --- | :---: | --- |
| `world/TerrainBuilder.ts` | **REWRITE** | Hiện dùng vertex color × texture `plaster` 256 px lặp, build đồng bộ trên main thread. Viết lại ở Pha 3 & 9: shader splat PBR `DataArrayTexture` (WebGL2), triplanar vách đá, chống lặp stochastic, detail normal gần, build chunk bất đồng bộ qua Web Worker. |
| `world/WorldScatter.ts` | **REWRITE** | Hiện gộp 16 kiểu hình học low-poly (nón/trụ/cầu) thành 1 mesh/chunk không có gió hay LOD thật. Viết lại ở Pha 4: glTF nén meshopt/Draco + `InstancedMesh` LOD0/LOD1 + impostor xa + shader gió + cỏ & sỏi tiền cảnh; Pha 8 bổ sung san hô/rong biển sâu. |
| `world/WaterSystem.ts` | **REWRITE** | Hiện chỉ là shader mặt nước 1 mặt (`FrontSide`), không đọc depth texture, không khúc xạ/phản chiếu thật, nhìn từ dưới lên bị tàng hình. Viết lại ở Pha 5 & 8 (depth absorption, refraction, Fresnel, planar/SSR, flow map, 2 mặt + cửa sổ Snell). |
| `world/RegionLandmarks.ts` | **REFACTOR → REWRITE** | Hiện dựng 20 landmark bằng hộp/trụ/nón phẳng và giữ tất cả luôn active trong scene. Pha 6 thay bằng hệ `MeshLandmarkStreamer` (glTF + LOD + impostor xa); giữ các blockout cũ làm fallback cho tới khi có asset 3D thay thế. |
| `world/BuildingKit.ts`, `Landmarks.ts`, `RoadAndBridgeBuilder.ts`, `TownsAndRoads.ts`, `TownProps.ts`, `VegetationAndProps.ts` | **REFACTOR** | Giữ nguyên bố cục và tọa độ gameplay của Hub & các thị trấn, nhưng cần: (1) thêm culling theo khoảng cách cho toàn bộ Hub City để ngừng lãng phí ~735 draw call shadow khi ở vùng xa; (2) nâng material lên PBR + ánh sáng tràn (emissive + light/decal); (3) chuyển vòng quay cối xay gió khỏi `performance.now()` sang đồng hồ mô phỏng chung. |

### 1.4 `apps/client/src/game/`, `ui/`, `qa/`, `main.ts` & `scripts/`

| Module | Phân loại | Lý do |
| --- | :---: | --- |
| `game/CombatWorld.ts`, `CombatFx.ts`, `SpellSystem.ts`, `Inventory.ts`, `NpcManager.ts`, `NpcLife.ts`, `MonsterManager.ts`, `TownPopulation.ts`, `Humanoid.ts`, `MonsterBody.ts` | **KEEP** | Gameplay hoàn chỉnh và ổn định; giữ nguyên hành vi (chỉ nâng cấp hình thức mesh/material nếu cần ở giai đoạn sau). |
| `game/PlayerController.ts` | **KEEP** *(mở rộng Pha 6 & 8)* | Giữ nguyên hành vi đi bộ/chiến đấu. Pha 6 truyền `this.position.y` vào truy vấn mặt đất đa tầng; Pha 8 thêm trạng thái bơi 3D sau khi bạn chốt luật gameplay. |
| `ui/WorldMapUI.ts`, `ui/MiniMap.ts` | **REFACTOR** | Hiện gọi `getTerrainHeight` trực tiếp theo từng pixel trên CPU. Sau Pha 1 đọc trực tiếp ảnh/lưới heightmap & region map baked nhanh hơn; Pha 7–8 thêm hiển thị tầng đảo bay và cung điện đáy biển. |
| `client/main.ts` | **REFACTOR** | Hiện dài >900 dòng, gom chung khởi tạo renderer, camera, HUD, gameplay và loop. Tách gọn phần render sang `RenderPipeline`, `WorldStreamer`, `QualityManager` nhưng **giữ nguyên** giao diện QA `window.__HUB_CITY__` và cơ chế URL param. |
| `client/qa/shotBookmarks.ts`, `client/qa/perfProbe.ts`, `apps/client/scripts/qaShots.ts` | **KEEP** | Thiết kế độc lập hoàn toàn với nội bộ renderer, dùng xuyên suốt Pha 0–10. |
| `packages/shared/scripts/qaWorldMap.ts` | **REFACTOR** | Đã sửa đường dẫn đa nền tảng ở Pha 0; Pha 1 bổ sung bộ đo tỷ lệ đoạn biên giới song song trục X/Z (`< 15%`) và diện tích từng vùng. |
| `packages/shared/scripts/qaWorldWalk.ts`, `qaWorldChunks.ts`, `qaWorldLandmarks.ts`, `qaSpellTest.ts`, `qaGameData.ts`, `buildRoads.ts`, `exportData.ts`, `importGameData.ts` | **KEEP** | Bộ QA nền tảng; Pha 1 thêm `packages/shared/scripts/buildTerrain.ts`, Pha 6 thêm ca kiểm thử đa tầng trong `qaWorldWalk.ts`, Pha 10 thêm `export:unreal` / `export:unity`. |

---

## 2. Các ràng buộc (coupling) ẩn giữa Đồ họa và Gameplay

Các vị trí mà việc sửa địa hình hoặc đồ họa có thể âm thầm làm hỏng gameplay / dữ liệu server tương lai:

1. **Hàm độ cao mặt đất (`getTerrainHeight` / `getWalkableSurfaceHeight`) là nguồn sự thật duy nhất cho cả render lẫn vật lý:**
   - Dùng trực tiếp bởi `TerrainBuilder`, `WaterSystem`, `WorldScatter`, `RegionLandmarks`, `TownsAndRoads` (render) **và** `PlayerController`, `NpcManager`, `MonsterManager`, `TownPopulation`, `DroppedBags`, `buildCollisionData`, `buildWorldColliders`, `findRegionSpawn`, `buildRoads` (gameplay/va chạm).
   - **Rủi ro:** Nếu client dùng heightmap GPU (texture displacement) lệch với `getTerrainHeight` CPU trong `packages/shared/src`, nhân vật sẽ lún xuống đất hoặc đi trên không. **Nguyên tắc bắt buộc:** CPU (`packages/shared/src`) và GPU phải đọc từ **cùng một mảng heightmap 16-bit lượng tử hóa** (cùng phép nội suy bilinear).
2. **Mặt nạ Hub City (`getHubMask`) và độ cao chính xác vùng lõi Hub:**
   - `qaWorldWalk.ts` kiểm tra sai lệch `|world - hub| === 0.0000 m` trên 11,132 mẫu trong vùng `x ∈ [-320, 320], z ∈ [-470, 370]`. Mọi công trình Hub trong `data/city_layout.json` và `data/collision.json` đều đã đóng cứng tọa độ `y` theo `getHubTerrainHeight`.
3. **Pad điểm mốc (`applySites`) và bán kính thị trấn (`flatRadius`):**
   - `TownsAndRoads.ts` và `worldTowns.ts` đặt nhà/tường thành/quảng trường xung quanh `WORLD_SITES` dựa vào giả định nền phẳng trong `flatRadius` (mét thế giới thật, không nhân `WORLD_SCALE`). Nếu Pha 1 đổi địa hình mà bỏ qua `applySites`, nhà thị trấn và tường thành sẽ treo lơ lửng hoặc bị chôn vùi, kéo theo OBB collider trong `townColliders()` lệch độ cao `y`.
4. **Đường đi (`data/world_roads.json`) và vùng cấm cây (`isNearRoad`, `isFarmland`, `isFarmyard`):**
   - `world_roads.json` được bake sẵn bằng A* (`npm run build:roads`) tránh dốc >40° và nước. Thay đổi địa hình Pha 1 **bắt buộc** phải chạy lại `npm run build:roads`, nếu không đường sẽ chạy xuyên vách núi hoặc xuống biển và `WorldScatter` sẽ cắt cây ở vị trí đường cũ.
5. **Điểm dịch chuyển & spawn (`findRegionSpawn`, `data/spawns.json`):**
   - `findRegionSpawn` dò xoắn ốc từ `regionCenter(id)` tìm điểm khô có độ dốc `< 0.35` và ngoài collider. Nếu Pha 1 dịch chuyển hình dạng vùng quá xa `regionCenter(id)` (ví dụ chuyển sang Voronoi), `regionCenter(id)` phải được cập nhật theo tâm thật của vùng mới, nếu không fast-travel có thể hạ cánh sai vùng.
6. **Collider 2.5D và độ cao đơn tầng (`ColliderGrid`):**
   - `ColliderGrid.resolveHorizontal` có kiểm tra khoảng Y (`pos.y + height < c.y - c.halfH || pos.y > c.y + c.halfH`), nhưng `PlayerController` chỉ hỏi 1 độ cao duy nhất `getWalkableSurfaceHeight(x, z, seed)`. Vì vậy hiện không thể có người đứng trên đảo bay ở `y = 1100 m` và người khác đứng dưới thung lũng ở `y = 390 m` cùng tọa độ `(x, z)` cho tới khi hoàn thành Pha 6.
7. **Không có server hiện tại, nhưng `packages/shared/src` là hợp đồng server tương lai:**
   - Tuyệt đối không import `three`, `HTMLCanvasElement`, `ImageBitmap`, hay `fetch` trình duyệt vào `packages/shared/src`. Ở Pha 1, dữ liệu heightmap/region map phải được nạp dưới dạng `Uint16Array` / `Uint8Array` thuần (trình duyệt tải bằng `fetch`, Node/server tải bằng `fs.readFileSync`) rồi truyền vào `packages/shared/src` qua hàm khởi tạo (`initWorldData(buffers)`).
8. **Chú thích phiên bản `@types/three`:**
   - Đã ghim thành công cả `three` và `@types/three` về **`0.172.0`** trong Pha 0 (`npm run build` đạt không lỗi mà không cần sửa mã nguồn cũ). Giữ hai bản này khớp nhau ở các pha sau để tránh sai lệch API giữa compile-time và runtime.

---

## 3. Kiểm toán `WORLD_SCALE = 7.68` (và `HEIGHT_SCALE = 3.2`): Không gian thiết kế vs Không gian thế giới

Từ **Pha 1B (Phương án B — đã chốt)**, quần đảo Aurelia được mở rộng lên **`WORLD_SCALE = 7.68`** (`2.4×` chiều ngang bản gốc `3.2`, diện tích đất liền khô đạt **`972.14 km²`** = `4.75×` bản cũ `204.7 km²`, chia thành **7 khối lục địa/đảo tách biệt bởi biển**), trong khi giữ `HEIGHT_SCALE = 3.2` cho thang độ cao/tuyết và giữ nguyên kích thước thật cho Hub City, `flatRadius` và nhà thị trấn:

| Thông số trong Kế hoạch / Code | Không gian thực tế | Giá trị Design Space | Giá trị World Space (`WORLD_SCALE = 7.68`) | Ghi chú khi triển khai |
| --- | :---: | ---: | ---: | --- |
| Tỷ lệ ô tham chiếu (`CELL`) | **Design → World** | `1,000 m` | **`7,680 m`** | Tọa độ các site cũ được ánh xạ bằng `fromDesign(dx, dz)` với `WORLD_SCALE = 7.68`. |
| Khung quần đảo + biển (`TERRAIN_BOUNDS`) | **World** | `6,000 × 6,000 m` | **`46,080 × 46,080 m`** (`192 × 192` chunk) | Chia tròn **12 × 12 = 144 tile** kích thước `3,840 × 3,840 m`/tile. |
| Tổng diện tích đất liền khô | **World** | — | **`972.14 km²`** (7 khối đất chính `≥ 5 km²`) | Đã tách rõ bằng eo biển/đại dương; xem bảng phân bố 7 khối ở `docs/WORLD_MAP.md`. |
| Dải trộn biên giới (`BORDER_BAND`) | **World** | — | **`500–800 m` mỗi bên** | Chốt trực tiếp theo world space (không nhân `WORLD_SCALE`). |
| Kích thước chunk (`CHUNK_SIZE`) | **World** | — | **`240 m`** | Không phụ thuộc `WORLD_SCALE`. |
| Bước lưới chunk (`step`) | **World** | — | **`2.5 / 5 / 15 / 30 m`** | Hub core = `2.5 m`, LOD0 = `5 m`, LOD1 = `15 m`, LOD2 = `30 m`. |
| Tầm nhìn chunk (`VISIBLE`) | **World** | — | **`2,700 m`** | **Backlog Pha 2:** với thế giới rộng `46 km`, cần thêm **địa hình chân trời xa (far-horizon terrain / distant macro mesh)** ngoài `2.7 km` để thấy dãy núi & quần đảo bên kia eo biển. |
| Camera `far` | **World** | — | **`6,500 m`** *(sẽ nâng ở Pha 2 khi có chân trời xa)* | Đủ chứa đảo bay ở cách 2–4 km; cần cân chỉnh `near`/precision khi mở rộng `far`. |
| Tầm dựng thị trấn (`VIEW_DISTANCE`) | **World** | — | **`1,100 m`** | Nhà thị trấn & `flatRadius` luôn giữ kích thước thật (world). |
| Độ sâu rãnh Cung điện đáy biển (Pha 8) | **World** | — | **`60–120 m`** (tâm tạm `(-16100, -180)` sâu **`~97 m`**) | Giữ nguyên `site_coral_towers` ở thềm `-10..-14 m`. |
| Chiều rộng & cao độ Nghịch Thiên thành (Pha 7) | **World** | — | Rộng **`400 m`**, cao độ cố định **`y = 1,100 m`** tại `(2040, -6000)` | Trời xung quanh thoáng sạch ở `S2`, không bị đỉnh núi cắt vào thể tích đảo. |
| Khoảng cách gần `sunLight` tắt bóng | **World** | — | **`300 m`** | Thay bằng CSM nhiều tầng trải dài `0–450 m` (High) bám theo camera ở Pha 2. |

---

## 4. Dữ liệu Heightmap Pha 1 đã chốt cho quần đảo `46.08 × 46.08 km` (**Option C: `8 m` tiles + `32 m` macro**)

Toàn khung `TERRAIN_BOUNDS` hiện tại là **`46,080 × 46,080 m`** với biên độ độ cao `-160 m .. +1,200 m` (16-bit unsigned integer đạt độ chính xác đứng **`0.021 m`** = `2.1 cm`, không bậc thang).

| Thành phần (Option C — đã chốt & vận hành từ Pha 1B) | Bước mẫu | Kích thước lưới | Chia tile | Dung lượng đĩa (nén `.gz`) | Mục đích sử dụng |
| --- | :---: | :---: | :---: | ---: | --- |
| **Near Tiles** (`tiles/t_<tx>_<tz>.bin.gz`) | **`8.0 m/px`** | `481 × 481` px/tile (`3.84 × 3.84 km`, overlap 1 px) | **12 × 12 = 144 tile** | **`~12.0 MB`** tổng (trung bình `~85 KB`/tile) | Mọi truy vấn gameplay (`PlayerController`, collider, NPC, spawn, đường, server) và chunk render gần; **tuyệt đối cấm fallback âm thầm sang macro**. |
| **Macro Map** (`macro.bin.gz`) | **`32.0 m/px`** | `1441 × 1441` px | 1 file toàn thế giới | **`~0.44 MB`** | `WorldMapUI`, `MiniMap`, chunk LOD xa & **địa hình chân trời xa ngoài `2.7 km` (Pha 2)**. |
| **Tổng cộng (`apps/client/public/data/terrain/`)** | `8 m` / `32 m` | `5761 × 5761` tổng hiệu dụng | `144` tile + `1` macro + `manifest.json` | **`12.44 MB`** (tải Node đủ 144 tile `< 1 s`; client chỉ stream 9–16 tile quanh camera ~`1.2 MB`) | Tương thích trực tiếp **Pha 10** (xuất tile 16-bit overlap 1 px sang UE5 World Partition / Unity Terrain). |

- **Lớp Analytic chồng trên lưới baked (giữ trong `packages/shared/src`):**
  1. `getHubMask` + `getHubTerrainHeight` → sai lệch vùng lõi Hub luôn chính xác **`0.0000 m`**.
  2. `applySitesAnalyticWorld` → giữ pad phẳng sắc nét dưới mọi thị trấn & landmark không bị nhòe bởi bước `8 m`.
  3. *(Pha 1C)* **Spline sông analytic** → khắc lòng sông và bờ sông sắc nét ngay cả với kênh hẹp (vốn bị vỡ nếu chỉ bake thuần trên lưới `8 m`) và đảm bảo sông không bao giờ chảy ngược dốc.

---

## 5. Phân tích `qa:worldmap` và tiêu chí `"< 15% đoạn biên giới song song trục X/Z"`

### Hiện trạng của [`packages/shared/scripts/qaWorldMap.ts`](../packages/shared/scripts/qaWorldMap.ts)
- Hiện tại `qaWorldMap.ts` **CHƯA ĐO ĐƯỢC** tiêu chí này. Script hiện chỉ làm 3 việc:
  1. Lấy mẫu `getTerrainHeight` toàn `TERRAIN_BOUNDS` (mặc định `mpp = 8 m` → `2400 × 2310`).
  2. Xuất ảnh PPM hill-shaded tô màu theo `REGIONS[id].accent`.
  3. Tính thống kê độ dốc (`p50°`, `p95°`, `max°`) theo từng vùng.

### Những gì còn thiếu để nghiệm thu Pha 1 (cần thêm vào `qaWorldMap.ts` ở Pha 1)
1. **Đo tỷ lệ đoạn biên giới song song trục X/Z (`axisAlignedBorderPct < 15%`, ngưỡng `±5°`):**
   - Duyệt lưới `regionGrid[W × H]` trên đất liền (`h >= SEA_LEVEL`): tìm mọi cạnh biên có lân cận khác `regionId` (loại trừ ranh giới biển).
   - Trích xuất các chuỗi biên liên thông giữa từng cặp vùng `(regionA, regionB)` trên lưới đỉnh đối ngẫu (dual vertices), giản lược polyline bằng **Douglas-Peucker** (ngưỡng `ε = 2.0 × mpp`) để loại bỏ răng cưa pixel lưới raster.
   - Tính góc hướng `θ` của từng đoạn thẳng trong polyline giản lược (có trọng số theo độ dài đoạn `L`): một đoạn được coi là song song trục X/Z nếu **`|θ mod 90°| ≤ 5°`** (hoặc `≥ 85°`).
   - *Lý do bắt buộc dùng `±5°` thay vì `±10°`:* với biên giới phân bố góc ngẫu nhiên đều (ví dụ hình tròn), cửa sổ `±10°` quanh 4 hướng trục chiếm `4 × 20° / 360° = 22.2%` → ngưỡng `< 15%` sẽ bất khả thi; với `±5°`, hình tròn lý thuyết đạt **`4 × 10° / 360° = 11.1%`** nên `< 15%` hoàn toàn có ý nghĩa và khả thi.
   - Đã cài đặt và kiểm chứng trên hình tổng hợp (lưới ô vuông ~100%, hình tròn ~11%) ngay trong `packages/shared/scripts/qaWorldMap.ts`.
2. **Đo tỷ lệ diện tích bảo toàn theo từng vùng (`areaConservation`):**
   - Lưu bảng diện tích baseline (số mẫu đất liền từng vùng hiện tại đã in ra từ `qaWorldMap.ts`, ví dụ vùng `[1]` = 166,502 mẫu, `[19]` = 154,732 mẫu...) vào file chuẩn; ở Pha 1 báo cáo `% thay đổi diện tích` của từng vùng và cảnh báo/fail nếu bất kỳ vùng nào mất hoàn toàn hoặc co quá ngưỡng (ví dụ `< 50%` hoặc `> 200%` diện tích gốc).
3. **Đánh dấu trực quan trên ảnh xuất:**
   - Vẽ đường biên vùng, dòng sông (flow accumulation), và đánh dấu vị trí Hub, thị trấn, Nghịch Thiên thành, Cung điện đáy biển lên ảnh bản đồ (và hỗ trợ xuất PNG bên cạnh PPM nếu thuận tiện).

---

## 6. Danh mục đầy đủ các Hiệu ứng và Bóng đổ hiện đang bị khóa cứng vào Hub City

Đây là nguyên nhân chính gây ra cả **lỗi thị giác** (S1/S2 không có bóng gần, không có mây) lẫn **lãng phí hiệu năng nghiêm trọng** (+735 draw call trên S3):

| Thành phần | File nguồn | Vị trí khóa cứng hiện tại | Hậu quả thực tế (đã xác nhận ở Pha 0) | Hướng sửa ở Pha 2 / 4 / 9 |
| --- | --- | --- | --- | --- |
| **`coarseSunLight`** (shadow 1024×1024) | [`SkyAndLighting.ts`](../apps/client/src/scene/SkyAndLighting.ts#L527-L528) | Target cố định `(0, 0, -90)` quanh Hub City. | Ở `S1`, `S2`, `S3` (cách Hub 3–7 km), shadow map vẫn render toàn bộ Hub City mỗi frame → lãng phí **~650–735 draw calls & ~470k–481k tris**, trong khi vùng camera đứng không có bóng xa! | Gỡ bỏ `coarseSunLight`; thay bằng **CSM 3–4 cascade luôn bám `camera`**. |
| **`sunLight` tắt bóng khi `distToFocus ≥ 300 m`** | [`SkyAndLighting.ts`](../apps/client/src/scene/SkyAndLighting.ts#L521-L523) | `useNearShadow = focusTarget.distanceTo(cameraPos) < 300` | Trên `S1_19`, `S1_11`, `S2`, camera nhìn xa nên **bóng gần tắt hoàn toàn** → xương rồng, đá, cây khô không có bóng đổ mặt đất. | CSM bám theo frustum của `camera` (không phụ thuộc khoảng cách `focusTarget`). |
| **`violetBounce`** (đèn tím cố định) | [`SkyAndLighting.ts`](../apps/client/src/scene/SkyAndLighting.ts#L270-L272) | Hướng cố định `(-140, 50, 160)`, màu `0x8878d4`. | Ám tím toàn bộ mặt tối của mọi biome kể cả sa mạc `[19]` và đáy biển `[6]`. | Thay bằng **IBL `PMREMGenerator` lấy từ bầu trời vật lý** + ambient/bounce thực. |
| **3 tầng mây cumulus (`cloudLayers`)** | [`SkyAndLighting.ts`](../apps/client/src/scene/SkyAndLighting.ts#L281-L351) | Đặt vòng tròn bán kính `520–790 m` quanh `(0, 0, -70)` (không cập nhật theo `cameraPos`). | Ra ngoài Hub (`S1`, `S2`) **hoàn toàn mất mây 3D**, chỉ còn vệt cirrus nhòe trên sky dome. | Thay bằng tầng mây bầu trời (sky shader volumetric/billboard layer) bám theo `cameraPos.xz`. |
| **God Rays (`godRayGroup`) & Dải sương (`mistGroup`)** | [`SkyAndLighting.ts`](../apps/client/src/scene/SkyAndLighting.ts#L353-L448) | 6 hình trụ tại `z = -125..-265` và 3 mặt phẳng tại `z = -455..-555`. | Chỉ tồn tại phía Bắc lâu đài Hub City. | Thay bằng sương chiều cao vật lý toàn cầu + screen-space/volumetric sun shafts & underwater god rays theo camera. |
| **Hạt bụi, cánh hoa & đàn chim (`AtmosphereEffects`)** | [`AtmosphereEffects.ts`](../apps/client/src/scene/AtmosphereEffects.ts#L39-L125) | Hộp cố định `x ∈ [-140, 140], z ∈ [-250, 210]`. | Hoàn toàn vô hình ở mọi vùng khác trên lục địa. | Hệ hạt tuần hoàn theo thể tích bám quanh `cameraPos` và thay đổi theo biome/trạng thái dưới nước. |
| **Bán kính `skyMesh`** | [`SkyAndLighting.ts`](../apps/client/src/scene/SkyAndLighting.ts#L225) | Quả cầu bán kính `950 m` (có bám `cameraPos.xz`, nhưng `y = 0`). | Nhỏ hơn `VISIBLE = 2700 m` và khi camera ở `y = 1100 m` (trên Nghịch Thiên thành) có thể vượt ra ngoài quả cầu `y = 0, r = 950`! | Gắn `skyMesh.position.copy(cameraPos)` và dùng bán kính đủ lớn (hoặc vẽ ở `z = 1.0` trong vertex shader). |
| **Toàn bộ mesh Hub City luôn active** | `main.ts` (`BuildingKit`, `Landmarks`, `VegetationAndProps`, `RoadAndBridgeBuilder`) | Luôn nằm trong `scene` với `visible = true` bất kể khoảng cách camera. | Dù ở cách 7 km, frustum culling không loại được shadow pass của `coarseSunLight` và vẫn chiếm bộ nhớ geometry `~60+ MB`. | Bọc nhóm Hub trong `hubGroup` và bật/tắt theo khoảng cách (`VIEW_DISTANCE` + impostor xa), giống `TownsAndRoads`. |

---

## 7. Kiến trúc đề xuất cho hệ thống mới & Ranh giới module

```mermaid
flowchart TD
    subgraph Shared["packages/shared/src (Pure TS — Zero Three.js / DOM — Server-ready)"]
        S_TD["WorldTerrainData\n(Heightmap 16-bit + Region + Moisture)"]
        S_TM["terrainMath.ts\n(HubMask + Multi-layer Walkable Surface)"]
        S_COL["collision.ts\n(Layer-aware ColliderGrid + Landmark Patches)"]
        S_GAME["combat / spells / zones / gameData / worldSites / worldTowns / worldRoads"]
    end

    subgraph Core["apps/client/src/core (App Shell & Quality)"]
        Q_MGR["QualityManager\n(Low / Medium / High Profiles)"]
        A_MGR["AssetManager\n(glTF + Meshopt/Draco + KTX2/Basis + Cache + Disposal)"]
        QA_MOD["qa/ (shotBookmarks + perfProbe — Renderer-agnostic)"]
    end

    subgraph Render["apps/client/src/render (Rebuilt Photorealistic Pipeline)"]
        R_PIPE["RenderPipeline\n(WebGL2 + AgX + DepthTex + Post Stack)"]
        R_SKY["SkyAtmosphere\n(Rayleigh/Mie + Clouds + PMREM IBL + Height Fog)"]
        R_CSM["SunCascadeLight\n(Camera-relative 1-4 CSM Cascades)"]
        R_UW["UnderwaterPass\n(Absorption + Caustics + GodRays + Snell)"]
    end

    subgraph World["apps/client/src/world (Streaming World Visuals)"]
        W_TER["TerrainStreamer\n(Web Worker Chunks + PBR Splat TextureArray + Triplanar)"]
        W_SCAT["FoliageScatter\n(Instanced glTF LOD + Impostors + Grass + Wind)"]
        W_WAT["WaterRenderer\n(Depth Refraction + Reflection + Foam + Flow)"]
        W_LM["MeshLandmarkStreamer\n(Nghich Thien + Sea Palace + LOD + Impostors)"]
        W_HUB["Hub & Towns Adapter\n(Distance-culled Hub + PBR Materials)"]
    end

    S_TD --> S_TM --> S_COL
    S_TM --> W_TER
    S_TD --> W_TER
    S_GAME --> W_LM
    S_GAME --> W_HUB
    Q_MGR --> R_PIPE
    Q_MGR --> R_CSM
    Q_MGR --> W_TER
    Q_MGR --> W_SCAT
    A_MGR --> W_TER
    A_MGR --> W_SCAT
    A_MGR --> W_LM
    R_SKY --> R_PIPE
    R_CSM --> R_PIPE
    R_UW --> R_PIPE
    R_PIPE --> QA_MOD
```

### Ranh giới module cốt lõi
1. **`packages/shared/src/worldTerrainData.ts` (Terrain Data Layer):**
   - Chứa cấu trúc dữ liệu thuần JS (`Uint16Array` height, `Uint8Array` region/moisture) + hàm nội suy bilinear và bộ đọc tile trừu tượng (`TerrainTileStore`). Không chứa logic tải mạng hay file I/O (client truyền loader `fetch`, Node/QA/server truyền loader `fs`).
2. **`apps/client/src/core/QualityManager.ts` (Quality Tiers):**
   - Một bảng cấu hình duy nhất cho `low` / `medium` / `high` điều khiển mọi hệ thống qua sự kiện `onChange(profile)`: `dprCap`, `csmCascades`, `shadowMapSize`, `gtaoMode`, `aaMode`, `bloomEnabled`, `dofEnabled`, `visibleRadius`, `textureMaxSize`, `grassDensity`, `causticsEnabled`.
3. **`apps/client/src/core/AssetManager.ts` (Asset Loading):**
   - Quản lý thống nhất `GLTFLoader` + `MeshoptDecoder` / `DRACOLoader` + `KTX2Loader` (Basis Universal), cache theo URI, reference counting để `dispose()` sạch GPU khi chunk/landmark ra khỏi tầm nhìn, và kiểm soát định dạng theo `QualityProfile` (ví dụ tier Low chỉ tải mip 512 px / LOD1).
   - Mọi asset đặt trong `apps/client/public/assets/` có kèm bản ghi nguồn & giấy phép trong `CREDITS.md` (ưu tiên CC0: Poly Haven, ambientCG).
4. **`apps/client/src/render/RenderPipeline.ts` (Render Pipeline):**
   - Sở hữu `WebGLRenderer`, depth texture pass, `SkyAtmosphere`, `SunCascadeLight`, và stack hậu kỳ có thể bật/tắt từng hiệu ứng theo tier (GTAO/SSAO → Water/Transparents → UnderwaterPass nếu `camera.y < SEA_LEVEL` → Physically-thresholded Bloom → Optional DOF → AgX ToneMap + Film Grain/Vignette → SMAA).
   - Expose 1 hàm duy nhất `renderFrame(dt, elapsed, camera)` để `main.ts` và `perfProbe.ts` gọi mà không phụ thuộc cấu trúc bên trong.
5. **`apps/client/src/world/MeshLandmarkStreamer.ts` (Hạ tầng địa điểm 3D — Pha 6):**
   - Quản lý các công trình lớn không thể biểu diễn bằng heightfield 2.5D (Nghịch Thiên thành, Cung điện đáy biển, và sau này là các đại kỳ quan từng vùng): stream theo bán kính, chuyển đổi LOD0 → LOD1 → LOD2 → Impostor xa (tầm nhìn 5–8 km), đồng bộ đăng ký patch va chạm đa tầng với `ColliderGrid` ở `packages/shared/src`.
   - **Lỗi đã phát hiện ở baseline `S1.png` cần xử lý triệt để tại Pha 6:** Trong `docs/baseline/S1.png` (1920×1080, vùng `x ≈ 335–430, y ≈ 430–465`), các cột thẳng đứng mảnh lơ lửng phía trên đỉnh núi bên trái chính là **`site_thunder_pillars` (`Trụ Sấm Thiên Trụ`, vùng `[5]`, tọa độ `(0, -3255)`, mặt đất `y = 688.1 m`)** cách camera S1 đúng **`4,000 m`**. Nguyên nhân không phải do sai lệch dữ liệu 4 m / 16 m hay LOD chiều cao, mà do **`TerrainBuilder` cắt bỏ toàn bộ chunk địa hình ngoài `VISIBLE = 2,700 m`**, trong khi **`RegionLandmarks` hoàn toàn không có distance culling** nên vẫn dựng các trụ cao `70 m` ra tận `camera.far = 6,500 m` trên nền núi đã bị cull. Cách sửa ở Pha 6: đồng bộ bán kính hiển thị/culling của landmark với tầm nhìn địa hình (hoặc thay bằng hệ thống chân trời xa + impostor đồng bộ giữa địa hình xa và công trình xa).

---

## 8. Lộ trình di trú ánh xạ Pha 1–10 (đảm bảo Build & Chạy được sau mọi pha)

Nguyên tắc xuyên suốt: **sau mỗi pha đều chạy `npm run build`, `npm run qa:world`, `npm run qa:spells`, `npm run qa:data`, `npm run qa:worldmap` và `npm run qa:shots`**, đối chiếu ảnh S1–S3 và `PERF_BASELINE.md`.

| Pha | Mục tiêu chính | Module thay đổi chính | Trạng thái game cuối pha (build & chạy được) | Nghiệm thu cổng (Gate) |
| :---: | --- | --- | --- | --- |
| **Pha 1A** *(xong)* | **Pipeline dữ liệu địa hình (Option C, giữ nguyên hình dạng cũ)** | `packages/shared/scripts/buildTerrain.ts`, `packages/shared/src/worldTerrainData.ts`, `worldTerrain.ts`, `terrainMath.ts`, `TerrainTileLoader.ts`, `qaWorldMap.ts` | Đọc qua buffer tile baked bơm vào `packages/shared/src`; Hub `(0,0)` và `applySites` giữ analytic; truy vấn gameplay cấm fallback sang macro. | Sai lệch Hub `0.0000 m`; `qa:worldmap` đo diện tích & biên `±5°`; S1–S3 không đổi. |
| **Pha 1B** *(xong)* | **Hình dạng thế giới mới (`WORLD_SCALE = 7.68`, 7 khối đất liền, `8 m` tiles / `32 m` macro)** | `worldGrid.ts`, `worldShapeV2.ts`, `packages/shared/scripts/buildTerrain.ts`, `qaWorldWalk.ts`, chạy lại `build:roads` | Quần đảo `46.08 × 46.08 km` (`972.14 km²` đất liền, 7 khối đất chính); dải trộn biên `500–800 m`; S1 giữ 2 lớp núi tách biệt trong `2.7 km`; S2 trời trống ở `y = 1100 m`; S3 giữ rãnh `~97 m`. | `qa:world` mọi vùng đi bộ được (`≤ 46°`) trong chính khối đất liền của nó và mọi khối đất đều có teleport; `qa:worldmap` biên `±5°` = `11.7% < 15%`; Hub `0.0000 m`. |
| **Pha 1C** *(xong)* | **Xói mòn thủy lực & nhiệt, sông/hồ theo dòng chảy, địa hình đặc trưng từng vùng & bản đồ độ ẩm** | `worldLandformsV2.ts`, `worldRivers.ts`, `packages/shared/scripts/worldErosion.ts`, `packages/shared/scripts/buildTerrain.ts`, `build:roads` | Địa hình có rãnh xói mòn tự nhiên không đường ghép giữa tile, sông spline analytic không chảy ngược, địa hình đặc trưng `[10]/[19]/[9]/[12]/[18]/[8]/[14]`..., độ ẩm sinh từ dòng chảy, cầu/ngầm tại giao điểm đường–sông. | Đã chốt & tag `phase1c-complete`. |
| **Pha 2** *(xong — `phase2b-complete`)* | **Bầu trời vật lý, IBL, CSM, Khí quyển, Quang học & Hậu kỳ photoreal + Gỡ khóa Hub + Địa hình chân trời xa ngoài `2.7 km`** | `RenderPipeline.ts`, `SkyAtmosphere.ts`, `SunCascadeLight.ts`, `TerrainShadowMap.ts`, `AerialPerspective.ts`, `GtaoContactPass.ts`, `CameraOpticsPass.ts`, `QualityManager.ts`, `FarHorizonTerrain.ts`, gỡ `SkyAndLighting`/`PostProcessing` cũ | Hoàn tất 2A + 2B: bầu trời Rayleigh/Mie (kèm `twilight` mây đứt đoạn & `dawn` S2), CSM + bóng núi toàn lục địa, `FarHorizonTerrain`, GTAO đọc chung `depthTexture`, Sky Rim, bloom + đèn đường & `PointLight` tràn cho mọi thị trấn/Hub, Light DOF (tự tắt khi `play`), film grain & vignette, sửa sông xa sau Hub. | Đã duyệt & tag `phase2b-complete` (`S1` đạt tiêu chí 1 = 4.0, 7 = 4.0; Medium > 120 FPS, High > 78 FPS trên T500). |
| **Pha 3** | **Mặt đất PBR (TextureArray KTX2 + Splat + Triplanar + Chống lặp)** | `AssetManager.ts`, `TerrainBuilder.ts` (viết lại), thay `PainterlyTextures.ts`, bộ texture PBR CC0 | Địa hình có sỏi/cát/đá/cỏ PBR, vách đá triplanar không kéo giãn, Hub vẫn giữ bề mặt lát đá/cỏ riêng. | S1 đạt tiêu chí 4 ≥ 4; không lộ lặp; VRAM trong ngân sách. |
| **Pha 4** | **Thực vật, đá, cỏ & clutter tiền cảnh (glTF + Instancing + LOD + Gió)** | `WorldScatter.ts` (viết lại), asset glTF cây/bụi khô/đá/sỏi nén meshopt | Rừng, bụi khô sa mạc, cỏ gần và rác nền có gió, LOD mượt, vẫn tránh đường/Hub/pad/nước. | S1 đạt tiêu chí 5 ≥ 4; draw call/chunk không vượt 2× baseline. |
| **Pha 5** | **Nước mặt PBR (Depth absorption, Refraction, Fresnel, Foam, Flow)** | `WaterSystem.ts` (viết lại), tích hợp depth texture từ `RenderPipeline` | Sông, hồ, vịnh và biển Lam Ngọc trong suốt theo độ sâu, có khúc xạ/phản chiếu/bọt bờ, không lộ viền chunk. | Nhìn từ bờ thấy đáy nông chuyển màu; FPS trong ngân sách. |
| **Pha 6** *(xong)* | **Hạ tầng `MeshLandmark` & Va chạm đa tầng (bắt buộc trước 7 & 8)** | `packages/shared/src/collision.ts`, `terrainMath.ts`, `worldSites.ts`, `MeshLandmarkStreamer.ts`, mở rộng `PlayerController.ts` & `qaWorldWalk.ts` | Có khối thử lơ lửng đi bộ được trên không lẫn dưới đất; server-ready height query đa tầng chạy đúng; hệ impostor xa hoạt động. | `qa:world` pass ca kiểm thử đa tầng; không lỗi Z-fighting ở tầm xa 6.5 km. |
| **Pha 7** | **Nghịch Thiên thành (Đảo bay)** | Asset Blender/glTF (họa sĩ/kit) + tích hợp `MeshLandmarkStreamer`, mây dưới đảo, thác nước ngược, rune emissive, bản đồ/teleport | Đảo bay rộng ~400 m hiện rõ trên bầu trời bình minh ở S2, lên đảo đi bộ được. | S2 đạt tiêu chí 2, 3, 6, 8 ≥ 4; FPS đạt ngân sách High/Med. |
| **Pha 8** | **Cung điện đáy biển & Trạng thái dưới nước + Cơ chế bơi** | `UnderwaterPass.ts`, asset cung điện phát quang + san hô/cá instanced, mở rộng bơi 3D trong `PlayerController.ts`, âm thanh chuyển mặt nước | Camera & người chơi lặn xuống rãnh sâu ~95 m vùng `[6]`, thấy hấp thụ màu, caustics, god rays, cửa sổ Snell và Cung điện phát sáng. | S3 đạt tiêu chí 2, 3, 6, 8 ≥ 4; chuyển qua mặt nước mượt; bơi không xuyên đáy. |
| **Pha 9** | **Tối ưu, Worker chunking, Tier chất lượng & QA tổng** | Web Worker terrain bake, hoàn thiện `QualityManager` 3 tier, kiểm thử 3 phần cứng, cập nhật `README.md` & `WORLD_MAP.md` | Ổn định trên GPU rời tầm trung (High 60 fps), phổ thông (Med) và iGPU (Low). | Chấm lại `SCORECARD.md`: trung bình ≥ 4/5 ở cả 3 shot High, không tiêu chí nào < 3. |
| **Pha 10** | **Xuất dữ liệu sang UE5 / Unity** | `scripts/exportUnreal.ts`, `scripts/exportUnity.ts` | Xuất tile heightmap 16-bit, splat/region, spline sông/đường, sites/spawns/colliders, bảng ánh sáng và glTF hero. | Nhập thử vào UE5/Unity khớp bản đồ `qa:worldmap`. |

---

## 9. Rủi ro chính & Các quyết định cần bạn chốt trước khi sang Pha 1

### Rủi ro kỹ thuật nổi bật
1. **Lệch địa hình CPU vs GPU (Pha 1 & 3):** Nếu shader terrain dịch chuyển đỉnh hoặc dùng bước lưới quá thô so với `getTerrainHeight`, nhân vật/cây/nhà sẽ nổi hoặc chìm. *Giảm thiểu:* CPU và GPU đọc chung 1 nguồn heightmap 16-bit; giữ lưới gần `2.5–5 m` hoặc CDLOD đồng bộ.
2. **Độ sâu Z-buffer & Precision ở `far = 6500 m` (Pha 6–7):** Đảo bay cách 2–4 km kèm `near = 0.5` có thể gây Z-fighting trên vách mỏng xa. *Giảm thiểu:* Tăng `near` động (ví dụ `0.6–1.0` ngoài trời) hoặc bật `logarithmicDepthBuffer` (cần kiểm tra tương thích depth texture cho nước/GTAO).
3. **Nút cổ chai Asset 3D hero (Pha 7–8):** Agent viết code lo pipeline, shader, streaming và tích hợp, nhưng mô hình Nghịch Thiên thành và Cung điện đáy biển đạt chuẩn 4–5/5 cần nguồn 3D chất lượng (Blender / họa sĩ / kit có giấy phép rõ ràng).
4. **Hiệu năng iGPU ở tier Low (Pha 2–9):** Trên NVIDIA T500 baseline đã rất nhẹ (`2–6 ms`), nhưng khi thêm PBR splat + CSM + GTAO + grass instancing + volumetric water, cần bảo vệ chặt đường dẫn Low (tắt GTAO/DOF/caustics, giảm mật độ cỏ & tầm nhìn).
5. **Tác động dây chuyền của Pha 1 lên đường, thị trấn, spawn:** Đổi địa hình chắc chắn đổi chiều cao dưới 28 thị trấn và 44 tuyến đường. *Giảm thiểu:* Giữ `applySites`, tự động chạy `build:roads` + `qa:world` ngay trong Pha 1 trước khi đụng bất kỳ shader nào.

### Danh sách quyết định cần bạn chốt
1. **Shot S1 đã chốt:** Chọn **vùng `[11]` Thảo Nguyên Huyết Nguyệt** làm shot `S1` chính (đã hạ camera xuống cao `2 m`, giữ núi xa, khu định cư và con đường ở trung cảnh, không bị cột đá che núi); giữ `S1_19` làm shot phụ không chấm điểm. **Ràng buộc Pha 1B:** địa hình quanh `S1` phải giữ ít nhất **2 lớp núi tách biệt** nhìn thấy từ góc máy này (kiểm tra lại bố cục trước khi dời camera).
2. **Ảnh tham chiếu:** Bổ sung ảnh tham chiếu S1 vào [`docs/reference/`](reference/README.md) để chấm điểm baseline chính thức cho `S1`; chuẩn bị ảnh tham chiếu cho `S2`, `S3` trước Pha 7–8.
3. **Quyết định hình dạng & dữ liệu địa hình Pha 1 (đã chốt):** **Phương án B (`WORLD_SCALE = 7.68`, `46.08 × 46.08 km`, `~972 km²` đất liền trên 7 khối tách biệt)** kết hợp **Option C (`144` tile `8 m` + `macro` `32 m`, `12.44 MB` gz)**; quy tắc thông hành đổi sang **đi bộ được trong chính khối đất liền của vùng + mọi khối đất đều có điểm teleport**.
4. **Dải trộn biên giới Pha 1B (đã chốt):** **`500–800 m` mỗi phía theo world space**.
5. **Backlog Pha 2A (đã hoàn tất — `phase2a-complete`):** Đã thay thế hoàn toàn `SkyAndLighting.ts` & `PostProcessing.ts` cũ bằng `QualityManager`, `RenderPipeline` (`NeutralToneMapping` mặc định, HDR Bloom, SMAA), `SkyAtmosphere` (6 preset gồm `twilight` cho S1 & `dawn` cho S2, texture mây `512×512`, PMREM IBL), `SunCascadeLight` (CSM 1–3 tầng bám camera), `TerrainShadowMap` (bóng núi chân trời toàn lục địa), `AerialPerspective` (sương độ cao + tách lớp núi + tắt trời dưới nước), `FarHorizonTerrain` (`2.3–21.5 km`), khâu mép T-junction `TerrainBuilder`, distance-cull Hub & landmark, và tối ưu Hub (`2,935 → 659` calls, `2.28M → 1.28M` tris). Mục tiêu hiệu năng T500 đã chốt: **Medium 60 fps (`<= 16.7 ms`), High 30 fps (`<= 33.3 ms`)**.
6. **Quyết định gameplay cho Pha 7 & 8:**
   - Cách người chơi lên **Nghịch Thiên thành** (cổng dịch chuyển, thang mây, thuyền bay, đảo bậc đá trôi...)?
   - Vị trí **Cung điện đáy biển** ở `(-16100, -180)` (sâu `~97 m`) có thay thế `site_coral_towers` ở `(-14976, -55)` hay giữ cả hai?
   - Luật bơi 3D và cách chủng tộc không phải Người cá vào vùng nước sâu (khí thở, bong bóng khí, thuốc/thuật thở nước)?
7. **Nguồn asset 3D hero (Pha 4, 7, 8):** Xác nhận nguồn texture PBR/cây cối (ưu tiên CC0 từ Poly Haven / ambientCG) và nguồn mô hình thành/cung điện (Blender tự dựng, họa sĩ 3D, hay kit ngoài).
8. **Duyệt điểm tạm tính (`provisional`)** cho S2 (`1.00 / 5`) và S3 (`0.31 / 5`) trong [`docs/SCORECARD.md`](SCORECARD.md).
