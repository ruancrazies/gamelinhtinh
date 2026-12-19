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

### Phần 7B — Block-out và duyệt tỷ lệ *(rev2 — chờ chủ dự án duyệt trước khi vào 7C)*

| Hạng mục | Mục tiêu |
| :--- | :--- |
| Định hướng & phân tích ảnh mẫu | Phong cách **Gothic trắng–vàng** (ảnh mẫu chính `upf78ydl55l51.jpg`; chỉ tham khảo chi tiết cầu thang lớn/mái vòm vàng từ Anor Londo & Leyndell, không sao chép công trình nhận diện được; bỏ hẳn hướng cung điện phương Đông và đảo tím hoạt hình) |
| Đáy đảo & bất đối xứng | Đáy đá lởm chởm gãy vỉa (flat-shaded), sâu `~250–350 m` xấp xỉ chiều cao thành, gồm `3–5` cụm nhũ đá lớn dài ngắn khác nhau + nhiều nhũ nhỏ; viền không tròn (mỏm nhô, chỗ khuyết, lộ lớp đá); mặt bằng không tròn/không đồng tâm, đá vệ tinh xếp cụm bất đối xứng có hạt giống; giữ 1 trục chính (`cầu → cổng → cầu thang lớn → thánh đường trung tâm`) |
| Khối Gothic & tỷ lệ | Bề rộng `~480 m`, khối Gothic dày đặc dâng dần dạng kim tự tháp về thánh đường trung tâm áp đảo (cao `~1/3` cụm thành, có tháp chuông chính cao vượt mọi thứ); gian chính dài mái dốc, mặt tiền 2 tháp, chóp nhọn mảnh nhiều tầng, trụ chống bay, vòm cửa nhọn, bậc thang lớn; vàng chỉ làm điểm nhấn (`~90%` đá trắng); không trụ tròn đội nón; giảm sân trống; ngân sách block-out `LOD0` cho phép `30–60k` tam giác |
| Ảnh duyệt & đối chiếu | Chụp đủ `9` góc (từ mặt đất ở trung vị & `1500 m`, từ xa `2–6 km`, từ trên đảo) + `1` ảnh mặt đất trùng góc ảnh mẫu chính (`blockout_hero_ref_match.png`), đặt ảnh mẫu và ảnh chụp cạnh nhau trong báo cáo; dừng chờ duyệt trước khi vào 7C |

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

### Phần 7B (rev2) — Phân tích ảnh mẫu & Block-out Gothic trắng–vàng (2026-12-19, chờ duyệt)

#### Phân tích ảnh mẫu (`docs/phase7_reference/`)
- **Định hướng đã chốt:** **Gothic trắng–vàng nguyên bản**, lấy cảm hứng chủ đạo từ [`upf78ydl55l51.jpg`](phase7_reference/upf78ydl55l51.jpg) (tòa thành trắng vút cao trong mây với đáy đá gãy nhọn rủ sâu). Các ảnh `Dark-Souls-3-Anor-Londo-Cropped.avif`, `images (2).jpg`, `Featured-Image-Leyndell-Royal-Capital-Elden-Ring-1536x864.jpg`, `FntiU8nXEAAt5Wq.jpg` chỉ dùng để tham khảo nguyên lý chi tiết (trục cầu thang nghi lễ lớn, trụ chống bay, mái vòm vàng làm điểm nhấn), **không sao chép** bố cục hay kiến trúc nhận diện được của bất kỳ game nào. **Đã loại bỏ hoàn toàn** hướng cung điện mái ngói phương Đông (`tu-dai-co-do-trung-quoc-bac-kinh.jpg.webp`) và đảo bay tím hoạt hình (`Screenshot 2026-12-19 123446.png`).
- **Silhouette:** Dáng **kim tự tháp Gothic bất đối xứng** trên một **mảnh núi bị nhổ bật khỏi mặt đất** (không phải cái đĩa, không tròn đồng tâm). Nửa dưới là khối vách đá phẳng cạnh sắc (flat-shaded) thót mạnh thành **5 cụm rễ núi lớn** có độ dài chênh lệch nhau (`-328 / -276 / -258 / -240 / -212 m`) kèm **44 nhũ đá nhỏ** và **24 mảnh đá vệ tinh** gom theo 4 cụm bất đối xứng có hạt giống. Nửa trên dâng dần dày đặc từ tường thành rìa vách → khu nhà tầng 1 & sân Đông (`+12 m`) → khu tu viện/nhà nguyện tầng 2 (`+22 m`) → cụm **Thánh đường trung tâm** chữ thập (`+46 .. +180 m`) với hai tháp mặt tiền lệch cao (`+246 / +228 m`) và **Tháp Chuông Chính** vươn vút tới **`+348 m`** áp đảo toàn bộ đường chân trời.
- **Tỷ lệ:** Bề rộng thân đảo chính **`~480 m`** (bao toàn cục gồm đá vệ tinh `662 × 647 m`); tổng chiều cao đứng **`676 m`** (`-328 m` rễ núi tới `+348 m` chóp Tháp Chuông Chính — chiều sâu đáy xấp xỉ chiều cao phần thành, tỷ lệ `0,94:1`). Trục nghi lễ giữ hướng nhìn rõ ràng: `Sân Tiền Sảnh Nam (z = +288) → Cầu Đá vòm nhọn → Cổng Chính song tháp (z = +190) → Đại Thang 1→2 (19,5°) → Khải Hoàn Môn vòm nhọn → Đại Thang Thánh Đường 2→3 (21,8°) → Cổng Thánh Đường & Tháp Chuông Chính`.
- **Vật liệu chính (bảng màu rev2; sang 7C thay bằng trim sheet PBR):**
  1. **Đá trắng / đá vôi sáng (`~90%` khối kiến trúc):** toàn bộ thân tường, nhà, trụ chống bay, mặt tiền tháp, gờ vòm nhọn.
  2. **Đá xám lạnh tối hốc sâu & mái đá phiến xám xanh:** ô cửa sổ lancet cao mảnh, hốc cổng, mái dốc chữ A tạo nhịp dọc Gothic tương phản mạnh với đá trắng.
  3. **Vàng ánh kim (chỉ làm điểm nhấn):** đúng `3` mái vòm nhọn (Đông, Tu viện Tây, Hậu cung Bắc), đầu chóp một số tháp chính và sống nóc mái Thánh đường.
  4. **Đá núi xám xanh vỉa tầng góc cạnh:** toàn bộ vách đá rìa đảo, 5 cụm rễ núi, nhũ đá và đá vệ tinh.
- **Chi tiết đặc trưng (7B đã có khối thô; 7C làm chi tiết bề mặt & hiệu ứng):** vòm nhọn thực thông hành, trụ chống bay 2 tầng (`12` cụm dọc thân Thánh đường), cầu nối trên cao giữa các tầng, cụm kim chóp nhọn quanh đỉnh Tháp Chuông; sang 7C bổ sung trim sheet đá/vàng/kim loại, thác nước chảy ngược, vòng rune, xích đá nối vệ tinh, mây đáy đảo, cây cỏ Giai đoạn 4 và bóng đổ mặt đất.

#### Đối chiếu ảnh mẫu chính và ảnh chụp mặt đất góc tương đương (`blockout_hero_ref_match.png`)

| Ảnh mẫu chính (`docs/phase7_reference/upf78ydl55l51.jpg`) | Block-out 7B rev2 từ mặt đất (`docs/phase7_shots/blockout_hero_ref_match.png`, `noon`, cách `2,47 km`, độ cao `1.054 m`) |
| :---: | :---: |
| ![Ảnh mẫu chính Gothic trắng trong mây](phase7_reference/upf78ydl55l51.jpg) | ![Block-out 7B rev2 từ mặt đất góc 3/4](phase7_shots/blockout_hero_ref_match.png) |

#### Kết quả Block-out 7B rev2

| Hạng mục | Kết quả | Đạt? |
| :--- | :--- | :---: |
| Đáy đảo lởm chởm (không đĩa, không đất sét mượt) | Chiều sâu **`-328,0 m`** (xấp xỉ chiều cao thành `+348,0 m`); viền không tròn gồm các mỏm nhô & vịnh đá gãy; vỏ đá **flat-shaded** lộ vỉa tầng + `5` cụm rễ núi tách rõ (`-328 / -276 / -258 / -240 / -212 m`) + `44` nhũ đá phụ + mỏm đá Tiền Sảnh (`-155 m`) | ĐẠT |
| Bất đối xứng & trục nghi lễ | Mặt bằng không tròn, không đồng tâm (Tầng 2 lệch Tây-Bắc, sân trung gian phía Đông `+12 m`); `24` đá vệ tinh sinh bằng `SeededRNG` gom thành `4` cụm kích thước và khoảng cách khác nhau; giữ rõ 1 trục nghi lễ `Cầu → Cổng → Đại Thang → Thánh Đường` | ĐẠT |
| Khối kiến trúc Gothic trắng–vàng | Hoàn toàn **không còn trụ tròn đội nón** hay mái phương Đông; khu dân cư/tu viện/nhà nguyện dày đặc, giảm mạnh sân trống, có cầu nối trên cao giữa các tầng; Thánh đường trung tâm mái dốc `+180 m`, `12` trụ chống bay 2 tầng, `2` tháp mặt tiền bất đối xứng (`+246 / +228 m`), Tháp Chuông Chính **`+348 m`**; vàng chỉ nhấn `3` mái vòm nhọn, đầu chóp và sống mái | ĐẠT |
| Hình học, LOD & draw call (`npm run build:landmarks`) | Gộp theo vật liệu (`6–8` draw call): `LOD0` **`29.727` tris** (`1.264,1 KB`), `LOD1` **`12.079` tris** (`499,0 KB`), `LOD2` **`3.389` tris** (`139,2 KB`); `walk.bin` `273 × 316 @ 2 m` (`yStep = 5,71 mm`); giấy phép tự tạo trong `CREDITS.md` hợp lệ | ĐẠT |
| Đi bộ liền mạch trên các tầng | Kiểm chứng bằng `teleportOnto()` trong Chrome: Tiền Sảnh `0,002 m`, Tầng 1 `+4,468 m`, Tầng 2 `+22,002 m`, Tầng 3 `+30,802 m`; tất cả cầu thang dốc `17,4–21,8°`, vòm Cổng Chính `21 × 30 m` thông hành | ĐẠT |
| Chuyển LOD & Impostor | Kiểm chứng trong Chrome (`lodDistances: [1350, 3000, 4800]`): `291–683 m` (`LOD0`), `1.321–2.466 m` (`LOD1`), `4.048 m` (`LOD2`), `6.046 m` (`imposter`, `2` tris) | ĐẠT |
| Bộ 10 ảnh duyệt (`docs/phase7_shots/`) | Đủ 9 góc cũ (`blockout_ground_median.png`, `blockout_ground_1500m.png`, `blockout_ground_horizon_median.png`, `blockout_ground_horizon_1500m.png`, `blockout_far_2km.png`, `blockout_far_4km.png`, `blockout_far_6km.png`, `blockout_on_island_gate.png`, `blockout_on_island_overview.png`) + ảnh đối chiếu mặt đất **`blockout_hero_ref_match.png`** | CHỜ DUYỆT |
| Hồi quy khi tắt đảo | `enabledByDefault: false` (chỉ bật bằng `?ml=citadel`); không có `?ml=` thì không tải gì; `qa:world`, `qa:spells`, `qa:data`, `npm run build` đạt | ĐẠT |

## Cách hoạt động

### Phần 7B (rev2) — Block-out Nghịch Thiên thành
- **`scripts/lib/citadelBlockout.ts` & `scripts/buildMeshLandmarks.ts`:** generator khối thô Gothic trắng–vàng thuần TypeScript, gộp mesh theo `6` vật liệu chính (`citadel_under_rock`, `citadel_deck_stone`, `citadel_white_stone`, `citadel_recess_stone`, `citadel_slate_roof`, `citadel_gold_accent`) + `2` nhóm vệ tinh (`DECOR_satellites_rock`, `DECOR_satellites_ruin`). Toàn bộ đá đáy đảo, 5 cụm rễ núi, nhũ đá và mảnh vệ tinh dựng bằng `flatQuad` / `flatTri` (không dùng chung đỉnh giữa các mặt) để giữ pháp tuyến phẳng góc cạnh sắc nét. Đáy đá, 4 bậc đi bộ (`0 / +12 / +22 / +46 m`), cầu và đại thang tạo thành thân đặc và lớp đi bộ (`WALK`); kiến trúc phía trên dùng prefix `DECOR_` kết hợp collider hộp (`COL_BOX`) để lối vòm nhọn Cổng Chính thông hành hoàn toàn.
- **`src/shared/meshLandmarkCatalog.ts`:** đăng ký `NGHICH_THIEN_CITADEL` gắn `poseAt: islandPose`, ngưỡng `lodDistances: [1350, 3000, 4800]`, `imposterMaxDistance: 16000`, `imposterTile: 96`, `enabledByDefault: false` (bật tạm bằng `?ml=citadel` để duyệt 7B; bật mặc định ở 7D).
- **`scripts/qaPhase7BlockoutShots.ts`:** tự tìm 3 mốc thời gian thực trên quỹ đạo khô ráo (`1.173 m` trung vị, `1.500 m`, và `~1.054 m` có đường chân trời thoáng hướng 3/4 Đông-Nam cho ảnh đối chiếu `blockout_hero_ref_match.png`), chụp đủ 10 ảnh duyệt vào `docs/phase7_shots/` và kiểm tra đứng trên cả 4 tầng bằng Chrome GPU thật.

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

- Phần 7B (rev2) đã dựng xong block-out Gothic trắng–vàng bất đối xứng và đủ `10` ảnh duyệt (kèm đối chiếu trực diện với ảnh mẫu chính), **đang chờ chủ dự án duyệt hình khối & tỷ lệ** trước khi triển khai 7C (chi tiết module, trim sheet PBR, thác ngược, rune, xích đá, mây đáy, cây cỏ Giai đoạn 4, bóng chiếu) và 7D (bật mặc định, mini-map/bản đồ `M`, bookmark `S2`, đo `qa:perf`).
- Ở `LOD2` block-out hiện báo `minSurfaceGap = 0,04 m` tại vùng giao cắt giữa rìa deck và mép vách đá tầng trên; sang 7C sẽ tối ưu độ tách bề mặt ở `LOD2` (`≥ 2 m`) khi làm mesh chi tiết.
- Chưa có cơ chế gameplay để người chơi tự lên đảo (chỉ có lệnh debug `__HUB_CITY__.island.teleportOnto()`).
- Quái và NPC trên đảo ngoài phạm vi Giai đoạn 7.

---

## Câu hỏi mở cần chủ dự án chốt

1. **Cách lên và xuống đảo:** Cơ chế gameplay chính thức để người chơi di chuyển lên/xuống Nghịch Thiên thành (thang mây, thuyền bay, cổng dịch chuyển, bậc đá trôi, v.v.).
2. **Sát thương rơi từ đảo:** Rơi từ độ cao `900 m` trở lên xuống đất có mất máu hay chết không? *(Tạm thời: rơi và đáp đất bình thường theo vật lý hiện có.)*
3. **Vùng cấm bay / giới hạn vùng bay:** Đảo có cần tránh bay qua vùng nào không (ví dụ Hub City, vùng an toàn), và có giới hạn vùng bay hẹp hơn toàn quần đảo `TERRAIN_BOUNDS` không?
4. **Quái và NPC trên đảo:** Có bố trí quái hay NPC trên Nghịch Thiên thành ở giai đoạn sau không? *(Ngoài phạm vi Giai đoạn 7.)*
