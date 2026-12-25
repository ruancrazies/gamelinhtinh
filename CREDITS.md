# Nguồn tài nguyên & Giấy phép (`CREDITS`)

Mọi tài nguyên ngoài (texture PBR, mô hình 3D, v.v.) sử dụng trong dự án **Hub City / Aurelia** đều sử dụng giấy phép **CC0 1.0 Universal (Public Domain)** hoặc giấy phép mở tương thích được ghi nhận đầy đủ dưới đây.

---

## 1. Thư viện 18 Vật liệu Mặt đất PBR Dùng chung — Pha 3A / 3B (`terrain_manifest.json`)

Toàn bộ 18 bộ texture nguồn độ phân giải `1024×1024` (Diffuse, OpenGL Normal `nor_gl`, ARM = AO / Roughness / Metalness) từ **Poly Haven (CC0 1.0 Universal)** được nén ngoại tuyến sang **KTX2 Basis Universal** (`ETC1S` cho albedo, `UASTC + Zstandard` cho normal & ARM kèm chuỗi 11 mipmap) bằng `npm run build:textures` ([apps/client/scripts/buildTextures.ts](apps/client/scripts/buildTextures.ts)). Tổng dung lượng tải toàn thư viện: **43.86 MB** (54 tệp `.ktx2`).

| Layer | Mã nội bộ | ID gốc (Poly Haven) | Tác giả | Giấy phép | Nguồn chính thức | Vai trò |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| **0** | `r11_red_earth` | `red_laterite_soil_stones` | Amal Kumar | CC0 1.0 Universal | https://polyhaven.com/a/red_laterite_soil_stones | Đất đỏ-nâu ấm & đá nhỏ (`[11]`, `[19]`) |
| **1** | `r11_grey_gravel` | `rocky_gravel` | Dario Barresi, Dimitrios Savva | CC0 1.0 Universal | https://polyhaven.com/a/rocky_gravel | Sỏi xám-nâu phủ sườn dốc, sống đồi & lề đường (`[11]`, `[12]`, `[17]`, `[21]`) |
| **2** | `r11_cliff_rock` | `rock_face_03` | Dario Barresi, Rico Cilliers | CC0 1.0 Universal | https://polyhaven.com/a/rock_face_03 | Đá vách tầng địa chất (triplanar vách dựng `[4]`, `[5]`, `[9]`, `[11]`, `[12]`) |
| **3** | `r11_moist_path` | `stony_dirt_path` | eye-candy.xyz | CC0 1.0 Universal | https://polyhaven.com/a/stony_dirt_path | Đất sỏi nén ẩm ven đường, quanh làng & vùng trũng (`[1]`, `[7]`, `[11]`, `[15]`, `[21]`) |
| **4** | `meadow_grass` | `leafy_grass` | Charlotte Baglioni | CC0 1.0 Universal | https://polyhaven.com/a/leafy_grass | Thảm cỏ xanh đồng bằng & rừng cổ (`[1]`, `[2]`, `[18]`, `[20]`) |
| **5** | `dry_savanna_grass` | `sparse_grass` | Amal Kumar | CC0 1.0 Universal | https://polyhaven.com/a/sparse_grass | Cỏ vàng-ôliu ấm (`[1]`, `[7]`, `[15]`, `[21]`) |
| **6** | `withered_grass` | `withered_grass` | Charlotte Baglioni | CC0 1.0 Universal | https://polyhaven.com/a/withered_grass | Cỏ khô cao nguyên gió mạnh (`[7]`, `[9]`, `[12]`, `[21]`) |
| **7** | `forest_floor` | `forest_floor` | eye-candy.xyz | CC0 1.0 Universal | https://polyhaven.com/a/forest_floor | Mùn rừng, cành mục & rêu ẩm (`[2]`, `[13]`, `[20]`) |
| **8** | `forest_leaves` | `forest_leaves_03` | Rob Tuytel, Dimitrios Savva | CC0 1.0 Universal | https://polyhaven.com/a/forest_leaves_03 | Lá rụng ẩm dưới tán cổ thụ (`[2]`, `[13]`, `[18]`, `[20]`) |
| **9** | `mossy_rock` | `mossy_rock` | Rob Tuytel | CC0 1.0 Universal | https://polyhaven.com/a/mossy_rock | Đá & vách đá phủ rêu ẩm (`[2]`, `[8]`, `[13]`, `[18]`, `[20]`) |
| **10** | `swamp_mud` | `brown_mud_02` | Rob Tuytel | CC0 1.0 Universal | https://polyhaven.com/a/brown_mud_02 | Bùn đen ướt, bờ đầm & kênh suối (`[8]`, `[13]`, `[18]`, `[20]`) |
| **11** | `snow_fresh` | `snow_02` | Rob Tuytel | CC0 1.0 Universal | https://polyhaven.com/a/snow_02 | Tuyết trắng-lam nén gió (`[17]`, đỉnh cao `[5]`, `[4]`) |
| **12** | `snow_crust` | `snow_04` | Rob Tuytel | CC0 1.0 Universal | https://polyhaven.com/a/snow_04 | Gờ băng tuyết gợn gió (`[17]`, `[5]`) |
| **13** | `alpine_rock` | `gray_rocks` | Dimitrios Savva | CC0 1.0 Universal | https://polyhaven.com/a/gray_rocks | Đá hoa cương xám-lam nứt băng (`[17]`, `[5]`, `[4]`, `[9]`) |
| **14** | `dark_volcanic_rock` | `dark_rock_02` | Amal Kumar | CC0 1.0 Universal | https://polyhaven.com/a/dark_rock_02 | Đá bazan núi lửa đen xám (`[10]`, `[14]`) |
| **15** | `scorched_ash` | `burned_ground_01` | Rob Tuytel | CC0 1.0 Universal | https://polyhaven.com/a/burned_ground_01 | Tro cháy & đất nứt núi lửa (`[10]`, `[14]`) |
| **16** | `red_desert_sand` | `red_sand` | Rohit Seervi | CC0 1.0 Universal | https://polyhaven.com/a/red_sand | Cát đỏ gợn gió sa mạc (`[19]`) |
| **17** | `coast_sand` | `coast_sand_02` | Rob Tuytel | CC0 1.0 Universal | https://polyhaven.com/a/coast_sand_02 | Cát bãi biển, bờ hồ & rạn san hô nông (`[15]`, `[6]`, `[6b]`, `[14]`, `[18]`, `[19]`) |

---

## 2. Vật liệu Vỏ cây PBR (KTX2) & Atlas Thực vật — Pha 4A Giai đoạn 1 (`foliage_manifest.json`)

2 bộ vỏ cây nguồn `1024×1024` (Diffuse, OpenGL Normal `nor_gl`, ARM) từ **Poly Haven (CC0 1.0 Universal)** nén sang **KTX2 Basis Universal**, kết hợp với atlas thực vật & lá rụng sinh bằng mã nguồn ([apps/client/scripts/buildFoliageTextures.ts](apps/client/scripts/buildFoliageTextures.ts)). Tổng dung lượng tải mới của Giai đoạn 1: **6.84 MB** (`<= 40 MB`).

| Mã nội bộ | ID gốc (Poly Haven / Procedural) | Tác giả | Giấy phép | Nguồn chính thức | Vai trò |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `bark_oak` | `bark_brown_02` | Rob Tuytel | CC0 1.0 Universal | https://polyhaven.com/a/bark_brown_02 | Vỏ sồi cổ thụ, Cây Thế Giới Già (`[2]`), gỗ mục & cành khô (`[2]`, `[11]`) |
| `bark_birch` | `bark_willow` | Dario Barresi, Dimitrios Savva | CC0 1.0 Universal | https://polyhaven.com/a/bark_willow | Vỏ liễu/bạch dương sáng mảnh (`[2]` biến thể loài thứ 2) |
| `foliage_atlas` | Procedural (`apps/client/scripts/buildFoliageTextures.ts`) | Hub City / Aurelia | Mã nguồn dự án (CC0) | Nội bộ | Atlas lá sồi, lá bạch dương, dương xỉ, cỏ rừng, bụi gai thảo nguyên đỏ & cỏ khô (`1024×1024` RGBA + normal) |
| `leaf_litter_decal` | Procedural (`apps/client/scripts/buildFoliageTextures.ts`) | Hub City / Aurelia | Mã nguồn dự án (CC0) | Nội bộ | Decal lá rụng & cành khô phủ nền dưới tán rừng (`[2]`, `512×512` RGBA) |

---

## 3. Thư viện giải mã GPU (Local Runtime)

- **Basis Universal Transcoder (`apps/client/public/basis/basis_transcoder.js`, `apps/client/public/basis/basis_transcoder.wasm`)**: Trích trực tiếp từ gói `three@0.172.0` (`node_modules/three/examples/jsm/libs/basis/`, Apache-2.0 / MIT).

---

## 4. Địa điểm mesh (`MeshLandmark`) — Giai đoạn 6 (`apps/client/public/data/landmarks/manifest.json`)

Mesh của địa điểm được dựng và nén bằng `npm run build:landmarks` ([apps/client/scripts/buildMeshLandmarks.ts](apps/client/scripts/buildMeshLandmarks.ts)). Script dừng nếu một địa điểm không có dòng giấy phép ở bảng dưới (khớp theo mã nội bộ và tên giấy phép). Mô hình dựng bằng Blender đặt ở `assets-src/landmarks/<mã>.glb`.

| Mã nội bộ | Nguồn | Tác giả | Giấy phép | Vai trò |
| :--- | :--- | :--- | :--- | :--- |
| `phase6_test_platform` | Sinh bằng mã nguồn (`buildTestPlatform` trong `apps/client/scripts/buildMeshLandmarks.ts`) | Dự án Hub City | CC0 1.0 Universal | Bệ đá lơ lửng có dốc lên, dùng để nghiệm thu va chạm đa tầng, LOD và impostor của Giai đoạn 6 (chỉ bật bằng `?ml=test`) |
| `nghich_thien_citadel` | Tự tạo bằng code (`buildCitadelBlockout` trong `apps/client/scripts/lib/citadelBlockout.ts`, PBR trim sheet + rune trong `apps/client/src/world/CitadelMaterials.ts`, vỏ mây thể tích 3D Perlin-Worley `64³` + SDF `64×40×64` + blue-noise `64×64` & 6 mây tích thường trong `apps/client/src/world/ManaCloudShell.ts`, hiệu ứng thác ngược/rune/xích trong `apps/client/src/world/FloatingIslandEffects.ts`) | Dự án Hub City | CC0 1.0 Universal | Nghịch Thiên thành Giai đoạn 7C rev3 phong cách Gothic trắng–vàng bất đối xứng (`~480 m`, 2 LOD `LOD0`/`LOD1`, cửa sổ vòm nhọn 2 tâm & hoa hồng 12 nan đá nổi, đáy đá vỉa tầng ngang `-328 m`, PBR trim sheet `1024×1024`, vỏ mây ma lực thể tích 26 thùy + 6 mây tích thường trôi theo gió trời, thác chảy ngược, vòng rune, xích đá & cây cỏ Giai đoạn 4 cô lập riêng cho đảo) |

---

## 5. Nhân vật người chơi — Suisui (`apps/client/public/assets/characters/suisui/suisui.glb`)

- **Nguồn**: tệp `R2T1SuisuiMd10011.glb` do chủ dự án cung cấp (thư mục `models/GLB/characters/FemaleM/Suisui`), khung xương Bip001, 7 texture 512/256 px, không kèm animation.
- **Hoạt ảnh** (`apps/client/public/assets/characters/suisui/suisui_anims.glb`): 16 clip trích từ `FemaleM_BaseAnim.glb` (thư mục `models/GLB/animations`, cùng khung xương FemaleM) bằng `npm run build:suisui-anims`; bỏ root motion và xương tóc/váy của nhân vật khác. Đòn chém kiếm vẫn tạo bằng code vì bộ FemaleM không có clip tấn công.
- **Giấy phép**: **chưa ghi nhận** — cần bổ sung tác giả và giấy phép trước khi phát hành công khai.

---

## 6. Phông chữ giao diện

| Phông | Gói | Tác giả | Giấy phép | Vai trò |
| :--- | :--- | :--- | :--- | :--- |
| Alegreya | `@fontsource/alegreya` | Juan Pablo del Peral (Huerta Tipográfica) | SIL OFL 1.1 | Tiêu đề |
| Alegreya Sans | `@fontsource/alegreya-sans` | Juan Pablo del Peral (Huerta Tipográfica) | SIL OFL 1.1 | Phần chữ còn lại |
