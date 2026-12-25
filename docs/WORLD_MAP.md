# Bản đồ quần đảo Aurelia (`WORLD_MAP`)

Bản đồ hình khối đã duyệt từ **Pha 1B (Phương án B — quần đảo phân mảnh)**, chuyển từ lưới `4×5` cũ sang hệ **Voronoi đa tầng hữu cơ + dãy núi spline liên tục + bờ biển fractal + 7 khối lục địa/đảo tách biệt bởi biển**.

## Thông số thế giới hiện tại (đã chốt ở Pha 1B)

- **Tỷ lệ ngang (`WORLD_SCALE`):** `7.68` (`HEIGHT_SCALE = 3.2` giữ nguyên độ cao thực tế cho đỉnh núi tuyết & nhịp cầu).
- **Khung địa hình (`TERRAIN_BOUNDS`):** `46.08 × 46.08 km` (`x ∈ [-18,432 .. +27,648]`, `z ∈ [-23,040 .. +23,040]`, `+X` Đông, `+Z` Nam, `1 đơn vị = 1 m`).
- **Tổng diện tích đất liền khô:** **`972.14 km²`** (gấp `4.75×` bản gốc), chia thành **7 khối đất liền chính** (`≥ 5 km²`) cùng các tiểu đảo phụ và vùng biển sâu/eo biển rộng.
- **Độ phân giải dữ liệu địa hình (Option C):** **`12 × 12 = 144` tile `8 m/pixel`** (`481 × 481` px mỗi tile, phủ `3.84 × 3.84 km`/tile) + **1 bản đồ macro `32 m/pixel`** (`1441 × 1441` px), tổng dung lượng `12.44 MB` nén gzip.
- **Tâm thế giới:** Hub City cố định nguyên kích thước thật tại `(0, 0)` với sai lệch độ cao **`0.0000 m`** (`getHubMask`); mọi pad thị trấn/địa danh (`applySites`) được áp dụng analytic trên lớp lưới baked.
- **Chất lượng hình học biên giới:** Dải trộn biên **`500–800 m`** mỗi phía (world space); tỷ lệ đoạn biên giới song song trục X/Z (`±5°`) = **`11.7%`** (`< 15%`).

## 7 khối lục địa/đảo & danh sách vùng trên từng khối

Quy tắc thông hành mới: **mọi vùng phải đi bộ được (`≤ 46°`) bên trong khối đất liền chứa nó, và mọi khối đất liền chính đều phải có ít nhất một điểm dịch chuyển nhanh (fast-travel teleport) hợp lệ trên đất khô.**

| Khối đất | Diện tích | Đi bộ được (`≤ 46°`) | Tâm khối `(x, z)` | Các vùng nằm trên khối (`≥ 2 km²`) | Điểm dịch chuyển (Teleport) |
| --- | ---: | :---: | :---: | --- | --- |
| **L1 (Hub Mainland)** | `364.1 km²` | `100%` | `(7611, 1768)` | `[1]`, `[4]`, `[5]`, `[10]` *(rìa)*, `[11]`, `[13]`, `[15]`, `[17]` *(rìa)*, `[20]`, `[21]` | `[1]`, `[4]`, `[5]`, `[11]`, `[13]`, `[15]`, `[20]`, `[21]` |
| **L2 (Lục địa Cực Bắc)** | `189.6 km²` | `99%` | `(3174, -18361)` | `[5]` *(rìa)*, `[17]` | `[17]` |
| **L3 (Lục địa Tây)** | `185.2 km²` | `100%` | `(-9060, 1683)` | `[2]`, `[7]` *(rìa)*, `[9]`, `[18]`, `[19]` *(rìa)* | `[2]`, `[3]`, `[9]`, `[18]`, `[6b]` (`[6]` tới giữa biển, cạnh Ngọc Hơi Thở ở Thành San Hô) |
| **L4 (Lục địa Nam)** | `132.7 km²` | `100%` | `(-1871, 14666)` | `[1]` *(rìa)*, `[7]`, `[8]`, `[13]` *(rìa)*, `[19]`, `[20]` *(rìa)* | `[7]`, `[8]`, `[16]`, `[19]` |
| **L5 (Đảo Cao Nguyên Đông Bắc)** | `44.6 km²` | `99%` | `(16154, -5956)` | `[4]` *(rìa)*, `[12]`, `[15]` *(rìa)* | `[12]` |
| **L6 (Đảo Núi Lửa Ashkar)** | `27.2 km²` | `98%` | `(15316, 15822)` | `[10]` | `[10]` |
| **L7 (Đảo chính Hồng Nguyệt)** | `13.9 km²` | `100%` | `(23424, -1732)` | `[14]` *(cùng 4 đảo nhỏ ngoài khơi)* | `[14]` |

- Biển & ngầm: **`[6]` Biển Lam Ngọc** (biển Tây, chứa thềm `site_coral_towers` và rãnh sâu `~97 m` có Cung điện Lam Ngọc tại `(-16100, -180)`), **`[6b]` Vịnh Đá Ngầm Ca** (biển Tây Nam), **`[3]` Vực Hoàng Hôn** (lối hang trên L3), **`[16]` Mê Cung Đồng Hoang** (lối hang trên L4).
- **Nghịch Thiên thành** (Pha 7): vùng trời trống cố định cao độ tuyệt đối **`y = 1,100 m`** tại `(2040, -6000)` trên bầu trời vùng núi Bắc.

## 22 vùng và công trình nhận diện

| ID | Tên vùng | Khối chính | Đặc trưng địa hình | Điểm mốc / thị trấn chính |
| --- | --- | :---: | --- | --- |
| 1 | Đồng Bằng Hoàng Kim | L1 | Đồng bằng trung tâm, bao quanh Hub City | **Hub City**, Valdor, Thánh thành Lumen, Mercato |
| 2 | Rừng Thế Giới Thụ | L3 | Đồi rừng ấm phía Tây eo biển | **Thế Giới Thụ**, Elarion, Làng Tán Lá |
| 3 | Vực Hoàng Hôn | L3 *(hang)* | Lối hang dưới rừng `[2]` | Lối xuống Vực Hoàng Hôn |
| 4 | Thiết Sơn | L1 | Dãy núi thép + thung lũng lò rèn | **Cổng Thiết Sơn**, Khazdur Ngoại thành |
| 5 | Đỉnh Thiên Trụ | L1 | Dãy núi tuyết cao nhất (`~800+ m`) | **Trụ Sấm Thiên Trụ**, Đá Hội Thề |
| 6 | Biển Lam Ngọc | Biển Tây | Thềm san hô nông + rãnh sâu `~97 m` | **Thành San Hô Lam Ngọc**, **Cung điện Lam Ngọc** (đáy biển) |
| 6b | Vịnh Đá Ngầm Ca | Biển Tây Nam | Vịnh đá ngầm sâu dần tự nhiên | **Đá Ngầm Ca** |
| 7 | Thảo Nguyên Hoang Dã | L4 | Thảo nguyên khô & đồi rộng Tây Nam | **Thủ phủ Nanh Vàng**, Làng Thợ Săn |
| 8 | Đầm Lầy Vảy Xanh | L4 | Vùng trũng ẩm, đầm lầy & gò đất nổi | **Đền Vảy Xanh**, Làng Đầm Lầy |
| 9 | Vách Gió Hú | L3 | Cao nguyên đá bậc thang & hẻm gió Tây Bắc | **Tổ Người Chim**, Làng Vách Gió |
| 10 | Vùng Đất Cháy | L6 | Đảo núi lửa tách biệt + miệng caldera | **Thành Ashkar**, Thị trấn Tro Đen |
| 11 | Thảo Nguyên Huyết Nguyệt | L1 | Thảo nguyên đỏ rộng có 2 lớp núi nền (`S1`) | **Doanh trại Huyết Nguyệt**, Trại Chiến Mã, Làng Thảo Nguyên Đỏ |
| 12 | Cao Nguyên Đá Vụn | L5 | Đảo cao nguyên đá bậc thang Đông Bắc | **Hang Ogre**, Làng mỏ Đá Vụn |
| 13 | Rừng Sương Mù | L1 | Rừng ẩm phía Đông Nam có suối Troll | **Cầu Troll** (`bridge_troll_1`, `bridge_troll_2`), Làng Sương Mù |
| 14 | Quần Đảo Hồng Nguyệt | L7 | Cụm 5 đảo núi lửa ngoài khơi phía Đông | **Đền Hồng Nguyệt**, Làng Võ Sĩ Oni |
| 15 | Bờ Đông | L1 | Vịnh cát sâu hướng Đông & bãi cảng | **Cảng Bờ Đông** + cầu tàu, Thị trấn Bờ Đông |
| 16 | Mê Cung Đồng Hoang | L4 *(hang)* | Lối hang phía Nam `[7]` | Lối xuống Mê Cung Đồng Hoang |
| 17 | Băng Nguyên Cực Bắc | L2 | Lục địa băng nguyên tách biệt qua eo biển Bắc | **Trại Băng Hà**, Làng Băng Hà |
| 18 | Hồ Gương Bạc | L3 | Lòng chảo hồ sâu karst & đảo đền giữa hồ | **Tháp Hồ Gương Bạc**, Thị trấn Gương Bạc, Làng Hồ Bạc |
| 19 | Sa Mạc Cát Đỏ | L4 | Hoang mạc cồn cát & bàn thạch đỏ phía Nam | **Kim Tự Tháp Cát Đỏ**, Ốc đảo Nanh Vàng, Trạm Cát Đỏ |
| 20 | Rừng Mưa Lục Bảo | L1 | Rừng mưa dày phía Đông Nam | **Làng Cây Lục Bảo**, Làng Lục Bảo |
| 21 | Bán Đảo Kiếm Gãy | L1 | Bán đảo sườn đá vươn ra biển Đông Nam | **Thanh Kiếm Gãy**, Pháo đài Kiếm Gãy, Làng Mỏ Biên Giới |

## Cách dựng lại và kiểm tra bản đồ

```bash
npm run build:terrain          # Bake 144 tile (8 m) + macro (32 m) vào apps/client/public/data/terrain/
npm run build:roads            # Nối lại mạng đường bộ nội khối bằng A*
npm run qa:world               # Kiểm tra Hub 0.0000 m, 7 khối đất liền, đi bộ nội khối, teleport, chunk & landmark
npm run qa:worldmap            # Xuất bản đồ hill-shade + đo diện tích từng vùng + tỷ lệ biên song song trục (±5°)
```

Ảnh của các pha cũ đã xóa ngày 2026-12-14; chạy lại lệnh trên để xuất bản đồ mới.
