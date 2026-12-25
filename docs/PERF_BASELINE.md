# Hiệu năng Baseline — Giai đoạn 0 (`PERF_BASELINE`, đã hiệu chỉnh bộ đo GPU)

Tài liệu này ghi nhận số đo hiệu năng nền của bản dựng trước Pha 1A (với **shot `S1` chính tại vùng `[11]` cao `2 m`**, shot phụ `S1_19`, `S2`, `S3`), sử dụng bộ đo phần cứng **`EXT_disjoint_timer_query_webgl2`** (thay cho `gl.finish()` không đáng tin cậy trên Chrome) qua **3 lượt độc lập** cho mỗi tổ hợp shot × tier.

Dữ liệu thô đầy đủ được lưu tại [`docs/baseline/baseline_metrics.json`](baseline/baseline_metrics.json), tạo bởi lệnh `npm run qa:shots`.

---

## 1. Phần cứng, phần mềm và phương pháp đo GPU

| Hạng mục | Giá trị thực tế |
| --- | --- |
| **Hệ điều hành** | Windows (`win32 10.0.26300`) |
| **CPU** | 11th Gen Intel(R) Core(TM) i5-1135G7 @ 2.40GHz (8 luồng logic) |
| **RAM hệ thống** | 15.7 GB |
| **GPU (WebGL Unmasked Renderer)** | `ANGLE (NVIDIA, NVIDIA T500 (0x00001FBB) Direct3D11 vs_5_0 ps_5_0, D3D11)` |
| **WebGL Vendor** | `Google Inc. (NVIDIA)` — **GPU phần cứng thật** (từ chối SwiftShader/software) |
| **Phiên bản WebGL** | `WebGL 2.0 (OpenGL ES 3.0 Chromium)` (`MAX_TEXTURE_SIZE = 16384`) |
| **Bộ đo GPU thực tế** | **`EXT_disjoint_timer_query_webgl2`** (`TIME_ELAPSED_EXT`, hỗ trợ trực tiếp trên GPU; có fallback `1×1 gl.readPixels` nếu trình duyệt không hỗ trợ) |
| **Trình duyệt** | Google Chrome `158.0.8127.108` (`playwright-core`, `--headless=new --use-gl=angle --use-angle=d3d11 --disable-gpu-vsync --disable-frame-rate-limit`) |
| **Độ phân giải đo** | `1920 × 1080`, `dpr = 1` ở cả 3 tier |
| **Three.js / `@types/three`** | Đã ghim cứng **`0.172.0`** / **`0.172.0`** |
| **Chế độ đo** | URL `?shot=<ID>&tier=<tier>&freeze=1&hud=0` (seed `20261201`, đồng hồ cố định `t = 0`, toàn bộ terrain chunk trong `2700 m` đã nạp xong) |

### Giải thích 2 chỉ số thời gian & Hiệu chỉnh so với phép đo `gl.finish()` cũ
1. **`GPU avg / p95 (ms)` (từ `EXT_disjoint_timer_query_webgl2`, 3 lượt × 16 khung = 48 mẫu/tổ hợp):**
   - Đo thời gian thực thi **thuần trên GPU** (nanosecond → ms), loại trừ mọi độ trễ vsync và chi phí đồng bộ CPU–GPU.
   - Độ biến thiên giữa 3 lượt được báo cáo bằng `runs [r1, r2, r3]`, độ lệch chuẩn `±std (ms)` và hệ số biến thiên `CV%`.
2. **`rAF FPS` / `rAF avg (ms)` (45 khung hình):**
   - Đo thời gian khung hình đầu–cuối thực tế trong vòng lặp `requestAnimationFrame` (gồm CPU JS/Three.js draw-call submission + WebGL ANGLE encoding + compositor + GPU).
3. **Hiệu chỉnh kết luận từ số đo `gl.finish()` trước đây:**
   - Phép đo `gl.finish()` cũ báo `2.00–6.36 ms`, cao hơn **`1.0–2.3 ms`** so với thời gian GPU thật từ `EXT_disjoint_timer_query_webgl2` (`0.94–5.31 ms`), do `gl.finish()` lẫn chi phí IPC/flush CPU–GPU của Chromium.
   - **Quan trọng hơn — đảo ngược đánh giá nút cổ chai:** Thời gian GPU thuần trên NVIDIA T500 rất thấp (`3.43–5.31 ms` trên `high`), nhưng **`rAF FPS` thực tế chỉ đạt `51.5–76.2 FPS` (`13.1–19.4 ms`)** ở `medium`/`high`! Điều đó cho thấy **nút cổ chai hiện tại là phía CPU (gửi `779–1,221` draw call WebGL/frame + compositor)**, chứ không chỉ là GPU fillrate. Vì vậy việc cắt ~735 draw call shadow vô ích của Hub City và gom draw call bằng instancing có tác động trực tiếp lớn nhất tới mục tiêu 60 fps.

### Đếm Draw Calls / Triangles & Ước lượng VRAM
- **Draw Calls & Triangles** cộng dồn **mọi pass** trong frame (shadow maps + scene + toàn bộ 15 pass của `EffectComposer`: `UnrealBloomPass` 13 pass + `StylizedGradingShader` 1 pass + `OutputPass` 1 pass).
- **VRAM là ƯỚC LƯỢNG (`Estimate`):** WebGL2 không đọc được VRAM vật lý; ước lượng từ tổng `BufferGeometry` + `Texture` (×1.333 nếu có mipmap) + mọi `WebGLRenderTarget` thực sự bind trong frame + default framebuffer (`1920×1080×8×4 ≈ 63.28 MB`).

---

## 2. Xác minh tính ổn định khung hình (2 lần chạy liên tiếp ở High)

| Shot | Vai trò | Ảnh baseline | Dung lượng | Chạy 1 vs Chạy 2 |
| --- | --- | --- | ---: | --- |
| **`S1`** | Chính (vùng `[11]`, cao `2 m`) | [`docs/baseline/S1.png`](baseline/S1.png) | 399.0 KB | **EXACT MATCH** (`MAE = 0`) |
| `S1_19` | Phụ (vùng `[19]`, không chấm điểm) | [`docs/baseline/S1_19.png`](baseline/S1_19.png) | 646.8 KB | **EXACT MATCH** (`MAE = 0`) |
| **`S2`** | Chính (Nghịch Thiên thành) | [`docs/baseline/S2.png`](baseline/S2.png) | 570.8 KB | **EXACT MATCH** (`MAE = 0`) |
| **`S3`** | Chính (đáy biển `[6]`, sâu `58 m`) | [`docs/baseline/S3.png`](baseline/S3.png) | 485.2 KB | **EXACT MATCH** (`MAE = 0`) |

---

## 3. Bảng đo Baseline (`EXT_disjoint_timer_query_webgl2`, 3 lượt × 16 khung, 1920×1080)

> **Lưu ý:** Cột `VRAM ước lượng` là **ước tính phần mềm (`Estimate`)**. Cột `3-run GPU (ms)` liệt kê trung bình của từng lượt độc lập để thể hiện phương sai giữa các lần chạy.

| Shot | Tier | `rAF` FPS (`avg / p95 ms`) | GPU avg / p95 (ms) | 3-run GPU means (ms) | Biến thiên `±std (CV%)` | Uncapped GPU FPS | **Total Calls** *(Post)* | **Total Tris** | Geo / Tex / RT / FB (MB, *est.*) | **Total Est. VRAM (MB)** |
| --- | --- | --- | ---: | --- | ---: | ---: | ---: | ---: | --- | ---: |
| **`S1`** | `low` | 102.7 (`9.73 / 13.9`) | `1.87 / 1.97` | `[1.91, 1.86, 1.84]` | `±0.03 (1.6%)` | 535.4 | **371** *(0)* | **163,992** | 67.9 / 11.0 / 0.0 / 63.3 | **142.1** |
| **`S1`** | `medium` | 54.1 (`18.49 / 34.3`) | `5.31 / 7.84` | `[4.10, 5.40, 6.43]` | `±0.95 (18.0%)` | 188.4 | **1,221** *(15)* | **675,063** | 67.9 / 11.0 / 109.2 / 63.3 | **251.3** |
| **`S1`** | `high` | 67.3 (`14.85 / 30.0`) | `5.07 / 7.24` | `[5.08, 4.78, 5.35]` | `±0.23 (4.6%)` | 197.3 | **1,221** *(15)* | **675,063** | 67.9 / 11.0 / 109.2 / 63.3 | **251.3** |
| `S1_19` | `low` | 86.8 (`11.52 / 13.8`) | `1.15 / 1.64` | `[1.20, 1.13, 1.12]` | `±0.04 (3.1%)` | 869.1 | **191** *(0)* | **175,344** | 69.6 / 11.0 / 0.0 / 63.3 | **143.9** |
| `S1_19` | `medium` | 69.6 (`14.37 / 17.6`) | `3.57 / 4.23` | `[3.44, 3.47, 3.79]` | `±0.16 (4.4%)` | 280.1 | **858** *(15)* | **643,885** | 69.6 / 11.0 / 77.2 / 63.3 | **221.1** |
| `S1_19` | `high` | 51.5 (`19.44 / 41.2`) | `4.08 / 5.53` | `[4.56, 4.29, 3.39]` | `±0.50 (12.3%)` | 245.0 | **858** *(15)* | **643,885** | 69.6 / 11.0 / 77.2 / 63.3 | **221.1** |
| **`S2`** | `low` | 97.9 (`10.21 / 13.5`) | `0.94 / 1.05` | `[0.95, 0.92, 0.94]` | `±0.01 (1.3%)` | 1,067.9 | **153** *(0)* | **168,148** | 85.3 / 11.0 / 0.0 / 63.3 | **159.6** |
| **`S2`** | `medium` | 54.7 (`18.28 / 19.0`) | `4.15 / 5.94` | `[3.93, 4.04, 4.49]` | `±0.24 (5.8%)` | 240.7 | **851** *(15)* | **642,515** | 85.3 / 11.0 / 77.2 / 63.3 | **236.8** |
| **`S2`** | `high` | 55.8 (`17.94 / 32.8`) | `3.82 / 4.90` | `[3.70, 3.54, 4.23]` | `±0.29 (7.7%)` | 261.5 | **851** *(15)* | **642,515** | 85.3 / 11.0 / 77.2 / 63.3 | **236.8** |
| **`S3`** | `low` | 221.9 (`4.51 / 5.7`) | `1.26 / 1.50` | `[1.39, 1.20, 1.19]` | `±0.09 (7.3%)` | 794.3 | **29** *(0)* | **59,008** | 60.8 / 11.0 / 0.0 / 63.3 | **135.1** |
| **`S3`** | `medium` | 59.3 (`16.87 / 18.3`) | `3.52 / 4.34` | `[3.66, 3.45, 3.46]` | `±0.10 (2.8%)` | 283.9 | **779** *(15)* | **540,269** | 60.8 / 11.0 / 109.2 / 63.3 | **244.3** |
| **`S3`** | `high` | 76.2 (`13.13 / 13.7`) | `3.43 / 4.08` | `[3.39, 3.47, 3.43]` | `±0.03 (1.0%)` | 291.7 | **779** *(15)* | **540,269** | 60.8 / 11.0 / 109.2 / 63.3 | **244.3** |

---

## 4. Phân tích biến thiên & Phát hiện chính

1. **Biến thiên giữa các lượt đo (`CV%`):**
   - Ở tier `low` và phần lớn cấu hình ổn định, `CV` chỉ **`1.0%–7.7%`** (`±0.01–0.29 ms`).
   - Hai điểm biến thiên lớn hơn (`S1 medium`: `CV 18.0%`, `S1_19 high`: `CV 12.3%`) là hiện tượng boost/throttle xung nhịp GPU laptop (NVIDIA T500) khi nhiệt độ/công suất thay đổi giữa các lượt. Khi so sánh trước/sau một pha tối ưu, chỉ coi là cải thiện/thoái lui thực sự khi mức chênh lệch **> 15–20%** (hoặc đo trên desktop GPU có xung cố định).
2. **`S1` mới (`1,221` draw calls) đã sát trần ngân sách `1,500` draw calls dù chưa có đồ họa photoreal:**
   - Do `S1` đứng cách `town_chien_ma` chỉ `227 m` (`< 300 m`), **cả hai** đèn bóng đều chạy: `sunLight` `2048×2048` (+32 MB RT, vẽ bóng làng `town_chien_ma` + cối xay gió + địa hình) **và** `coarseSunLight` `1024×1024` bị khóa tại Hub (lãng phí ~650–735 draw call & ~470k tris).
   - Hệ quả rõ trên `rAF`: `S1 medium/high`, `S1_19 high`, `S2 medium/high` chỉ đạt `51–67 FPS` dù GPU chỉ tốn `3.8–5.3 ms` — **nghẽn CPU draw-call submission**.
3. **Tier `medium` và `high` vẫn trùng khớp nhau về calls/tris/VRAM ở `dpr = 1`** (`1,221` calls / `675k` tris / `251.3 MB` trên `S1`) — cần tách biệt tính năng thật sự trong `QualityManager` (Pha 2 & 9).

---

## 5. Ngân sách hiệu năng mục tiêu (Pha 1–9) & Kết quả Pha 2A (T500)

| Chỉ tiêu | **High** *(30+ FPS trên T500 / 60 FPS GPU tầm trung)* | **Medium** *(60 FPS trên T500)* | **Low** *(GPU tích hợp / laptop)* |
| --- | --- | --- | --- |
| **Phần cứng tham chiếu** | NVIDIA T500 (30+ FPS) / RTX 3060+ (60 FPS) | NVIDIA T500 / GTX 1650 (60 FPS) | GPU tích hợp (Intel Iris Xe / AMD Radeon iGPU) |
| **Độ phân giải mục tiêu** | 1080p (`dpr ≤ 1.5`) | 1080p (`dpr = 1.0`) | 720p–1080p (`renderScale = 0.85`) |
| **Mục tiêu FPS / Frame time (T500)** | **≥ 30 FPS** (`≤ 33.3 ms`) | **≥ 60 FPS** (`≤ 16.7 ms`) | **≥ 30 FPS** (`≤ 33.3 ms`) |
| **Tam giác nhìn thấy (gồm bóng & hậu kỳ)** | **≤ 1,500,000 tris** | **≤ 1,100,000 tris** | **≤ 350,000 tris** |
| **Tổng Draw Calls (mọi pass)** | **≤ 1,500 calls** *(mục tiêu CPU-friendly ≤ 900)* | **≤ 900 calls** | **≤ 500 calls** |
| **VRAM ước lượng (tổng)** | **≤ 1,024 MB** *(khuyến nghị ≤ 750 MB)* | **≤ 600 MB** | **≤ 350 MB** |
| **Ngân sách Hero Landmark** | ≤ 400k–500k tris LOD0, ≤ 80 draw calls | ≤ 250k tris (LOD1), ≤ 60 calls | ≤ 100k tris (LOD2), ≤ 40 calls |

### Ghi nhận Pha 2A hoàn tất (`phase2a-complete`, NVIDIA T500, `1920×1080`, `EXT_disjoint_timer_query_webgl2`)
- **Dữ liệu thô:** [`docs/phase2a_shots/baseline_metrics.json`](phase2a_shots/baseline_metrics.json) (đã sửa lỗi render đúp rAF trong `measurePerf`, tách riêng `cpuAvgMs` và `gpuAvgMs`).
- **S1 (`twilight`):** Low `7.63 ms` rAF (`2.00 ms` GPU, `469` calls) | Medium **`8.66 ms` (`115.4 FPS`, `5.91 ms` GPU, `658` calls)** | High **`11.16 ms` (`89.6 FPS`, `6.48 ms` GPU, `864` calls, `240k` tris)**.
- **S2 (`dawn`):** Low `4.68 ms` (`1.32 ms` GPU) | Medium **`4.98 ms` (`200.9 FPS`, `5.05 ms` GPU)** | High **`4.53 ms` (`220.6 FPS`, `5.50 ms` GPU, `216` calls, `309k` tris)**.
- **S3 (dưới nước `[6]`, 0 bóng Hub):** Low `4.48 ms` (`1.58 ms` GPU) | Medium **`5.92 ms` (`169.0 FPS`, `4.31 ms` GPU)** | High **`6.39 ms` (`156.5 FPS`, `4.61 ms` GPU, `220` calls, `109k` tris)**.
- **Hub City (`bm=1`, sau tối ưu batching & shadow culling):** giảm từ `2,935` calls / `2.28M` tris → High **`659` calls / `1.28M` tris (`12.57 ms` rAF / `11.74 ms` GPU)**; Medium **`558` calls / `1.08M` tris (`11.35 ms` rAF / `10.00 ms` GPU)** — đạt ngân sách ở mọi mức.

### Ghi nhận Pha 2B hoàn tất (`phase2b-complete`, NVIDIA T500, `1920×1080`, `EXT_disjoint_timer_query_webgl2`)
- **Dữ liệu thô:** [`docs/phase2b_shots/baseline_metrics.json`](phase2b_shots/baseline_metrics.json) & [`docs/phase2b_shots/phase2b_effect_profile.json`](phase2b_shots/phase2b_effect_profile.json).
- **Tổng hợp 3 tier trên T500 (mục tiêu Medium ≥ 60 FPS / ≤ 16.7 ms, High ≥ 30 FPS / ≤ 33.3 ms):**
  - **`S1` (`twilight`):** Low `1.81 ms` GPU (`153.0 FPS` rAF, `471` calls) | Medium **`7.26 ms` GPU (`130.5 FPS` rAF, `665` calls, `197k` tris, `297.3 MB`)** | High **`8.96 ms` GPU (`78.7–121.6 FPS` rAF, `872` calls, `240k` tris, `361.9 MB`)**.
  - **`S2` (`dawn`):** Low `1.65 ms` GPU (`216.1 FPS`) | Medium **`6.00 ms` GPU (`197.7 FPS`, `192` calls)** | High **`7.26 ms` GPU (`188.1 FPS`, `220` calls, `302k` tris)**.
  - **`S3` (`underwater`):** Low `1.64 ms` GPU (`275.9 FPS`) | Medium **`4.76 ms` GPU (`283.9 FPS`, `225` calls)** | High **`5.60 ms` GPU (`273.6 FPS`, `226` calls, `109k` tris)**.
  - **`Hub bm=1` (nặng nhất):** Medium **`9.79 ms` GPU (`120.3 FPS` rAF, `563` calls, `1.08M` tris, `304.2 MB`)** | High **`15.45 ms` GPU (`102.3 FPS` rAF, `665` calls, `1.28M` tris, `368.9 MB`)**.
- **Chi phí tách riêng từng hiệu ứng Pha 2B (`S1 High`, nền `all OFF = 4.24 ms` GPU → `FULL = 8.77 ms` GPU):**
  - `SMAA`: `+1.42 ms` (`+3` calls, `+31.6 MB`) | `Bloom`: `+1.18 ms` (`+13` calls, `+21.7 MB`) | `GTAO`: `+1.01 ms` High / `+0.84 ms` Med (`+3` calls, `+7.9 MB`, 0 scene passes) | `Light DOF`: `+0.82 ms` (`+1` call, tự tắt ở chế độ `play`) | `Warm Light Spill` (5 `PointLight`): `+0.58 ms` | `Film Grain + Vignette`: `~0.15–0.21 ms` | `Sky Rim Light`: `< 0.15 ms`.

---

## 6. Giao thức Đo Hiệu năng GPU Chuẩn (áp dụng từ Phase 4A trở đi)

Để loại bỏ sai lệch do giảm xung nhiệt (thermal throttling) giữa các chuỗi đo dài (marathon 20 vùng) và các lượt đo đơn lẻ trên GPU laptop NVIDIA T500, mọi phép đo so sánh từ Phase 4A phải tuân thủ **đúng 5 quy tắc cố định** sau (cài đặt tại `apps/client/scripts/qaPerfProtocol.ts`):

1. **Cấu hình cứng cố định:** `1920×1080`, `dpr = 1`, `?freeze=1&hud=0`, seed `20261201`, Chrome `--headless=new --use-gl=angle --use-angle=d3d11 --disable-gpu-vsync --disable-frame-rate-limit`, từ chối SwiftShader. Bộ đo: `EXT_disjoint_timer_query_webgl2` (`TIME_ELAPSED_EXT`).
2. **Thứ tự cố định cho mọi lần chạy:** Luôn đo theo đúng thứ tự: **`[11]` (S1, twilight) → `[2]` (Rừng Thế Giới Thụ, noon) → `[9]` (Vách Gió Hú, noon)**; tại mỗi vùng đo **`Medium` trước, `High` sau**.
3. **Warm-up cố định:** Trước mỗi điểm đo `(vùng, tier)`, dựng đúng **60 khung hình warm-up** (và **25 khung** sau mỗi khoảng nghỉ giữa các lượt lặp) để biên dịch shader, ổn định cache và đưa GPU laptop thoát hẳn trạng thái ngủ P8 về xung P0.
4. **Khoảng nghỉ làm mát (Cool-down gap + Thermal Gate):** Tạm dừng hoàn toàn vòng lặp dựng hình (`setRenderPaused(true)`, GPU nghỉ 0% tải) tối thiểu **12 giây** giữa mỗi cặp `(vùng, tier)` và chờ tới khi nhiệt độ GPU **`≤ 64°C`** (tối đa 65 giây, đọc qua `nvidia-smi` nếu có) để tránh hoàn toàn dao động xung boost nhiệt trên T500, cộng **3 giây** nghỉ giữa các lượt lặp.
5. **Số lượt lặp & chỉ số báo cáo:** Thực hiện **3 lượt lặp độc lập** (mỗi lượt gồm **10 khung hình có timer query**). Báo cáo **Trung vị (Median)** làm chỉ số chính, kèm **biên Min–Max (`[min, max]`, spread = `max - min`)**, `calls`, `tris`, `VRAM` và phân rã pass (`terrain`, `scatter`, `shadows`, `gtao`, `bloom`, `smaa`).
- **Ngân sách cứng bổ sung từ Phase 4A:**
  - Vùng rừng ở Medium (`[2]` và các vùng rừng Stage 2): **Median GPU `≤ 14.5 ms`**.
  - `S1` (`[11]`) ở Medium: **Median GPU `≤ 14.0 ms`**.
  - `[9]` Vách Gió Hú: **Medium `≤ 13.5 ms`**, **High `≤ 20.0 ms`**.
  - Mọi vùng ở High: **Median GPU `≤ 33.3 ms`** (`≥ 30 FPS`), VRAM 20 vùng liên tục **`≤ 600 MB`**.

### Ghi nhận Pha 4A Stage 1 — Vòng 3 (sửa tán rừng `[2]`, đúng giao thức Mục 6, NVIDIA T500)
| Vùng | Tier | Median GPU | [min, max] | Ngân sách | Telemetry |
| :---: | :---: | :---: | :---: | :---: | :---: |
| `[11]` | Medium / High | `10.01` / `15.31 ms` | `[9.47, 10.61]` / `[14.66, 15.34]` | `14.0` / `33.3` | `62 °C, 1410 / 1470 MHz` |
| `[2]` | Medium / High | **`13.16`** / **`19.98 ms`** | `[12.49, 13.69]` / `[19.82, 20.21]` | `14.5` / `33.3` | `61–62 °C, 1485 / 1530 MHz` |
| `[9]` | Medium / High | `13.24` / `19.47 ms` | `[12.56, 13.79]` / `[19.08, 19.56]` | `13.5` / `20.0` | `60–61 °C, 1380 / 1575 MHz` |

- **Cây xa:** imposter bán bát diện 64 hướng nhìn (`TreeImposters.ts`), 2 tam giác/cây, chiếu sáng cùng mô hình với cây gần và tự đổ bóng trong CSM.
- **Cắt giảm bù chi phí:** cây mid không còn đổ bóng bằng mesh và không nhận shadow map; cây thường thưa dần từ `220 m` tới `480 m` (giữ `60 %` Medium, `80 %` High); vật đổ bóng ngoài `390 m` (Medium) bị bỏ; cây vẽ trước địa hình, gần trước xa sau.
- **VRAM:** atlas imposter thêm `~72 MB` (atlas cũ `~2.7 MB`). `perfProbe` **không** đếm texture gắn qua uniform tùy biến nên số `vramMB` trong báo cáo thấp hơn thực tế đúng khoảng này.
- **Kiểm tra:** `npm run qa:forest` (lá gắn cành + độ sáng tán theo LOD).
- **Đo lại sau khi sửa nền `[10]`** (Medium / High): `[11]` `9.56` / `13.78 ms`, `[2]` `12.46` / `18.31 ms`, `[9]` `12.00` / `18.07 ms` — tất cả ĐẠT (`64–68 °C`).

### Ghi nhận Pha 4A Stage 2 (`[13]`, `[20]`, `[8]`, đúng giao thức Mục 6: `npm run qa:perf -- --stage2`)
- **Medium / High:** `[13]` `12.40` / `18.65 ms`, `[20]` `12.80` / `20.03 ms`, `[8]` `10.69` / `15.31 ms` (`58–61 °C`). Trước khi thay cây: `9.37` / `13.39`, `10.15` / `15.46`, `9.12` / `12.84 ms`.
- **Hồi quy:** `[11]` `9.52` / `13.58`, `[2]` `12.33` / `18.14`, `[9]` `12.23` / `18.07 ms`.
- **VRAM:** cao nhất qua 20 vùng `~584 MB`, tính cả `127 MB` atlas imposter mà `perfProbe` không đếm.

### Ghi nhận Pha 4A Stage 3 (`npm run qa:perf -- --stage3`)
- **Medium / High:** `[4]` `9.40` / `13.91`, `[5]` `13.70` / `21.59`, `[9]` `12.42` / `19.27`, `[12]` `11.02` / `17.14`, `[17]` `10.62` / `14.42`, `[21]` `12.19` / `17.75 ms`.
- **Lưu ý khi đo:** máy ngủ giữa chừng làm trình duyệt mất ngữ cảnh WebGL (0 lệnh vẽ); ứng dụng khác dùng GPU làm biên dao động vượt `10 ms`. Cả hai trường hợp phải đo lại.

### Ghi nhận Pha 4A Stage 4 (`npm run qa:perf -- --stage4`, `npm run qa:tour`)
- **Medium / High:** `[1]` `10.19` / `14.26`, `[7]` `10.35` / `14.34`, `[10]` `11.47` / `17.08`, `[14]` `8.42` / `13.59`, `[15]` `9.88` / `12.69`, `[18]` `11.98` / `17.09`, `[19]` `9.67` / `13.40`, `[6]` `7.46` / `8.79`, `[6b]` `7.65` / `9.19`, Hub `9.86` / `12.62 ms`.
- **VRAM:** cao nhất qua 20 vùng và Hub `562.7 MB`, tính cả `117 MB` atlas imposter.
- **Lưu ý khi đo:** một chương trình khác chiếm `~33 %` GPU làm cảnh nhiều cây chậm thêm khoảng `20 %`, dù biên dao động vẫn nhỏ. Script giờ in cảnh báo trước khi đo; chỉ ghi nhận số khi GPU rảnh.

### Ghi nhận Giai đoạn 5 — nước mặt (`npm run qa:perf -- --water`)
- **Medium / High:** hồ `12.70` / `18.47`, Bờ Đông `10.65` / `13.57`, sông `15.17` / `23.11` (trước khi đổi nước đã `14.73` / `22.50`), đầm lầy `13.76` / `19.41`, Hub `9.39` / `11.74 ms`.
- **VRAM:** cao nhất qua 20 vùng và Hub `587 MB`.
- **Bài học:** lệnh `texture2D` có đạo hàm ngầm nằm trong vòng lặp khiến D3D chạy hết mọi bước phản chiếu, tốn thêm `4–6 ms`. Trong vòng lặp phải dùng `textureLod`.

### Ghi nhận Giai đoạn 9 — tối ưu và đo tổng (25/12/2026, NVIDIA T500, `1920×1080`)

GPU trung bình, 3 lượt × 16 khung mỗi điểm. Đo nhanh, không theo khoảng nghỉ làm mát của Mục 6.

| Góc | Low | Medium | High |
| :---: | --: | --: | --: |
| `S1` | `4.4 ms` | `11.2 ms` | `15.6 ms` |
| `S2` | `2.2 ms` | `7.1 ms` | `8.5 ms` |
| `S3` | `4.2 ms` | `11.0 ms` | `12.8 ms` |
| Ngân sách | `33.3 ms` | `16.7 ms` | `33.3 ms` |

- **Gộp mesh thị trấn** (`mergeStaticSubtree` trong `TownsAndRoads.ts`), lệnh vẽ ở Medium:

| Địa điểm | Trước | Sau |
| --- | --: | --: |
| Elarion | `688` | `217` |
| Lumen | `860` | `309` |
| Mercato | `1008` | `496` |
| Valdor | `759` | `269` |
| Thanh Kiếm Gãy (gần thị trấn) | `1032` | `454` |

- **27 địa điểm ở Medium** (đo trước khi gộp): `9.5`–`16.7 ms`. Nặng nhất là Elarion `16.7 ms`, sau khi gộp còn `14.0 ms`.
- **Bầu trời vẽ sau cùng, địa hình sau công trình; dưới biển sâu bỏ bóng đổ:** Medium dưới nước giảm từ `15–21 ms` xuống `9–12 ms`.
- **Không chuyển việc dựng chunk sang worker:** chunk đã được dựng từng hàng trong ngân sách mỗi khung. Bay `60 m/s` qua ba vùng ở Medium: p95 `16.9 ms`, một lần khựng `52 ms`.
- **Vượt ngân sách tam giác:** `S3` ở Low có `769k` tam giác (ngân sách `350k`), dù GPU chỉ tốn `4.2 ms` trên T500. Cần thử trên GPU tích hợp.
- **Chưa đo:** GPU tích hợp và Apple M-series; VRAM sau các thay đổi này.

### Bảng tier (`QualityManager.ts`)

| | Low | Medium | High |
| --- | :---: | :---: | :---: |
| Tỷ lệ dựng hình | `0.85` | `1.0` | `1.0`, dpr tới `1.5` |
| Tầng bóng / cỡ / tầm | `1` / `1024` / `180 m` | `2` / `1024` / `340 m` | `3` / `2048` / `750 m` |
| GTAO, bloom, SMAA, viền trời | tắt | bật | bật, nhiều mẫu hơn |
| DOF | tắt | tắt | bật |
| Lưới sáng dưới nước | tắt | bật | bật |
| Đèn hắt sáng | `0` | `3` | `5` |
| Lớp mây | `1` | `2` | `3` |
| Tầm nhìn núi xa | `9.5 km` | `15 km` | `21.5 km` |
| Sinh vật và san hô | `35 %` | `70 %` | `100 %` |

### Sau đợt nâng nhà làng, mặt đất và đáy biển (T500, `1920×1080`, đo nhanh)

| Góc | Low | Medium | High |
| :---: | --: | --: | --: |
| `S1` | `4.0 ms` | `11.5 ms` | `15.8 ms` |
| `S2` | `1.6 ms` | `6.7 ms` | `8.7 ms` |
| `S3` | `4.4 ms` | `10.5 ms` | `13.3 ms` |

- **Tam giác `S3`:** Low `596k` (trước `769k`, ngân sách `350k`: vẫn vượt), Medium `803k`, High `977k`. San hô xa hơn `55 m` dùng bản rút gọn.
- **Nhà thị trấn** (`TownHouses.ts`): khung gỗ và đồ nhỏ chia ô `48 m`, chỉ vẽ trong `70 / 130 / 300 m` (Low / Medium / High). Bóng đổ từ một khối đơn giản: vẽ bóng cho từng hàng ngói tốn gần `3 ms` ở Elarion.
- **Medium, nhìn từ ngoài tường:** Elarion `14.0 ms`; **Lumen `17.6 ms`, vượt `16.7 ms`**. Bỏ hết nhà thì Lumen vẫn `16.8 ms`, nên phần nặng là rừng quanh thành. Trong quảng trường Lumen `10.9 ms`, Elarion `10.3 ms` (đo trước khi đổi cách đổ bóng).
- **Sương ở mức Low:** Low vẽ thẳng ra màn hình nên sương từng bị cộng sau bước đổi màu và tối hẳn đi (núi xa sẫm, đáy biển xa có vạch đen). Nay sương tính trước bước đổi màu (`SceneMaterialPatcher.ts`); thời gian GPU ở Low gần như không đổi.
- **Đi trên thảo nguyên đỏ `30 m/s` ở Medium:** p99 `17.0 ms`, không có lần khựng nào; đá cuội được nhớ theo ô thay vì tính lại.
- **Hoàng cung Valdoria và Đại thánh đường Lumen** (Medium, nhìn từ quảng trường): `11.6 ms`, `318` lệnh vẽ và `12.1 ms`, `295` lệnh vẽ.
