# Hub City — Quần đảo Aurelia (Three.js + TypeScript)

Môi trường 3D thế giới mở thời gian thực bằng Three.js + TypeScript cho **Hub City** và **quần đảo Aurelia** (`46.08 × 46.08 km`, `WORLD_SCALE = 7.68`, **`972.14 km²` đất liền** trải trên **7 khối lục địa/đảo tách biệt bởi biển** và 22 vùng sinh thái `[1]`–`[21]` + `[6b]`).

Dự án đang trong lộ trình **xây dựng lại tầng địa hình và đồ họa từ nền** theo [`docs/REBUILD_BLUEPRINT.md`](docs/REBUILD_BLUEPRINT.md) và [`docs/KE_HOACH_DO_HOA_VA_DIA_DIEM_MOI.md`](docs/KE_HOACH_DO_HOA_VA_DIA_DIEM_MOI.md) — giữ nguyên gameplay, logic thuần TypeScript trong `packages/shared/src/` (không phụ thuộc Three.js/DOM để dùng cho server sau này), Hub City nguyên bản tại `(0, 0)` và toàn bộ hệ thống vùng/công trình/chiến đấu.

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
npm run app:build   # đóng gói bộ cài .exe (NSIS) trong apps/client/src-tauri/target/release/bundle/nsis/
```

Lần build Rust đầu tiên mất vài phút. Trên Windows app yêu cầu WebView2 dùng GPU rời (`--force_high_performance_gpu`); đặt biến môi trường `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` để ghi đè.

## Các lệnh chính (`npm run ...`)

| Lệnh | Mô tả |
| --- | --- |
| `npm run dev` | Chạy Vite dev server |
| `npm run build` | Kiểm tra TypeScript (`tsc --noEmit`) và đóng gói production (`vite build`) |
| `npm run preview` | Xem trước bản build production |
| `npm run build:terrain` | Bake dữ liệu địa hình **Option C** (`144` tile `8 m` + `macro` `32 m`) vào `apps/client/public/data/terrain/` |
| `npm run build:creatures` | Dựng mô hình quái (`apps/client/scripts/creatures/`) thành GLB trong `apps/client/public/assets/creatures/`; thêm `-- --draft <id>` để thử nhanh một con |
| `npm run qa:monsters` | Kiểm tra mô hình quái: đủ loài, chiều cao, chân chạm đất, ngân sách vẽ; thêm `-- --shots` để chụp ảnh |
| `npm run build:roads` | Tính lại mạng đường bộ nội khối bằng A* (`data/world_roads.json`) |
| `npm run qa:world` | Kiểm tra sai lệch Hub (`0.0000 m`), **đi bộ nội khối (`≤ 46°`) trên từng khối đất liền**, **phủ teleport cho mọi khối đất**, tính hợp lệ của chunk và landmark |
| `npm run qa:worldmap` | Xuất bản đồ địa hình hill-shade (đường dẫn tạm đa nền tảng), diện tích từng vùng, thống kê dốc và tỷ lệ biên giới song song trục (`±5°`) |
| `npm run qa:shots` | Chụp 4 góc máy chuẩn (`S1`, `S1_19`, `S2`, `S3`) bằng Chrome GPU thật, kiểm tra trùng khung hình giữa 2 lượt và ghi đo hiệu năng |
| `npm run qa:dungeon`, `qa:swim` | Kiểm tra các hầm; bơi lặn và cung điện đáy biển |
| `npm run qa:spells` | Kiểm tra hệ thống kỹ năng & phép thuật |
| `npm run qa:data` | Kiểm tra tính toàn vẹn dữ liệu game (`data/game_data.json`) |
| `npm run dev:shards` | Chạy server nhiều người chơi trên máy (hai shard), rồi mở `http://localhost:5173/?server=localhost:8080` |
| `npm run qa:server`, `qa:db`, `qa:online`, `qa:boss`, `qa:world-events`, `qa:shards` | Kiểm tra server; cách triển khai và vận hành ở [`docs/SERVER_RUNBOOK.md`](docs/SERVER_RUNBOOK.md) |
| `npm run export:data` | Xuất `data/city_layout.json`, `data/collision.json`, `data/spawns.json` |
| `npm run export:unreal`, `export:unity`, `qa:export` | Xuất địa hình, vùng, công trình và dữ liệu thế giới cho UE5 / Unity vào `export/`, rồi kiểm tra; cách nhập ở [`docs/PHASE10_EXPORT.md`](docs/PHASE10_EXPORT.md) |
| `npm run export:excel` | Cập nhật file Excel trong `docs/` theo `data/game_data.json` để xem cho dễ. Game không đọc Excel; muốn đổi số liệu thì sửa `data/game_data.json` rồi chạy lệnh này (`-- --check` để chỉ kiểm tra) |

## Điều khiển & Khám phá

- `W A S D`: di chuyển (tự căn hướng camera), `Shift`: chạy nhanh, `Space`: nhảy.
- Rê chuột: xoay camera; chuột trái: đánh; chuột phải: né; cuộn chuột: thu phóng.
- Dưới nước: bơi theo hướng nhìn, `Space` lên, `C` lặn xuống; chạm Ngọc Hơi Thở để thở được dưới nước.
- `M`: mở bản đồ thế giới Aurelia. Nhấp một vùng để xem thông tin, rồi bấm **Dịch chuyển tới đây** (chỉ khi chơi một mình).
- `Q E R T F`: phép; `B`: sách phép; `I`: túi đồ; `X`: tương tác; `Esc`: menu và cài đặt.
- `F3`: thanh công cụ cho người phát triển (góc chuẩn `S1`, `S1_19`, `S2`, `S3`; `H` mở bảng cấp độ).
- Chi tiết về giao diện: [`docs/GIAO_DIEN.md`](docs/GIAO_DIEN.md).
- Tham số URL cho QA (không ảnh hưởng khi vắng mặt): `?shot=S1&quality=high&freeze=1`.

## Kiến trúc thư mục

```
apps/
  client/            # Phần người chơi chạy: đồ họa, giao diện, app desktop
    index.html, vite.config.ts
    src/
      main.ts        # Khởi tạo Three.js, vòng lặp mô phỏng, HUD, tải tile địa hình quanh camera
      scene/ render/ # Bầu trời, ánh sáng, hậu kỳ, khí quyển
      world/         # Địa hình, nước, cây cối, công trình Hub, thị trấn & landmark
      game/ ui/      # PlayerController, chiến đấu, quái vật, túi đồ, bản đồ, HUD
      net/           # Kết nối tới server
      qa/            # shotBookmarks.ts & perfProbe.ts
    public/          # Texture, mô hình, và dữ liệu địa hình đã bake (public/data, server cũng đọc)
    src-tauri/       # Vỏ app desktop
    scripts/         # Dựng texture/landmark, chụp hình, đo hiệu năng
  server/            # Phần chạy trên máy chủ
    src/             # Vòng lặp game, tài khoản, vật phẩm, PvP, shard; db/ là Postgres và migration
    deploy/          # Docker Compose, Caddy, sao lưu, cập nhật, giám sát
    Dockerfile
    scripts/         # Đóng gói, chạy thử trên máy, kiểm tra và đo tải server
packages/
  shared/            # Luật game, bản đồ và giao thức mà cả hai bên cùng dùng
    src/             # Logic THUẦN TypeScript: không three, không DOM, không node:
    scripts/         # Bake địa hình, nhập dữ liệu game, kiểm tra luật và bản đồ
data/                # Dữ liệu game (JSON)
docs/                # Tài liệu kiến trúc, kế hoạch, đo hiệu năng & ảnh kiểm chứng
```

- **Chạy mọi lệnh `npm run ...` ở thư mục gốc.** Mỗi phần có `package.json` riêng để khai báo thư viện của nó; `npm install` ở gốc cài cho tất cả.
- **Ai được dùng ai:** client và server chỉ dùng `shared`, không dùng lẫn nhau; `shared` không dùng bên nào. `npm run check:server` và CI chặn mọi import sai chiều.
- Trong code, `@shared/...` là `packages/shared/src`, `@client/...` là `apps/client/src`, `@data/...` là `data`.

## Tài liệu quan trọng

- [`docs/WORLD_MAP.md`](docs/WORLD_MAP.md) — Bản đồ 7 khối đất liền, 22 vùng và danh sách teleport.
- [`docs/REBUILD_BLUEPRINT.md`](docs/REBUILD_BLUEPRINT.md) — Kiến trúc xây dựng lại, phân loại module, bảng scale và lộ trình Pha 1–10.
- [`docs/KE_HOACH_DO_HOA_VA_DIA_DIEM_MOI.md`](docs/KE_HOACH_DO_HOA_VA_DIA_DIEM_MOI.md) — Kế hoạch nâng cấp đồ họa, Nghịch Thiên thành và Cung điện đáy biển.
- [`docs/PERF_BASELINE.md`](docs/PERF_BASELINE.md) — Số liệu đo hiệu năng baseline (GPU timer WebGL2) và ngân sách từng tier.
- [`docs/PHASE8_UNDERSEA.md`](docs/PHASE8_UNDERSEA.md) — Luật bơi, cung điện đáy biển và hình ảnh dưới nước.
- [`docs/SCORECARD.md`](docs/SCORECARD.md) — Bảng chấm điểm hình ảnh 8 tiêu chí cho `S1`–`S3`.
