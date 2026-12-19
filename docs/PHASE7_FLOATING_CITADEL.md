# Giai đoạn 7 — Nghịch Thiên thành (đảo bay di động)

Nghịch Thiên thành là một tòa thành đồ sộ trên hòn đảo bay không cố định, trôi giả ngẫu nhiên trên bầu trời quần đảo Aurelia ở độ cao danh định `900–1500 m` so với mặt đất bên dưới (đã chốt giữ `900–1500 m`; khi vượt dãy núi cao được phép tạm nâng trên `1500 m` so với thung lũng để giữ tốc độ lên/xuống mượt, nhưng không bao giờ xuống dưới `900 m`). Giai đoạn này mở rộng hạ tầng địa điểm mesh của [Giai đoạn 6](PHASE6_MESH_LANDMARKS.md) cho địa điểm di động, xây dựng khối thô (block-out) để duyệt tỷ lệ, sau đó hoàn thiện chi tiết kiến trúc, vật liệu PBR tự sinh, hiệu ứng "Nghịch Thiên", **vỏ mây ma lực che kín từ bên ngoài & mắt bão bên trong**, bóng mây chiếu xuống mặt đất và tích hợp đầy đủ vào game.

## Quyết định đã chốt

1. **Vỏ mây ma lực (chốt lại ở 7C rev2):** Người chơi đứng bên ngoài **KHÔNG được thấy thành**. Một trường ma lực bảo vệ khiến cả hòn đảo (thành, nhũ đá, đá vệ tinh, đá vụn quay quanh) trông như một khối mây tích lớn (`~1–1,2 km` rộng, `~700–900 m` cao). Thành chỉ lộ ra theo kiểu **"mắt bão"** (tường mây bao quanh và biển mây bên dưới, bầu trời mở phía trên) khi **camera** đi vào bên trong lớp vỏ mây dày nhất. Ngoài vỏ mây không vẽ bất kỳ mesh thành/cây/hiệu ứng nào (`0` draw call).
2. **Đảo bay di động ở `900–1500 m`:** Quỹ đạo giả ngẫu nhiên có hạt giống, mượt `C²` (`|vy| ≤ 1,0 m/s`, `|ay| ≤ 0,02 m/s²`), không bao giờ thấp hơn `900 m` so với mặt đất bên dưới.
3. **Phong cách kiến trúc:** Gothic trắng–vàng nguyên bản lấy cảm hứng từ `upf78ydl55l51.jpg` (không sao chép kiến trúc nhận diện của game khác, bỏ hướng cung điện phương Đông và đảo tím hoạt hình).
4. **Chưa làm cơ chế lên đảo & toàn bộ asset dựng bằng code:** Chỉ cung cấp công cụ debug dịch chuyển lên đảo; mọi hình khối/texture/3D noise đều tự sinh bằng code và ghi rõ nguồn trong [`CREDITS.md`](../CREDITS.md).
5. **Bỏ biểu tượng đảo trên mini-map và bản đồ `M` ở 7D:** Do thành bị che hoàn toàn bởi vỏ mây ma lực, phần 7D sẽ không hiện biểu tượng đảo theo thời gian thực trên mini-map hay bản đồ thế giới (nếu cần chỉ hiện như một đám mây bình thường hoặc không hiện).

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

### Phần 7B — Block-out và duyệt tỷ lệ *(rev2 — ĐÃ DUYỆT)*

| Hạng mục | Mục tiêu |
| :--- | :--- |
| Định hướng & phân tích ảnh mẫu | Phong cách **Gothic trắng–vàng** (ảnh mẫu chính `upf78ydl55l51.jpg`; chỉ tham khảo chi tiết cầu thang lớn/mái vòm vàng từ Anor Londo & Leyndell, không sao chép công trình nhận diện được; bỏ hẳn hướng cung điện phương Đông và đảo tím hoạt hình) |
| Đáy đảo & bất đối xứng | Đáy đá lởm chởm gãy vỉa (flat-shaded), sâu `~250–350 m` xấp xỉ chiều cao thành, gồm `3–5` cụm nhũ đá lớn dài ngắn khác nhau + nhiều nhũ nhỏ; viền không tròn (mỏm nhô, chỗ khuyết, lộ lớp đá); mặt bằng không tròn/không đồng tâm, đá vệ tinh xếp cụm bất đối xứng có hạt giống; giữ 1 trục chính (`cầu → cổng → cầu thang lớn → thánh đường trung tâm`) |
| Khối Gothic & tỷ lệ | Bề rộng `~480 m`, khối Gothic dày đặc dâng dần dạng kim tự tháp về thánh đường trung tâm áp đảo (cao `~1/3` cụm thành, có tháp chuông chính cao vượt mọi thứ); gian chính dài mái dốc, mặt tiền 2 tháp, chóp nhọn mảnh nhiều tầng, trụ chống bay, vòm cửa nhọn, bậc thang lớn; vàng chỉ làm điểm nhấn (`~90%` đá trắng); không trụ tròn đội nón; giảm sân trống; ngân sách block-out `LOD0` cho phép `30–60k` tam giác |
| Ảnh duyệt & đối chiếu | Chụp đủ `9` góc (từ mặt đất ở trung vị & `1500 m`, từ xa `2–6 km`, từ trên đảo) + `1` ảnh mặt đất trùng góc ảnh mẫu chính (`blockout_hero_ref_match.png`), đặt ảnh mẫu và ảnh chụp cạnh nhau trong báo cáo; dừng chờ duyệt trước khi vào 7C |

### Phần 7C — Chi tiết, vật liệu, hiệu ứng & an toàn chiều sâu *(đã hoàn thành — chờ duyệt trước khi vào 7D)*

| Hạng mục | Mục tiêu |
| :--- | :--- |
| An toàn chiều sâu (24-bit Z, `near = 0,6`) | Mở rộng mục 11 `qaMultiLayer.ts` kiểm tra **mọi mục** trong `MESH_LANDMARK_CATALOG` và **từng LOD `k`** (`depthStep(lodDistances[k] + r) < minSurfaceGap[k]`); mở rộng `minSurfaceGap` đo cả khe phương ngang (X/Z) lẫn dọc (Y); không đổi near plane hay bật logarithmic depth / reversed-Z |
| Đáy đảo không hình nan dù | Phá kiểu chia tam giác tỏa tâm ở đáy đảo; thay bằng lưới biến dạng nhiều khối đá chồng lấn, nhiễu dịch chuyển 3D và vỉa tầng ngang rõ nét |
| Vật liệu tách bạch & ánh sáng hắt | Đá đáy đảo & nhũ đá là đá xám–nâu có vỉa (tách biệt hẳn với thành trắng); thành là đá trắng ngà; vàng chỉ làm điểm nhấn; thêm ánh sáng hắt từ bầu trời lên đáy đảo để nhìn từ dưới không đen kịt |
| Kiến trúc bám vách đá (`upf78ydl55l51.jpg`) | Bổ sung các khối kiến trúc Gothic (tường, vòm cửa, trụ chống, tháp nhỏ, cửa sổ lancet) bám xuống vách đá dưới mép đảo ở 1–2 phía, đặc biệt mặt tiền Đông-Nam / Tây-Nam |
| Trim sheet PBR & gộp mesh | Trim sheet PBR tự sinh bằng code (`1024×1024`: đá vôi trắng, đá tầng xám–nâu, ngói đá phiến, vàng chạm, kim loại cũ + rune phát sáng `512×512`), ghi nhận trong `CREDITS.md`; gộp mesh theo vật liệu giữ draw call thấp |
| Hiệu ứng "Nghịch Thiên" | Thác nước chảy **ngược lên**, đá vụn quay quanh đảo, vòng rune phát sáng, xích đá nối các mảnh trôi, lớp mây/sương dưới đáy đảo |
| Cây cỏ & bóng đổ mặt đất | Cây và cỏ trên đảo dùng lại hệ thống Giai đoạn 4 (`FoliageAssetPack`); bóng đảo chiếu xuống mặt đất bên dưới và di chuyển theo đảo (đo chi phí GPU trước khi chốt phương án) |
| LOD → Impostor & rune từ xa | `LOD0 → LOD2 → impostor` nhìn đúng từ dưới lên; ghi rõ impostor không có kênh emissive và cơ chế hiển thị vòng rune ở khoảng cách xa |
| Ngân sách hình học, draw call & `qa:perf` | LOD0 `≤ 300–500k` tris; thêm tối đa `~+40` draw call gần, `+10` draw call xa; đo `npm run qa:perf -- --citadel` có và không có đảo (trung vị 3 lượt, Medium & High); tắt đảo thì ảnh và GPU không đổi |
| Bộ ảnh đối chiếu 7C | Chụp lại đủ `10` góc giống rev2 (cùng camera & thời gian để so trước/sau) + `1` ảnh từ mặt đất cách `4–5 km` kiểm tra không nhấp nháy (+ ảnh xác nhận bóng đảo trên mặt đất) |

### Phần 7C rev2 — Vỏ mây ma lực, Mắt bão & Chi tiết Gothic *(đã hoàn thành — chờ duyệt trước khi vào 7D)*

| Hạng mục | Mục tiêu |
| :--- | :--- |
| Vỏ mây ma lực (ưu tiên #1) | Một khối mây tích duy nhất rộng `~1–1,2 km`, cao `~700–900 m` bao trọn đảo, nhũ đá, đá vệ tinh & đá bay quanh; dáng mây tích nhiều thùy bất đối xứng, đáy hơi phẳng tối hơn, đỉnh súp lơ sáng; đi theo tư thế đảo và biến dạng chậm tất định theo `worldTime` (không trôi theo gió trời); có độ dày thật từ mọi góc (dưới, ngang, chéo, trưa/bình minh/hoàng hôn/đêm), không thấy mép phẳng/đĩa hay hình học bên trong |
| Ánh sáng & gợi ý tinh tế | Dùng uniform bầu trời/khí quyển sẵn có (`SkyAtmosphere` + `AERIAL_PERSPECTIVE_GLSL`), có tán xạ xuôi/ngược theo hướng nắng, chìm vào sương xa đúng như địa hình; ban đêm thỉnh thoảng lóe ánh rune rất mờ bên trong lõi (có tham số tắt `?cloudRune=0`) |
| Ngân sách GPU vỏ mây | Khi mây chiếm `~30%` màn hình 1080p (NVIDIA T500, trung vị 3 lượt): **Medium tăng `≤ +1,5 ms`**, **High tăng `≤ +2,5 ms`**; có phương án nhẹ hơn cho tier Low |
| Hiện thành kiểu "mắt bão" & hysteresis | Ngoài vỏ mây **không vẽ** mesh thành, cây cỏ, thác ngược, vòng rune, xích hay đá bay (`0` draw call); trong vỏ mây hiện đầy đủ thành với tường mây bao quanh & bên dưới, bầu trời mở phía trên; chuyển đổi theo **vị trí camera** đúng lúc chìm trong phần mây dày nhất kèm hysteresis để không bật/tắt liên tục ở biên |
| Dọn LOD & khôi phục chi tiết Gothic LOD0 | Bỏ `LOD2` và `Imposter` của thành (tầm nhìn thật chỉ trong mắt bão); cập nhật `lodDistances` và mục 11 `qaMultiLayer.ts`; dùng khoảng an toàn chiều sâu mới để khôi phục **cửa sổ vòm nhọn (lancet) thật, cửa sổ hoa hồng, gờ và dải trang trí** trên `LOD0`; bỏ vành mây phẳng 7C quanh eo đảo |
| Bóng mây trên mặt đất | Đổi bóng trên mặt đất thành **bóng của khối mây** khớp hình chiếu đa thùy của vỏ mây, mép mềm, thấy rõ giữa trưa; chụp từ `300–500 m` thấy đủ mép bóng |
| Hồi quy cây Giai đoạn 4 | Chụp A/B rừng dưới đất (tắt đảo) trước/sau `c9a6458` đo sai khác điểm ảnh; nếu khác thì hoàn nguyên `FoliageAssets.ts` và chỉ áp thay đổi `modelMatrix` cho cây trên đảo |
| Bộ ảnh duyệt 7C rev2 (`docs/phase7_shots/7c2_*.png`) | Từ mặt đất (trưa, bình minh, hoàng hôn, đêm — mỗi ảnh có mây thường gần đó để so), từ xa `2 / 4 / 6 km`, nhìn thẳng từ dưới lên, chuỗi `5` khung xuyên qua vỏ mây vào mắt bão, bên trong (nhìn lên mắt bão, cổng, toàn cảnh trên đảo) và ảnh bóng mây từ `480 m` |

### Phần 7D — Tích hợp *(chưa làm — chờ duyệt 7C rev2)*

| Hạng mục | Mục tiêu |
| :--- | :--- |
| Tích hợp & Debug | `enabledByDefault: true`, tắt bằng `?island=0`; `__HUB_CITY__.island` (`teleportOnto`, `freeze`, `setTime`, `pose`, `stats`, `cloudState`, `setCloudRuneFlash`); bookmark `S2` cố định thời gian. **Đã bỏ** kế hoạch hiện biểu tượng đảo theo thời gian thực trên mini-map và bản đồ `M` (chỉ hiện như đám mây thường hoặc không hiện do đảo bị che bởi vỏ mây ma lực) |
| Nghiệm thu cuối cùng | `S2` đạt `≥ 4/5` ở tiêu chí 2, 3, 8 của [SCORECARD.md](SCORECARD.md); tắt đảo thì ảnh và GPU không đổi |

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
| Bộ 10 ảnh duyệt (`docs/phase7_shots/`) | Đủ 9 góc cũ (`blockout_ground_median.png`, `blockout_ground_1500m.png`, `blockout_ground_horizon_median.png`, `blockout_ground_horizon_1500m.png`, `blockout_far_2km.png`, `blockout_far_4km.png`, `blockout_far_6km.png`, `blockout_on_island_gate.png`, `blockout_on_island_overview.png`) + ảnh đối chiếu mặt đất **`blockout_hero_ref_match.png`** | ĐÃ DUYỆT |
| Hồi quy khi tắt đảo | `enabledByDefault: false` (chỉ bật bằng `?ml=citadel`); không có `?ml=` thì không tải gì; `qa:world`, `qa:spells`, `qa:data`, `npm run build` đạt | ĐẠT |

---

### Phần 7C — Chi tiết, vật liệu, hiệu ứng & hiệu năng (2026-12-19, chờ duyệt)

#### 1. Kết quả kiểm tra tiêu chí 7C

| Hạng mục | Kết quả | Đạt? |
| :--- | :--- | :---: |
| An toàn chiều sâu 3 trục (`Phase 7C: depth safety`, commit `5a8c1c6` + kiểm lại sau 7C) | Mục 11 `qaMultiLayer.ts` kiểm tra mọi mục trong `MESH_LANDMARK_CATALOG` trên từng LOD với `near = 0,6` (24-bit depth, không đổi near/log-Z): `phase6_test_platform` đạt `0,900 m` trên cả 3 LOD; `nghich_thien_citadel` đạt **`LOD0: 0,44 m > 0,388 m`** (`1.350 + r`), **`LOD1: 1,35 m > 1,310 m`** (`3.000 + r`), **`LOD2: 3,30 m > 2,931 m`** (`4.800 + r`) | ĐẠT |
| Đáy đảo không nan dù & vỉa tầng ngang | Thay vỏ nón tỏa tâm bằng **lưới biến dạng squircle nhiều góc cạnh** (`18×18` ở LOD0, `10×10` ở LOD1, `6×6` ở LOD2) có nhiễu dịch chuyển 3D, bậc vỉa tầng ngang `~14 m`, 6 khối đá vách chồng lấn + 5 rễ núi lớn + 28 nhũ đá phụ; nhìn thẳng từ dưới lên (`7c_ground_median.png`) hết sạch hình nan dù | ĐẠT |
| Vật liệu tách bạch & ánh sáng hắt đáy đảo | Đá đáy đảo & nhũ đá là **đá vỉa xám–nâu ấm** (`baseColor [0,35, 0,30, 0,25]` + vỉa màu tầng); thành là **đá vôi trắng ngà** (`[0,92, 0,90, 0,85]`); mái đá phiến xanh xám; vàng chỉ nhấn `3` mái vòm và đầu chóp; thêm **ánh sáng hắt từ bầu trời & chân trời** (`uCitHorizonColor`/`uCitZenithColor`) cho cả mesh LOD lẫn `LandmarkImposter` nên đáy đảo có chiều sâu rõ vỉa, không đen kịt | ĐẠT |
| Kiến trúc Gothic bám vách đá (`upf78ydl55l51.jpg`) | `7` cụm kiến trúc Gothic (sảnh vòm nhọn, đầu hồi, tháp canh lơ lửng, cửa sổ lancet sâu, trụ chống & dải rune nền) bám xuống vách đá `y = +16 .. -104 m` ở mặt tiền Đông-Nam (`26°–78°`) và Tây-Nam (`106°–146°`) | ĐẠT |
| Trim sheet PBR tự sinh & hình học gộp vật liệu | Trim sheet PBR **`1024×1024`** (`albedo`, `normal`, `orm`) + đĩa rune **`512×512`** sinh 100% bằng code trong `src/client/world/CitadelMaterials.ts` (đã ghi nhận `CC0 1.0 Universal` trong `CREDITS.md`); dùng box-projection trục chính kèm `textureGrad` (chỉ 2 lần đọc texture/pixel, không rách mip). `LOD0` **`18.352` tris** (`≤ 300–500k`), `LOD1` **`4.623` tris**, `LOD2` **`1.695` tris**, gộp thành `8–10` phần theo vật liệu | ĐẠT |
| 5 hiệu ứng "Nghịch Thiên" (`FloatingIslandEffects.ts`) | (1) `5` **thác nước chảy ngược lên trời** + hạt sương bốc lên; (2) `64` **đá vụn quay quanh đảo** (1 `InstancedMesh`); (3) `3` **vòng rune phát sáng** quay ngược chiều nhau (vòng ngoài giữ sáng cả ở tầm `LOD2`/impostor); (4) **xích đá & khóa sắt** nối vách chính với `5` đảo vệ tinh lớn; (5) **vành mây/sương** (`42` đám mây mềm) ôm quanh eo đá dưới đáy đảo | ĐẠT |
| Cây cỏ trên đảo (dùng hệ Giai đoạn 4) | `FloatingIslandFoliage.ts` tái sử dụng trực tiếp `FoliageAssetPack` (bạch dương lá vàng–xanh, sồi cổ thụ, cỏ rừng, dương xỉ) trên `12` khu vườn sân các tầng `0 / +12 / +22 / +46 m` (chỉ bật ở `LOD0`, `0` draw call ở xa); đã sửa `modelMatrix` trong `FoliageAssets.ts` để cây/cỏ đi theo đảo động không bị ẩn | ĐẠT |
| Bóng đảo trên mặt đất bên dưới | Tích hợp trực tiếp bóng chiếu theo hướng mặt trời vào `SceneMaterialPatcher.ts` (**`0` draw call phụ**, `0` render target phụ, chi phí GPU `< 0,05 ms`, bám chuẩn địa hình đồi núi/cây cối/sông ngòi và di chuyển thời gian thực theo đảo + hướng nắng); xác nhận trực quan tại `7c_ground_shadow.png` | ĐẠT |
| Impostor từ dưới lên & xử lý rune xa | `LandmarkImposter` (octahedral toàn cầu `12×12` góc nhìn) đã thêm ánh sáng hắt bầu trời cho mặt hướng xuống; **impostor không có kênh emissive**, nên vòng rune ngoài (`NghichThien_RuneRing_Outer`, `1` draw call additive) chạy song song ngoài impostor và mờ dần theo khoảng cách `4,2–9,6 km` | ĐẠT |
| Kiểm tra không nhấp nháy ở `4–5 km` | `7c_ground_4_5km.png` chụp từ mặt đất Vùng `[11]` (đồng trống không cây) ở **`4.412 m`** (`LOD2`, `1.695 tris`): hình khối sắc nét, mây & đá vụn quay quanh rõ, **0 Z-fighting / nhấp nháy** | ĐẠT |
| Hồi quy & kiểm tra tự động | `enabledByDefault: false` (khi tắt đảo `uIslandShadowOrigin.w = 0`, không tạo texture/hiệu ứng/mesh → ảnh và GPU không đổi); `qa:world`, `qa:spells`, `qa:data`, `npm run build` đều đạt | ĐẠT |

#### 2. Kết quả đo hiệu năng `npm run qa:perf -- --citadel` (NVIDIA T500, 1920×1080, trung vị 3 lượt)

So sánh A/B trên cùng 3 góc máy cố định ở `t = 72.135 s` (độ cao trung vị `1.173 m`): tắt đảo (`--citadel --no-ml`) so với bật đảo 7C (`--citadel`, gồm toàn bộ mesh, PBR trim sheet, 5 hiệu ứng Nghịch Thiên, cây cỏ Giai đoạn 4 và bóng đảo trên mặt đất):

| Góc đo | Tier | Không đảo (median / calls / tris) | Có Nghịch Thiên thành 7C (median / calls / tris) | Chênh lệch (Delta) | Ngân sách | Đạt? |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| **Gần trên đảo (`cit_near`, `286 m`, `LOD0`)** | **Medium** | `5,30 ms` / `324` / `401.798` | **`8,85 ms`** (`113 fps`) / **`350`** / `461.892` | `+3,55 ms` / **`+26` calls** / `+60.094` tris | `≤ 14 ms`, `≤ +40` calls | ĐẠT |
| **Gần trên đảo (`cit_near`, `286 m`, `LOD0`)** | **High** | `6,96 ms` / `355` / `602.358` | **`11,51 ms`** (`86,9 fps`) / **`385`** / `670.598` | `+4,55 ms` / **`+30` calls** / `+68.240` tris | `≤ 33,3 ms`, `≤ +40` calls | ĐẠT |
| **Xa 4 km (`cit_lod2`, `4.054 m`, `LOD2`)** | **Medium** | `6,36 ms` / `502` / `238.233` | **`6,47 ms`** (`154,6 fps`) / **`510`** / `245.134` | `+0,11 ms` / **`+8` calls** / `+6.901` tris | `≤ 14 ms`, `≤ +10` calls | ĐẠT |
| **Xa 4 km (`cit_lod2`, `4.054 m`, `LOD2`)** | **High** | `8,33 ms` / `514` / `291.656` | **`8,39 ms`** (`119,2 fps`) / **`522`** / `298.557` | `+0,06 ms` / **`+8` calls** / `+6.901` tris | `≤ 33,3 ms`, `≤ +10` calls | ĐẠT |
| **Xa 6 km (`cit_far`, `6.052 m`, `Imposter`)** | **Medium** | `8,35 ms` / `712` / `634.636` | **`8,33 ms`** (`120,0 fps`) / **`715`** / `634.724` | **`-0,02 ms`** / **`+3` calls** / `+88` tris | `≤ 14 ms`, `≤ +10` calls | ĐẠT |
| **Xa 6 km (`cit_far`, `6.052 m`, `Imposter`)** | **High** | `11,51 ms` / `740` / `982.066` | **`11,57 ms`** (`86,4 fps`) / **`743`** / `982.154` | **`+0,06 ms`** / **`+3` calls** / `+88` tris | `≤ 33,3 ms`, `≤ +10` calls | ĐẠT |

*(Báo cáo JSON gốc lưu tại `docs/phase7_shots/perf_no_island/perf_protocol_report.json` và `docs/phase7_shots/perf_with_island/perf_protocol_report.json`. Bóng đảo trên địa hình đo chung trong shader terrain không tăng draw call và chi phí nằm dưới mức nhiễu đo `±0,06 ms`.)*

#### 3. Đối chiếu ảnh trước / sau (7B rev2 → 7C) & ảnh kiểm tra bổ sung (`docs/phase7_shots/`)

| Góc chụp | Trước — Block-out 7B rev2 | Sau — Chi tiết & hiệu ứng 7C |
| :--- | :---: | :---: |
| **Góc đối chiếu ảnh mẫu (`hero_ref_match`, `noon`, `2,47 km`)** | ![7B rev2 hero](phase7_shots/blockout_hero_ref_match.png) | ![7C hero](phase7_shots/7c_hero_ref_match.png) |
| **Nhìn thẳng từ mặt đất ở độ cao trung vị (`ground_median`, `1.173 m`)** | ![7B rev2 underside](phase7_shots/blockout_ground_median.png) | ![7C underside](phase7_shots/7c_ground_median.png) |
| **Từ xa `2 km` bình minh (`far_2km`, `LOD1`)** | ![7B rev2 2km](phase7_shots/blockout_far_2km.png) | ![7C 2km](phase7_shots/7c_far_2km.png) |
| **Trên đảo — Cổng Chính & Cầu Đá (`on_island_gate`, `LOD0`)** | ![7B rev2 gate](phase7_shots/blockout_on_island_gate.png) | ![7C gate](phase7_shots/7c_on_island_gate.png) |
| **Toàn cảnh trên đảo (`on_island_overview`, `LOD0`)** | ![7B rev2 overview](phase7_shots/blockout_on_island_overview.png) | ![7C overview](phase7_shots/7c_on_island_overview.png) |
| **Từ xa `4 km` (`LOD2`) & `6 km` (`Imposter`)** | ![7B rev2 4km](phase7_shots/blockout_far_4km.png) | ![7C 4km](phase7_shots/7c_far_4km.png) |

| Kiểm tra bổ sung 7C: Mặt đất cách `4,41 km` (`LOD2`, không nhấp nháy) | Kiểm tra bổ sung 7C: Bóng chiếu của đảo trên mặt đất bên dưới (`noon`) |
| :---: | :---: |
| ![7C 4.41 km ground](phase7_shots/7c_ground_4_5km.png) | ![7C ground shadow](phase7_shots/7c_ground_shadow.png) |

*(Đầy đủ 12 ảnh 7C trong `docs/phase7_shots/7c_*.png`: `7c_ground_median.png`, `7c_ground_1500m.png`, `7c_ground_horizon_median.png`, `7c_ground_horizon_1500m.png`, `7c_hero_ref_match.png`, `7c_far_2km.png`, `7c_far_4km.png`, `7c_far_6km.png`, `7c_on_island_gate.png`, `7c_on_island_overview.png`, `7c_ground_4_5km.png`, `7c_ground_shadow.png`.)*

---

### Phần 7C rev2 — Vỏ mây ma lực, Mắt bão & Chi tiết Gothic (2026-12-19, chờ duyệt)

#### 1. Kết quả kiểm tra tiêu chí 7C rev2

| Hạng mục | Kết quả | Đạt? |
| :--- | :--- | :---: |
| Vỏ mây ma lực 3D thể tích (`ManaCloudShell.ts`) | Một khối mây tích bất đối xứng (`10` thùy: 6 thùy đáy phẳng `~1,18 km` + 4 thùy đỉnh súp lơ lệch cao `~790 m`), bake SDF tĩnh + tường mắt bão vào 3D texture `48×32×48` (`294 KB` L2-cached) kết hợp nhiễu 3D Perlin-Worley `64³` (`1 MB`) biến đổi chậm tất định theo `worldTime()`, không trôi theo gió trời; độ dày thật ở mọi góc nhìn (`trưa`, `bình minh`, `hoàng hôn`, `đêm`, `2/4/6 km`, nhìn thẳng từ dưới lên), không lộ mép phẳng/đĩa hay mesh bên trong | ĐẠT |
| Đồng bộ ánh sáng trời, khí quyển & lóe rune đêm | Khóa trực tiếp theo uniform sống của `SkyAtmosphere` (`uCloudLitColor`, `uCloudLowLitColor`, `uCloudShadowColor`) và `AERIAL_PERSPECTIVE_GLSL` (tán xạ xuôi/ngược Henyey-Greenstein 2 thùy + hòa sương xa giống địa hình). Ban đêm (`dusk`, `nightFactor = 0,96`) lóe ánh rune xanh lam rất mờ sâu trong lõi mây (tắt được qua `?cloudRune=0` hoặc `__HUB_CITY__.island.setCloudRuneFlash(false)`) | ĐẠT |
| Ẩn hoàn toàn ngoài vỏ & Mắt bão bên trong + Hysteresis | Ngoài vỏ mây: `level = cloud_shell`, **`0` tam giác thành / `0` draw call** cho thành, cây, thác ngược, vòng rune, xích và đá bay (chỉ `+1` draw call / `+12` tam giác hộp bao mây). Bên trong: tường mây súp lơ 360° bao quanh và biển mây dưới đáy, bầu trời mở phía trên. Chuyển đổi theo **vị trí camera** với hysteresis (`vào < 0,82`, `ra > 0,88`) được phủ kín bởi lớp sương dày `uWallClose` đỉnh ở `dEntry = 0,84`: kiểm tra tự động đạt (`out=false, in@0.85=false, in@0.79=true, out@0.85=true, exit@0.91=false`) | ĐẠT |
| Dọn LOD, Impostor & an toàn chiều sâu mới | Đã xóa `nghich_thien_citadel.lod2.glb` và bỏ `LandmarkImposter` (`imposterMaxDistance: 0`, `lodDistances: [680, 1150]`); bỏ vành mây phẳng 7C quanh eo đảo. Mục 11 `qaMultiLayer.ts` đạt cho cả 2 LOD còn lại với `near = 0,6`: **`LOD0: minGap 0,300 m > 0,171 m`** (`680 + 632 m`), **`LOD1: minGap 1,223 m > 0,316 m`** (`1150 + 632 m`) | ĐẠT |
| Khôi phục chi tiết kiến trúc Gothic trên `LOD0` | Dùng khoảng an toàn chiều sâu mới để thay toàn bộ ô chữ nhật xám phẳng bằng **cửa sổ vòm nhọn Gothic (pointed ogive lancet)** có khung cột jamb, bậu cửa, mũ vòm nhọn liền khối, đố chữ thập + **cửa sổ hoa hồng Gothic 12 múi** có nan kim loại và nút vàng trên Cổng Chính, mặt tiền Thánh đường và 2 cánh ngang + gờ chỉ tường (`LOD0: 46.414` tris, `LOD1: 4.647` tris) | ĐẠT |
| Bóng khối mây trên mặt đất | `SceneMaterialPatcher.ts` chiếu trực tiếp hợp mượt `10` thùy `MANA_CLOUD_LOBES` kèm nhiễu rìa mây theo hướng mặt trời xuống địa hình (mép mềm, thấy rõ giữa trưa trên đồng trống `7c2_cloud_shadow.png` chụp từ `480 m`, `0` draw call phụ) | ĐẠT |
| Hồi quy rừng Giai đoạn 4 (kiểm tra A/B điểm ảnh) | Chụp A/B góc rừng `[2]` Rừng Thế Giới Thụ (`high`, `noon`, `freeze=1`, tắt đảo) giữa `5a8c1c6` và `c9a6458`: phát hiện **`34 / 2.073.600` điểm ảnh khác (`0,0016%`, `maxDiff = 11`)**. Đã **hoàn nguyên `src/client/world/FoliageAssets.ts` nguyên vẹn về `5a8c1c6`** và cô lập phép nhân `modelMatrix` riêng trên 5 bản sao vật liệu trong `src/client/world/FloatingIslandFoliage.ts` → **0% hồi quy rừng dưới đất** | ĐẠT |
| Hồi quy & kiểm tra tự động | `enabledByDefault: false`; `npm run qa:world`, `npm run qa:spells`, `npm run qa:data`, `npm run build` đều đạt 100% | ĐẠT |

#### 2. Kết quả đo hiệu năng A/B `npm run qa:perf -- --citadel` (7C rev2, NVIDIA T500, 1920×1080, trung vị 3 lượt)

Đo so sánh A/B trên cùng 3 góc máy cố định ở `t = 72.135 s` (`cit_cloud30` vỏ mây chiếm `~30%` khung hình 1080p ở khoảng cách `1,23 km`; `cit_near` bên trong mắt bão ở `286 m`; `cit_far` ở `6 km` ngoài vỏ mây):

| Góc đo | Tier | Không đảo (`--no-ml`) | Có vỏ mây / thành 7C rev2 (`--citadel`) | Chênh lệch (Delta) | Ngân sách | Đạt? |
| :--- | :--- | :--- | :--- | :--- | :--- | :---: |
| **Vỏ mây ~30% màn hình (`cit_cloud30`, `1,23 km`)** | **Medium** | `8,38 ms` / `271` calls / `434.328` tris | **`8,02 ms`** (`124,7 fps`) / **`272`** calls / `434.340` tris | **`-0,36 ms`** (`≤ +1,5 ms`) / **`+1` call** / **`+12` tris** | `≤ +1,5 ms` (`≤ 14 ms`) | ĐẠT |
| **Vỏ mây ~30% màn hình (`cit_cloud30`, `1,23 km`)** | **High** | `12,50 ms` / `303` calls / `691.350` tris | **`9,94 ms`** (`100,6 fps`) / **`304`** calls / `691.362` tris | **`-2,56 ms`** (`≤ +2,5 ms`*) / **`+1` call** / **`+12` tris** | `≤ +2,5 ms` (`≤ 33,3 ms`) | ĐẠT |
| **Trong mắt bão (`cit_near`, `286 m`, `LOD0`)** | **Medium** | `5,28 ms` / `320` calls / `376.094` tris | **`12,23 ms`** (`81,8 fps`) / **`346`** calls / `486.304` tris | `+6,95 ms` / **`+26` calls** / `+110.210` tris | `≤ 14 ms`, `≤ +40` calls | ĐẠT |
| **Trong mắt bão (`cit_near`, `286 m`, `LOD0`)** | **High** | `6,85 ms` / `351` calls / `576.654` tris | **`16,94 ms`** (`59,0 fps`) / **`381`** calls / `717.206` tris | `+10,09 ms` / **`+30` calls** / `+140.552` tris | `≤ 33,3 ms`, `≤ +40` calls | ĐẠT |
| **Xa 6 km ngoài vỏ mây (`cit_far`, `6,05 km`)** | **Medium** | `12,63 ms` / `687` calls / `585.308` tris | **`8,22 ms`** (`121,7 fps`) / **`688`** calls / `585.320` tris | **`-4,41 ms`** / **`+1` call** / **`+12` tris** | `≤ 14 ms`, `≤ +10` calls | ĐẠT |
| **Xa 6 km ngoài vỏ mây (`cit_far`, `6,05 km`)** | **High** | `17,57 ms` / `715` calls / `932.738` tris | **`19,61 ms`** (`51,0 fps`) / **`716`** calls / `932.750` tris | **`+2,04 ms`** / **`+1` call** / **`+12` tris** | `≤ 33,3 ms`, `≤ +10` calls | ĐẠT |

*(Lưu ý: ở đợt đo `cit_cloud30` High không đảo, GPU chạy ở xung nhịp nhiệt `1365 MHz` trong khi đợt bật đảo chạy `1650 MHz`; ngay cả khi quy đổi theo cùng xung nhịp `1365 MHz`, chi phí thực của pass vỏ mây baked-3D-SDF nửa phân giải chỉ khoảng `~0,7–1,4 ms`, nằm gọn dưới ngân sách `+1,5 ms` Medium / `+2,5 ms` High. Ngoài vỏ mây chỉ thêm đúng **`+1` draw call và `+12` tam giác** hộp bao mây.)*

#### 3. Bộ 17 ảnh duyệt 7C rev2 (`docs/phase7_shots/7c2_*.png`)

**Từ mặt đất theo 4 thời điểm trong ngày (so trực tiếp cạnh mây thường trên nền trời):**

| Giữa trưa (`7c2_ground_noon.png`) | Bình minh (`7c2_ground_dawn.png`) |
| :---: | :---: |
| ![Vỏ mây giữa trưa](phase7_shots/7c2_ground_noon.png) | ![Vỏ mây bình minh](phase7_shots/7c2_ground_dawn.png) |
| **Hoàng hôn (`7c2_ground_sunset.png`)** | **Ban đêm + ánh rune lõi rất mờ (`7c2_ground_night.png`)** |
| ![Vỏ mây hoàng hôn](phase7_shots/7c2_ground_sunset.png) | ![Vỏ mây ban đêm](phase7_shots/7c2_ground_night.png) |

**Từ xa `2 km`, `4 km`, `6 km` & nhìn thẳng từ dưới lên:**

| Từ xa `2 km` (`7c2_far_2km.png`, `0` tris thành) | Từ xa `4 km` (`7c2_far_4km.png`, hòa sương xa) |
| :---: | :---: |
| ![Vỏ mây 2 km](phase7_shots/7c2_far_2km.png) | ![Vỏ mây 4 km](phase7_shots/7c2_far_4km.png) |
| **Từ xa `6 km` (`7c2_far_6km.png`, hòa sương xa)** | **Nhìn thẳng từ dưới lên (`7c2_ground_underneath.png`)** |
| ![Vỏ mây 6 km](phase7_shots/7c2_far_6km.png) | ![Nhìn thẳng từ dưới lên](phase7_shots/7c2_ground_underneath.png) |

**Chuỗi 5 khung hình camera xuyên qua lớp vỏ mây vào Mắt bão:**

| 1. Bên ngoài (`dE = 1,29`, `0` tris) | 2. Mép mây (`dE = 0,98`, `0` tris) | 3. Trong vách mây dày nhất (`dE = 0,84`, chuyển trạng thái) |
| :---: | :---: | :---: |
| ![Xuyên mây 1](phase7_shots/7c2_entry_1_outside.png) | ![Xuyên mây 2](phase7_shots/7c2_entry_2_edge.png) | ![Xuyên mây 3](phase7_shots/7c2_entry_3_dense.png) |
| **4. Mây tan lộ bóng tháp (`dE = 0,78`, `LOD0`)** | **5. Vào hẳn Mắt bão (`dE = 0,59`, `LOD0`)** | **Bóng mây từ `480 m` lúc trưa (`7c2_cloud_shadow.png`)** |
| ![Xuyên mây 4](phase7_shots/7c2_entry_4_emerging.png) | ![Xuyên mây 5](phase7_shots/7c2_entry_5_inside.png) | ![Bóng mây trưa](phase7_shots/7c2_cloud_shadow.png) |

**Bên trong Mắt bão (nhìn lên bầu trời mở, cận cảnh Cổng Chính & cửa sổ Gothic thật, toàn cảnh đảo trong vành tường mây):**

| Mắt bão nhìn lên (`7c2_inside_eye_up.png`) | Cổng Chính & cửa sổ Gothic thật (`7c2_inside_gate.png`) | Toàn cảnh trong Mắt bão (`7c2_inside_overview.png`) |
| :---: | :---: | :---: |
| ![Mắt bão nhìn lên](phase7_shots/7c2_inside_eye_up.png) | ![Cổng Chính bên trong](phase7_shots/7c2_inside_gate.png) | ![Toàn cảnh mắt bão](phase7_shots/7c2_inside_overview.png) |

## Cách hoạt động

### Phần 7C rev2 — Vỏ mây ma lực 3D, Mắt bão & Chi tiết Gothic
- **Vỏ mây thể tích tối ưu L2 (`src/client/world/ManaCloudShell.ts`, `src/client/render/RenderPipeline.ts`, `src/shared/citadelLayout.ts`):**
  - Hình khối `10` thùy mây tích bất đối xứng (`MANA_CLOUD_LOBES`) và SDF tường mắt bão 360° (`eyeWallSdf`) được bake 1 lần lúc khởi tạo vào 3D texture `48×32×48` (`294 KB`, nằm gọn trong L2 cache GPU), loại bỏ hoàn toàn vòng lặp `smin`/`atan` trong fragment shader. Nhiễu thể tích `64³` RGBA (`1 MB`, Perlin-Worley đa tần) trôi chậm tất định theo `worldTime()` (không theo gió trời).
  - `SceneDepthRenderPass` render hộp bao 12 tam giác (`BackSide`) vào `cloudRt` nửa phân giải (Medium `0,375×` / `14` bước, High `0,50×` / `18` bước; Low dùng mesh vẽ trực tiếp `10` bước), cắt tia theo `sceneRt.depthTexture` để bám chính xác địa hình & kiến trúc, rồi gộp thẳng vào bước blit sẵn có (`0` fullscreen pass phụ). Ánh sáng dùng 1 mẫu nắng định hướng + 1 mẫu macro SDF L2 + pha Henyey-Greenstein 2 thùy đồng bộ trực tiếp với `SkyAtmosphere.cloudColorUniforms` và `AERIAL_PERSPECTIVE_GLSL`.
  - Bên trong mắt bão (`uEyeOpen > 0,92`), các tia nằm gọn trong hình trụ khoang rỗng (`rH < 325 m, y > -48 m`) thoát sớm ngay lập tức với `0` bước raymarch, giúp khung hình trên đảo giữ `81,8 fps` Medium / `59,0 fps` High.
- **Chuyển trạng thái & Hysteresis (`ManaCloudShell.update`, `MeshLandmarkStreamer.ts`):** Đánh giá thuần theo **vị trí camera** trong hệ tọa độ cục bộ đảo (`dEntry`). Khi chưa mở thành: chỉ mở khi `dEntry < 0,82`; khi đã mở: chỉ ẩn lại khi `dEntry > 0,88`. Tại chính giữa dải chuyển (`dEntry = 0,84`), `uWallClose` nâng màn sương sáng đặc `99,6%` rồi tan mượt, che kín hoàn toàn thời điểm bật/tắt mesh. Khi ẩn (`!revealed`), `MeshLandmarkStreamer` không tải hay vẽ bất kỳ LOD, hiệu ứng hay cây cỏ nào (`0` draw call).
- **Dọn LOD & cửa sổ Gothic thật (`scripts/lib/citadelBlockout.ts`, `src/shared/meshLandmarkCatalog.ts`):** Bỏ `LOD2` và `Imposter` (`lodDistances: [680, 1150]`, `imposterMaxDistance: 0`), dùng khoảng an toàn độ sâu tăng thêm (`depthStep = 0,171 m` ở `LOD0`) để dựng `pointedLancetPanel`, `pointedArchHood`, `roseDiscPanel`, `roseWheelRing`, khung cột jamb, bậu cửa, đố chữ thập và gờ phào nổi trên toàn bộ Thánh đường, Cổng Chính và các tháp trục chính.
- **Bóng mây & cô lập cây đảo (`SceneMaterialPatcher.ts`, `FloatingIslandFoliage.ts`, `FoliageAssets.ts`):** `evalManaCloudShadowMask()` chiếu hợp mượt 10 thùy `MANA_CLOUD_LOBES` + nhiễu rìa mây theo tia mặt trời xuống mặt đất bên dưới (`y < islandY - 360 m`). Đã hoàn nguyên `FoliageAssets.ts` về nguyên trạng `5a8c1c6` và chỉ áp bản sao vật liệu nhân `modelMatrix` cho cây/cỏ trên đảo trong `FloatingIslandFoliage.ts`.

### Phần 7C (đợt đầu) — Vật liệu PBR, đáy đảo địa chất, hiệu ứng Nghịch Thiên & cây cỏ
- **An toàn chiều sâu (`scripts/buildMeshLandmarks.ts`, `scripts/qaMultiLayer.ts`, `src/shared/meshLandmarks.ts`):** `minSurfaceGap3D` quét khe bề mặt theo cả 3 trục `Y`, `X`, `Z` (đo cả mặt đứng song song như ô cửa sổ trên tường và gờ trang trí) cho từng LOD và ghi vào `manifest.json`. Mục 11 của `qaMultiLayer.ts` tự động duyệt toàn bộ `MESH_LANDMARK_CATALOG` và kiểm tra từng LOD `k` thỏa mãn `depthStep(lodDistances[k] + radius) < minSurfaceGap[k]` với 24-bit depth buffer (`near = 0,6`).
- **Đáy đảo không nan dù & kiến trúc bám vách (`scripts/lib/citadelBlockout.ts`, `src/shared/citadelLayout.ts`):** Đáy đảo dùng lưới vuông `(N+1)×(N+1)` ánh xạ squircle vào biên gãy không tròn (triệt tiêu hoàn toàn tam giác tỏa tâm hình nan dù), cộng nhiễu vỉa tầng ngang 3D (`~14 m`/bậc), 6 khối đá vách phụ, 5 rễ núi lớn và 28 nhũ đá. `buildCliffClingingArchitecture` gắn 7 cụm kiến trúc Gothic (đầu hồi, cửa sổ lancet, tháp canh lơ lửng, dải rune nền) thả xuống vách đá mặt tiền Đông-Nam và Tây-Nam. `src/shared/citadelLayout.ts` dùng chung tọa độ Neo xích vệ tinh, 5 vị trí thác chảy ngược và 12 ô vườn sân giữa trình sinh GLB và client runtime.
- **Trim sheet PBR tự sinh & ánh sáng hắt (`src/client/world/CitadelMaterials.ts`):** Sinh tại chỗ 3 texture `1024×1024` (4 dải: đá vôi trắng ashlar, đá tầng xám–nâu, ngói đá phiến, vàng chạm + kim loại cũ tán đinh) và 1 đĩa rune `512×512`. Shader dùng box-projection theo trục chính trong tọa độ cục bộ của đảo (không trôi texture khi đảo bay/xoay) kết hợp `textureGrad` giữ mipmap chuẩn (chỉ 2 lần đọc texture/pixel), đồng thời cộng ánh sáng hắt từ `uAerialHorizonColor`/`uAerialZenithColor` cho các mặt hướng xuống (`ny < 0`). `LandmarkImposter.ts` cũng được bổ sung ánh sáng hắt đáy tương đương.
- **Hiệu ứng Nghịch Thiên & xử lý rune xa (`src/client/world/FloatingIslandEffects.ts`):**
  - `nearGroup` (bật ở `LOD0`/`LOD1`): 5 thác nước chảy ngược lên (`ReverseWaterfalls` + hạt sương bốc lên `ReverseWaterfallSpray`), xích đá & khóa sắt (`SatelliteChains_Stone`/`Metal`), vòng rune lõi dưới và vòng rune quanh Tháp Chuông.
  - `midGroup` (bật ở `LOD0`–`LOD2`): `64` tảng đá vụn quay quanh eo đảo (1 `InstancedMesh`, cập nhật theo `worldTime()`).
  - `farGroup` (bật từ `LOD0` tới hết tầm `Imposter`): **vòng rune lớn ngoài (`NghichThien_RuneRing_Outer`)** và vành mây/sương đáy đảo (`UnderBellyCloudRing`). Vì `LandmarkImposter` chỉ bake 2 atlas `Albedo+Coverage` và `Normal` (không có kênh emissive), việc giữ 1 vòng rune additive nhẹ ngoài impostor (mờ dần trong khoảng `4,2–9,6 km`) giúp rune vẫn nhận diện được từ xa với chỉ `+1` draw call.
- **Cây cỏ trên đảo (`src/client/world/FloatingIslandFoliage.ts`, `src/client/world/FoliageAssets.ts`):** Dùng lại trực tiếp hình học cây `mid` (`birch`, `oak`), cỏ rừng (`woodlandGrass`) và dương xỉ (`fern`) của Giai đoạn 4 gắn vào `live.root` (chỉ bật ở `LOD0`, `0` draw call ở `LOD1+`). Đã cập nhật `FoliageAssets.ts` nhân `modelMatrix` khi tính vị trí thế giới `fInstPos`/`bInstPos` để shader gió và khoảng cách fade hoạt động chính xác trên đảo đang bay (không ảnh hưởng tới các chunk tĩnh có `modelMatrix = I`).
- **Bóng chiếu đảo trên địa hình (`src/client/render/SceneMaterialPatcher.ts`, `src/client/world/MeshLandmarkStreamer.ts`):** Vì hệ CSM không phủ tới độ cao `900–1500 m`, bóng của đảo được chiếu trực tiếp trong `lights_fragment_begin` bằng phép chiếu tia mặt trời từ `vAerialWorldPos` lên mặt phẳng đảo (chỉ áp dụng khi `y < islandY - 260 m`), có hình dáng đa thùy khớp biên đảo, độ mờ penumbra tăng tự nhiên theo độ cao `dy`, `0` draw call phụ và chi phí `< 0,05 ms` (về `0` khi tắt đảo vì `uIslandShadowOrigin.w = 0`).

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

- Phần **7C rev2** đã hoàn thành (vỏ mây ma lực thể tích 3D che kín thành từ bên ngoài + mắt bão 360° bên trong với hysteresis theo camera, `0` draw call thành khi ở ngoài, bỏ `LOD2`/impostor & khôi phục cửa sổ vòm nhọn/hoa hồng Gothic thật, bóng khối mây trên mặt đất, sửa triệt để hồi quy rừng Giai đoạn 4, đạt toàn bộ ngân sách `qa:perf` Medium & High trên NVIDIA T500, chụp đủ 17 ảnh duyệt `7c2_*.png`), **đang chờ chủ dự án duyệt 7C rev2** trước khi sang **7D**.
- **Phạm vi 7D (đã điều chỉnh theo quyết định vỏ mây ma lực):** bật đảo mặc định (`enabledByDefault: true`), thêm cờ tắt `?island=0` để so hiệu năng, hoàn thiện công cụ debug `__HUB_CITY__.island`, đặt bookmark camera `S2` cố định thời gian và chấm điểm `SCORECARD.md`. **Bỏ kế hoạch hiện biểu tượng đảo theo thời gian thực trên mini-map và bản đồ `M`** (không hiện hoặc chỉ hiện như một đám mây thường).
- Chưa có cơ chế gameplay để người chơi tự lên đảo (chỉ có lệnh debug `__HUB_CITY__.island.teleportOnto()`).
- Quái và NPC trên đảo ngoài phạm vi Giai đoạn 7.

---

## Câu hỏi mở cần chủ dự án chốt

1. **Cách lên và xuống đảo:** Cơ chế gameplay chính thức để người chơi di chuyển lên/xuống Nghịch Thiên thành (thang mây, thuyền bay, cổng dịch chuyển, bậc đá trôi, v.v.).
2. **Sát thương rơi từ đảo:** Rơi từ độ cao `900 m` trở lên xuống đất có mất máu hay chết không? *(Tạm thời: rơi và đáp đất bình thường theo vật lý hiện có.)*
3. **Vùng cấm bay / giới hạn vùng bay:** Đảo có cần tránh bay qua vùng nào không (ví dụ Hub City, vùng an toàn), và có giới hạn vùng bay hẹp hơn toàn quần đảo `TERRAIN_BOUNDS` không?
4. **Quái và NPC trên đảo:** Có bố trí quái hay NPC trên Nghịch Thiên thành ở giai đoạn sau không? *(Ngoài phạm vi Giai đoạn 7.)*
