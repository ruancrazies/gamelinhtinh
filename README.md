# Hub City — Quần đảo Aurelia (Three.js + TypeScript)

Môi trường 3D thế giới mở thời gian thực bằng Three.js + TypeScript cho **Hub City** và **quần đảo Aurelia** (`46.08 × 46.08 km`, `WORLD_SCALE = 7.68`, **`972.14 km²` đất liền** trải trên **7 khối lục địa/đảo tách biệt bởi biển** và 22 vùng sinh thái `[1]`–`[21]` + `[6b]`).

Dự án đang trong lộ trình **xây dựng lại tầng địa hình và đồ họa từ nền** theo [`docs/REBUILD_BLUEPRINT.md`](docs/REBUILD_BLUEPRINT.md) và [`docs/KE_HOACH_DO_HOA_VA_DIA_DIEM_MOI.md`](docs/KE_HOACH_DO_HOA_VA_DIA_DIEM_MOI.md) — giữ nguyên gameplay, logic thuần TypeScript trong `src/shared/` (không phụ thuộc Three.js/DOM để dùng cho server sau này), Hub City nguyên bản tại `(0, 0)` và toàn bộ hệ thống vùng/công trình/chiến đấu.

## Khởi chạy nhanh

```bash
npm install
npm run dev
```

Mở URL do Vite in ra (mặc định `http://localhost:5173`).

## Chạy như ứng dụng desktop (Tauri)

Yêu cầu một lần (Windows): [Rust](https://rustup.rs/), *Microsoft C++ Build Tools* (workload "Desktop development with C++"); WebView2 đã có sẵn trên Windows 10/11.

```bash
npm install
npm run app:dev     # mở cửa sổ app, tự chạy Vite dev server
npm run app:build   # đóng gói bộ cài .exe (NSIS) trong src-tauri/target/release/bundle/nsis/
```

Lần build Rust đầu tiên mất vài phút. Trên Windows app yêu cầu WebView2 dùng GPU rời (`--force_high_performance_gpu`); đặt biến môi trường `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` để ghi đè.

## Các lệnh chính (`npm run ...`)

| Lệnh | Mô tả |
| --- | --- |
| `npm run dev` | Chạy Vite dev server |
| `npm run build` | Kiểm tra TypeScript (`tsc --noEmit`) và đóng gói production (`vite build`) |
| `npm run preview` | Xem trước bản build production |
| `npm run build:terrain` | Bake dữ liệu địa hình **Option C** (`144` tile `8 m` + `macro` `32 m`) vào `public/data/terrain/` |
| `npm run build:roads` | Tính lại mạng đường bộ nội khối bằng A* (`data/world_roads.json`) |
| `npm run qa:world` | Kiểm tra sai lệch Hub (`0.0000 m`), **đi bộ nội khối (`≤ 46°`) trên từng khối đất liền**, **phủ teleport cho mọi khối đất**, tính hợp lệ của chunk và landmark |
| `npm run qa:worldmap` | Xuất bản đồ địa hình hill-shade (đường dẫn tạm đa nền tảng), diện tích từng vùng, thống kê dốc và tỷ lệ biên giới song song trục (`±5°`) |
| `npm run qa:shots` | Chụp 4 góc máy chuẩn (`S1`, `S1_19`, `S2`, `S3`) bằng Chrome GPU thật, kiểm tra trùng khung hình giữa 2 lượt và ghi đo hiệu năng |
| `npm run qa:spells` | Kiểm tra hệ thống kỹ năng & phép thuật |
| `npm run qa:data` | Kiểm tra tính toàn vẹn dữ liệu game (`data/game_data.json`) |
| `npm run dev:shards` | Chạy server nhiều người chơi trên máy (hai shard), rồi mở `http://localhost:5173/?server=localhost:8080` |
| `npm run qa:server`, `qa:db`, `qa:online`, `qa:world-events`, `qa:shards` | Kiểm tra server; cách triển khai và vận hành ở [`docs/SERVER_RUNBOOK.md`](docs/SERVER_RUNBOOK.md) |
| `npm run export:data` | Xuất `data/city_layout.json`, `data/collision.json`, `data/spawns.json` |
| `npm run import:data` | Nhập dữ liệu Excel (tạo/cập nhật `data/game_data.json`) |

## Điều khiển & Khám phá

- `W A S D`: di chuyển (tự căn hướng camera), `Shift`: chạy nhanh, `Space`: nhảy.
- Kéo chuột phải: xoay camera; cuộn chuột: thu phóng.
- `M`: mở bản đồ thế giới Aurelia (nhấp vào vùng để **dịch chuyển nhanh** — mỗi trong 7 khối đất liền đều có ít nhất 1 điểm teleport).
- `1`–`6`: dùng phép thuật; `I`: túi đồ; `Tab` / `C`: chọn mục tiêu; `H`: bật/tắt bảng Debug & Bookmark QA (`S1`, `S1_19`, `S2`, `S3`).
- Tham số URL cho QA (không ảnh hưởng khi vắng mặt): `?shot=S1&quality=high&freeze=1`.

## Kiến trúc thư mục

```
src/
  shared/        # Logic THUẦN TypeScript (0 import three/DOM, sẵn sàng cho server):
                 #   worldGrid (WORLD_SCALE=7.68, 46.08×46.08 km), worldShapeV2,
                 #   worldTerrainData (8 m tiles + 32 m macro, cấm fallback macro cho gameplay),
                 #   worldTerrain, terrainMath (Hub 0.0000 m + applySites),
                 #   regions, worldSites, worldTowns, worldRoads, collision, combat, spells
  client/
    main.ts      # Khởi tạo Three.js, vòng lặp mô phỏng, HUD, tải tile địa hình quanh camera
    scene/       # Bầu trời, ánh sáng, hậu kỳ, khí quyển (sẽ viết lại ở Pha 2)
    world/       # Địa hình, nước, cây cối, công trình Hub, thị trấn & landmark
    game/        # PlayerController, chiến đấu, NPC, quái vật, túi đồ
    ui/          # WorldMapUI, MiniMap, HUD, DebugPanel
    qa/          # shotBookmarks.ts & perfProbe.ts (độc lập nội bộ renderer)
scripts/         # Công cụ bake địa hình, build đường, đo bản đồ, chụp shot & QA
public/data/
  terrain/       # Dữ liệu địa hình đã bake (manifest.json + macro 32 m + 144 tile 8 m .gz)
docs/            # Tài liệu kiến trúc, kế hoạch, đo hiệu năng, scorecard & ảnh kiểm chứng
```

## Tài liệu quan trọng

- [`docs/WORLD_MAP.md`](docs/WORLD_MAP.md) — Bản đồ 7 khối đất liền, 22 vùng và danh sách teleport.
- [`docs/REBUILD_BLUEPRINT.md`](docs/REBUILD_BLUEPRINT.md) — Kiến trúc xây dựng lại, phân loại module, bảng scale và lộ trình Pha 1–10.
- [`docs/KE_HOACH_DO_HOA_VA_DIA_DIEM_MOI.md`](docs/KE_HOACH_DO_HOA_VA_DIA_DIEM_MOI.md) — Kế hoạch nâng cấp đồ họa, Nghịch Thiên thành và Cung điện đáy biển.
- [`docs/PERF_BASELINE.md`](docs/PERF_BASELINE.md) — Số liệu đo hiệu năng baseline (GPU timer WebGL2) và ngân sách từng tier.
- [`docs/SCORECARD.md`](docs/SCORECARD.md) — Bảng chấm điểm hình ảnh 8 tiêu chí cho `S1`–`S3`.
