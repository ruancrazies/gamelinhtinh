# Bản đồ Vật liệu Mặt đất PBR theo Vùng — Aurelia (`docs/REGION_MATERIALS.md`)

Tài liệu thiết kế thư viện dùng chung **18 vật liệu mặt đất PBR (CC0 1.0 Poly Haven, nén KTX2 Basis Universal @ `1024×1024`, tổng tải `43.86 MB <= 80 MB`)** và cấu hình phân lớp, quy tắc trộn địa hình, cùng **ngưỡng kiểm thử màu/độ sáng tiền cảnh (`bottom_13pct`)** cho toàn bộ các vùng của Aurelia trong **Phase 3B**.

---

## 0. Kiểm kê Chính xác Số lượng Vùng (`packages/shared/src/regions.ts`)

Tổng số định nghĩa trong `REGIONS`: **22 vùng**:
- **2 vùng tầng ngầm (chưa có bản đồ riêng):** `[3]` Vực Hoàng Hôn, `[16]` Mê Cung Đồng Hoang.
- **20 vùng bề mặt & đáy biển cần phủ PBR:**
  - **Đã chuyển đổi tại Checkpoint (3 vùng):** `[11]` Thảo Nguyên Huyết Nguyệt (3A), `[17]` Băng Nguyên Cực Bắc (3B Checkpoint), `[2]` Rừng Thế Giới Thụ (3B Checkpoint).
  - **Còn lại chưa phủ PBR sau Checkpoint (17 vùng):**
    - **14 vùng đất liền bề mặt:** `[1]`, `[4]`, `[5]`, `[7]`, `[8]`, `[9]`, `[10]`, `[12]`, `[13]`, `[15]`, `[18]`, `[19]`, `[20]`, `[21]`.
    - **1 quần đảo núi lửa (có đất nổi 20.46 km², gắn nhãn `layer: 'sea'` trong `regions.ts`):** `[14]` Quần Đảo Hồng Nguyệt.
    - **2 vùng biển/rạn san hô (chỉ phủ vật liệu đáy biển & bờ đá/cát, không sửa shader nước):** `[6]` Biển Lam Ngọc, `[6b]` Vịnh Đá Ngầm Ca.
  - **Tổng cộng:** `3 + 17 = 20` vùng bề mặt/đáy biển (`+ 2` vùng ngầm = `22`).

> **Nguyên tắc bất biến (Pha 3B):**
> - **Chỉ thay đổi hình ảnh mặt đất:** Không đổi cao độ địa hình, collider, nước, cây cối, chóp đá hay công trình; Hub tại `(0,0)` giữ sai số `0.0000 m` và giữ nguyên lát đá thủ công (`hubMask > 0.01` tắt PBR).
> - **Ngân sách cứng:** KTX2 tải xuống **`<= 80 MB`** (thực tế `43.86 MB`), VRAM High **`<= 600 MB`**, `S1 Medium <= 14 ms` GPU, mọi vùng Medium `>= 60 fps` (`<= 16.7 ms`), High `>= 30 fps` (`<= 33.3 ms`).

---

## 1. Thư viện 18 Vật liệu PBR Dùng chung (`terrain_manifest.json`)

| Layer | Mã nội bộ | Nguồn Poly Haven (CC0 1.0) | Tile (m) | Albedo tuyến tính chuẩn `[R, G, B]` (Luma) | Vai trò chính |
|---:|---|---|---:|---|---|
| **0** | `r11_red_earth` | `red_laterite_soil_stones` | 6.5 | `[0.222, 0.108, 0.078]` (0.130) | Đất đỏ-nâu ấm (`[11]`, nền sa mạc `[19]`, khe cháy `[10]`) |
| **1** | `r11_grey_gravel` | `rocky_gravel` | 3.4 | `[0.194, 0.136, 0.114]` (0.147) | Sỏi xám-nâu phủ sườn dốc, sống đồi & lề đường (`[11]`, `[4]`, `[12]`, `[17]`, `[21]`) |
| **2** | `r11_cliff_rock` | `rock_face_03` | 14.0 | `[0.126, 0.106, 0.108]` (0.111) | Đá vách địa chất triplanar (`[4]`, `[5]`, `[9]`, `[11]`, `[12]`, `[19]`, `[21]`) |
| **3** | `r11_moist_path` | `stony_dirt_path` | 5.0 | `[0.168, 0.102, 0.080]` (0.115) | Đất sỏi nén ẩm ven đường, quanh làng & vùng trũng (`[1]`, `[7]`, `[11]`, `[15]`, `[21]`) |
| **4** | `meadow_grass` | `leafy_grass` | 5.2 | `[0.112, 0.166, 0.066]` (0.147) | Cỏ xanh đồng bằng, trảng nắng rừng & bờ hồ (`[1]`, `[2]`, `[18]`, `[20]`) |
| **5** | `dry_savanna_grass` | `sparse_grass` | 6.0 | `[0.196, 0.172, 0.082]` (0.171) | Cỏ vàng-ôliu ấm nắng (`[1]` đồng lúa/thảo nguyên, `[7]`, `[15]`) |
| **6** | `withered_grass` | `withered_grass` | 5.5 | `[0.198, 0.146, 0.086]` (0.153) | Cỏ khô rơm vàng-nâu cao nguyên gió mạnh (`[7]`, `[9]`, `[12]`, `[21]`) |
| **7** | `forest_floor` | `forest_floor` | 4.8 | `[0.134, 0.126, 0.068]` (0.124) | Mùn rừng ấm, cành mục & rêu dưới tán cây (`[2]`, `[8]`, `[13]`, `[20]`) |
| **8** | `forest_leaves` | `forest_leaves_03` | 4.2 | `[0.168, 0.104, 0.056]` (0.114) | Thảm lá rụng nâu ấm dày dưới cụm cây & lối mòn (`[2]`, `[13]`, `[18]`) |
| **9** | `mossy_rock` | `mossy_rock` | 11.0 | `[0.114, 0.138, 0.084]` (0.129) | Đá & vách đá phủ rêu ẩm (`[2]`, `[6b]`, `[8]`, `[13]`, `[18]`, `[20]`) |
| **10** | `swamp_mud` | `brown_mud_02` | 4.5 | `[0.094, 0.078, 0.054]` (0.080) | Bùn than bùn ướt hơi bóng (`roughness 0.50–0.68`, `[8]`, `[13]`, `[20]`, đáy sâu `[6]`) |
| **11** | `snow_fresh` | `snow_02` | 6.8 | `[0.355, 0.376, 0.408]` (0.374) | Tuyết nén đẳng hướng (không vệt bánh xe, `[17]`, đỉnh cao `[5]`, `[4]`) |
| **12** | `snow_crust` | `snow_04` | 9.0 | `[0.275, 0.305, 0.348]` (0.302) | *(Dự phòng băng tuyết; không dùng diện rộng trên `[17]` để tránh vệt song song)* |
| **13** | `alpine_rock` | `gray_rocks` | 12.0 | `[0.132, 0.144, 0.168]` (0.143) | Đá hoa cương xám-lam nứt băng (`[17]`, `[5]`, `[4]`, `[9]`) |
| **14** | `dark_volcanic_rock` | `dark_rock_02` | 11.0 | `[0.078, 0.072, 0.076]` (0.074) | Đá bazan núi lửa đen xám (`[10]`, `[14]`) |
| **15** | `scorched_ash` | `burned_ground_01` | 6.5 | `[0.104, 0.080, 0.068]` (0.084) | Tro cháy & đất nứt núi lửa (`[10]`, `[14]`) |
| **16** | `red_desert_sand` | `red_sand` | 7.5 | `[0.278, 0.138, 0.076]` (0.164) | Cát đỏ-cam gợn sóng gió sa mạc (`[19]`) |
| **17** | `coast_sand` | `coast_sand_02` | 6.0 | `[0.264, 0.218, 0.148]` (0.223) | Cát bãi biển vàng sáng, bờ hồ & rạn nông (`[15]`, `[6]`, `[6b]`, `[14]`, `[18]`, `[19]`) |

---

## 2. Bảng Quy tắc & Mục tiêu Tiền cảnh (`bottom_13pct`) cho Toàn bộ 20 Vùng Bề mặt / Đáy biển

Mọi mục tiêu dưới đây được chốt **trước khi hiệu chuẩn toàn diện** và được kiểm định tách riêng **PASS/FAIL cho Luma và R/G** ở cả `twilight` và `noon` tại góc máy cao `~2 m` trên mặt đất (riêng `[6]` đo dưới nước tại vị trí `S3` ở `noon` và `twilight`).

| Vùng | Tên vùng & Bản sắc (Mood) | 4 lớp `(L0, L1, L2, L3)` | Quy tắc trộn địa hình (Slope / Altitude / Moisture / Path / Trees / Coast) | Mục tiêu Twilight (`luma` \| `R/G`) | Mục tiêu Noon (`luma` \| `R/G`) |
|---|---|---|---|---|---|
| **`[1]`** | **Đồng Bằng Hoàng Kim** — Đồng cỏ rơm vàng ấm nắng xen đất cát sáng *(Phase 3C: tách khỏi sắc ô-liu để thực sự "Hoàng Kim"; Hub giữ lát đá thủ công)* | `5, 3, 2, 4` | Cỏ rơm vàng ấm nắng (`uRegChar` vàng rơm) chiếm ưu thế trên bình nguyên; đất cát vàng sáng (`L3`) lộ dọc lối mòn/sườn thoải; cỏ xanh nhẹ ven kênh ẩm; đá vách `> 25°`. | `46–64` \| `1.25–1.75` | `112–146` \| `1.12–1.38` |
| **`[2]`** | **Rừng Thế Giới Thụ** — Rừng cổ xanh sâu xen lá rụng nâu ấm dưới tán cây & đá rêu | `7, 4, 9, 8` | **Cỏ xanh (`L4`) ở trảng thoáng**; **mùn (`L7`) & lá rụng nâu ấm (`L8`) dưới cụm cây (`treeDensity`) và dọc đường/làng**; độ ẩm đẩy rêu/mùn; đá rêu (`L9`) lộ sắc nét trên dốc `> 18°–28°`. | `32–48` \| `0.95–1.35` | `70–98` \| `0.72–1.02` |
| **`[4]`** | **Thiết Sơn** — Sườn núi đá sắt & sỏi quặng xám-nâu, đỉnh cao phủ tuyết mỏng | `1, 13, 2, 11` | Sỏi đá vụn ở chân núi; đá hoa cương lộ mạnh theo dốc (`14°..24°`) với ranh giới sắc; đá vách triplanar trên `> 26°`; tuyết chỉ bám cao độ `> 660 m` ở sườn `< 30°`. | `36–54` \| `1.15–1.60` | `78–112` \| `0.98–1.28` |
| **`[5]`** | **Đỉnh Thiên Trụ** — Núi đá xanh lạnh xuyên mây & thung lũng tuyết cao nguyên | `13, 11, 2, 1` | Đá hoa cương xám-lam ở sườn thấp & dốc đứng (`> 26°`, ranh giới sắc vỡ theo nhiễu); tuyết phủ trên cao (`y > 400 m`) tại mặt phẳng/dốc nhẹ; sỏi đá dọc lối mòn. | `44–78` \| `0.90–1.35` | `95–158` \| `0.90–1.15` |
| **`[6]`** | **Biển Lam Ngọc** *(đáy biển S3)* — Cát san hô sáng ở thềm nông, sỏi & bùn ở rãnh sâu *(không sửa nước)* | `17, 1, 9, 10` | Cát san hô sáng ở đáy nông (`y > -28 m`); sỏi đá ở trung tầng (`-28..-65 m`); bùn mịn ở rãnh sâu `< -65 m`; đá rêu ở vách ngầm dốc `> 24°`. | `24–55` \| `0.18–0.55` *(dưới nước)* | `55–88` \| `0.20–0.48` *(dưới nước)* |
| **`[6b]`** | **Vịnh Đá Ngầm Ca** *(đảo đá & thềm nông)* — Rạn đá phủ rêu ẩm xen cát san hô sáng | `9, 17, 13, 10` | Cát san hô quanh mép nước (`y < 6 m`, `slope < 16°`); đá phủ rêu xanh-xám trên mỏm đá ngầm; đá hoa cương xám ở vách dựng `> 26°`. | `34–58` \| `0.95–1.55` | `78–126` \| `0.85–1.25` |
| **`[7]`** | **Thảo Nguyên Hoang Dã** — Cỏ vàng-xanh hoang dã xen mảng đất đỏ-nâu trên sườn dốc *(Phase 3C: tách hẳn với cỏ rơm vàng `[1]`)* | `4, 0, 2, 3` | Cỏ vàng-xanh tươi hơn ở đồng bằng; mảng đất đỏ-nâu (`L0`) lộ rõ trên sườn dốc (`slope > 5°`) và gò khô (`moisture < 0.38`); đường đất sỏi quanh làng. | `38–56` \| `0.95–1.45` | `86–120` \| `0.88–1.16` |
| **`[8]`** | **Đầm Lầy Vảy Xanh** — Bùn than bùn đen ẩm hơi bóng & gò rêu đầm tối *(Phase 4A Stage 2: thảm rêu ô-liu xen vũng than bùn đen bóng)* | `10, 7, 9, 4` | Bùn ướt (`roughness 0.50–0.68`) phủ mạnh ở vùng thấp sát nước & độ ẩm cao (`moisture > 0.40`); gò khô hơn có mùn & cỏ đầm; đá rêu trên bờ dốc `> 22°`. | `24–42` \| `1.10–1.60` | `54–84` \| `0.95–1.30` |
| **`[9]`** | **Vách Gió Hú** — Đá vôi nhạt bị gió bào mòn có tầng địa chất ngang & khóm cỏ khô *(Phase 3C: xóa sắc xám-tím, thêm địa tầng ngang trên mặt dốc)* | `17, 6, 13, 1` | Đá vôi sáng ấm (`uRegChar` kem-be nhạt, không ám tím) xen khóm cỏ khô (`L6`) trên mặt bậc; sườn dốc `> 11°` khắc rõ các dải địa tầng đá trầm tích nằm ngang. | `46–64` \| `1.25–1.75` | `104–138` \| `1.08–1.36` |
| **`[10]`** | **Vùng Đất Cháy** — Tro than gần trung tính, đen xám, xen khe nứt than hồng đỏ-cam mảnh *(Phase 4A vòng 3: bỏ sắc nâu của nền tro, khe nứt mảnh hơn)* | `15, 14, 14, 15` | Tro than đen xám gần trung tính (`roughness 0.94`) trên mặt bằng; mạng khe nứt Voronoi than hồng đỏ-cam mảnh, đứt đoạn; đá bazan đen trên sườn `> 18°`. | `16–32` \| `1.25–1.75` *(mới, xem ghi chú `[10]`)* | `34–64` \| `1.18–1.55` |
| **`[11]`** | **Thảo Nguyên Huyết Nguyệt** — Đất đỏ-nâu ấm phủ sỏi xám-nâu *(Khóa nguyên chuẩn 3A)* | `0, 1, 2, 3` | Đất đỏ ở bình nguyên thấp; sỏi tăng theo độ dốc (`3.5°..21°`), cao độ (`32..140 m`) & đường/làng; đá vách `> 28°..44°`; đất sỏi nén quanh đường/điểm ẩm. | `40–55` \| `2.00–2.30` | `75–100` \| `>= 1.30` |
| **`[12]`** | **Cao Nguyên Đá Vụn** — Sỏi đá vôi sáng màu xám-kem hạt thô *(Phase 3C: nâng độ sáng xám-kem và phóng lớn cỡ hạt sỏi thô `0.52x`)* | `1, 17, 2, 3` | Sỏi đá vôi xám-kem sáng hạt thô (`grainScale = 0.52`) phủ khắp cao nguyên; đá vôi sáng (`L17`) xen trên mặt phẳng; đá vách dựng `> 24°`. | `52–70` \| `1.05–1.45` | `118–152` \| `0.98–1.22` |
| **`[13]`** | **Rừng Sương Mù** — Rừng ẩm lạnh đầy lá mục nâu sẫm, bùn ven suối & đá rêu | `8, 7, 9, 10` | Lá mục dày dưới cụm cây (`treeDensity`) & ven đường; bùn ướt tại kênh suối/độ ẩm cao (`moisture > 0.50`); mùn rêu ở khoảng sáng; đá rêu trên dốc `> 20°`. | `28–46` \| `1.10–1.65` | `64–96` \| `0.95–1.35` |
| **`[14]`** | **Quần Đảo Hồng Nguyệt** — Đảo bazan núi lửa đen viền cát biển vàng ấm | `14, 15, 14, 17` | Dải cát vàng ven biển (`coastFactor > 0.20`, `y < 14 m`, `slope < 20°`); nội địa đảo là tro núi lửa & đá bazan đen trên sườn dốc `> 16°`. | `26–52` \| `1.15–1.75` | `58–112` \| `1.00–1.35` |
| **`[15]`** | **Bờ Đông** — Cát vỏ sò sáng nhất lục địa, dải cát ướt sẫm ven nước & sỏi cuội rải rác *(Phase 3C: sáng rõ hơn mọi vùng nội địa)* | `17, 1, 2, 3` | Cát vỏ sò trắng-kem hạt mịn (`grainScale = 1.45`) sáng rõ trên bãi khô; dải cát ướt sẫm & bóng nhẹ (`roughness 0.28`) sát mép nước (`y < 2.4 m`); sỏi cuội (`L1`) rải cục bộ. | `60–80` \| `1.15–1.60` | `138–178` \| `1.02–1.28` |
| **`[17]`** | **Băng Nguyên Cực Bắc** — Tuyết nén lạnh đẳng hướng & vách đá hoa cương tách sắc | `11, 1, 13, 3` | Tuyết phẳng/dốc nhẹ (`snow_02`); **ranh giới đá/tuyết sắc vỡ theo nhiễu (`25°..30°`)** không nhòe; sỏi băng quanh đường/làng; xói mòn núi từ `y > 35 m`. | `68–95` \| `0.85–1.18` | `135–185` \| `0.90–1.06` |
| **`[18]`** | **Hồ Gương Bạc** — Bờ phù sa/sỏi dẹt xám bạc mát xen đồng cỏ xanh ánh bạc *(Phase 3C: chuyển sang tông xám-bạc mát tách biệt hoàn toàn với `[1]`)* | `1, 4, 9, 13` | Bờ sỏi dẹt/phù sa xám bạc mát (`uRegChar` ánh bạc mát, `grainScale = 1.35`) quanh hồ & vùng thấp; đồng cỏ xanh mát (`L4`) ở khoảng cao hơn; đá rêu trên dốc. | `44–64` \| `0.78–1.18` | `104–142` \| `0.78–1.06` |
| **`[19]`** | **Sa Mạc Cát Đỏ** — Cồn cát đỏ-cam rực nắng gợn gió, nền đất cứng & cát ốc đảo | `16, 0, 2, 17` | Cát đỏ-cam gợn gió phủ cồn cát (`slope 2°..26°`); đất đá đỏ ở thung lũng cứng/lộ đá; cát sáng quanh ốc đảo/độ ẩm cao (`moisture > 0.45`) & đường bờ; đá vách `> 28°`. | `38–58` \| `1.85–2.65` | `90–126` \| `1.45–1.95` |
| **`[20]`** | **Rừng Mưa Lục Bảo** — Thảm cỏ rêu nhiệt đới đậm, mùn dưới tán & bùn ven suối | `4, 7, 9, 10` | Cỏ rừng mưa đậm ở khoảng trống; mùn rêu dưới cụm cây (`treeDensity`); bùn ẩm tại kênh suối & độ ẩm cao (`moisture > 0.52`); đá rêu trên sườn dốc `> 20°`. | `28–46` \| `0.85–1.35` | `64–96` \| `0.72–1.08` |
| **`[21]`** | **Bán Đảo Kiếm Gãy** — Đá xám-nâu phong hóa thô xen thảm cỏ vàng-xanh trong hõm đất *(Phase 3C: đổi từ nền be đều sang đá xám-nâu thô + cỏ trong hõm)* | `2, 5, 13, 3` | Đá xám-nâu hạt thô (`grainScale = 0.58`) lộ trên sống đồi & sườn dốc; thảm cỏ vàng-xanh (`L5`) tụ trong hõm ẩm & khe trũng (`moisture > 0.35`, `slope < 10°`); vách đá `> 24°`. | `32–50` \| `1.05–1.50` | `70–104` \| `0.96–1.24` |

### Ghi chú `[10]` — đổi mục tiêu ở Phase 4A vòng 3 (viết **trước** khi sửa shader và đo)

Đo ở 13 % đáy ảnh, cao `2 m`, High. Mặt tảng đá tiền cảnh không tính vào số liệu "nền tro" và "khe nứt".

| Chỉ số | Trước | Mục tiêu mới | Lý do |
| :--- | :---: | :---: | :--- |
| Nền tro (điểm ảnh không phải khe nứt), noon `R/G` | `1.29` (nâu) | **`1.02–1.18`** (tâm `1.10`) | Người dùng yêu cầu than xám gần trung tính, không phải đất nâu. |
| Diện tích khe nứt + quầng sáng, noon | `~16 %` | **`8–10 %`** | Người dùng yêu cầu khe mảnh hơn. Điểm ảnh khe = `R ≥ 80` và `R/G ≥ 1.6`. |
| Trung bình toàn khung, noon `L*` | `20.9` | `20–28` *(giữ nguyên)* | — |
| Trung bình toàn khung, noon `luma` \| `R/G` | `48.9` \| `1.51` | `34–64` \| `1.18–1.55` *(giữ nguyên)* | — |
| Trung bình toàn khung, twilight `luma` | `30.2` | `16–32` *(giữ nguyên)* | — |
| Trung bình toàn khung, twilight `R/G` | `1.73` | **`1.25–1.75`** *(cũ `1.45–2.05`)* | Mục tiêu cũ chỉ đạt được nhờ nền nâu và khe nứt rộng. Nền trung tính (`~1.1`) cộng `~9 %` khe nứt cho trung bình dự kiến `~1.4`. Khoảng mới **hẹp hơn** khoảng cũ (`0.50` so với `0.60`). |
| `ΔE*ab` nhỏ nhất với 19 vùng còn lại | `12.5` | `≥ 12` *(giữ nguyên)* | Nền trung tính tiến gần `[8]`; màu than hồng phải đỏ hơn để giữ khoảng cách. |

**Kết quả đo sau khi sửa:** nền tro `R/G 1.123` ĐẠT · khe nứt `9.9 %` ĐẠT · noon `L* 20.4`, `luma 48.7`, `R/G 1.285` ĐẠT · twilight `luma 26.7`, `R/G 1.637` ĐẠT · `ΔE*ab` nhỏ nhất **`6.65` với `[8]`, dưới ngưỡng `12`, người dùng đã chấp nhận ngày 2026-12-12 là cặp tương tự thứ 5** (các cặp khác `≥ 14.2`; xem Mục 5 của `REGION_DISTINCTIVENESS.md`).
