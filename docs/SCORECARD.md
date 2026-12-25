# Bảng chấm điểm chất lượng hình ảnh — Giai đoạn 0 (`SCORECARD`)

Thang điểm 8 tiêu chí từ Mục 2.3 của [`docs/KE_HOACH_DO_HOA_VA_DIA_DIEM_MOI.md`](KE_HOACH_DO_HOA_VA_DIA_DIEM_MOI.md), chấm theo thang **0–5** cho 3 shot mẫu chuẩn trên tier **High (`1920×1080`)**.

- **Ngưỡng ĐẠT cuối dự án:** Điểm trung bình **≥ 4.0 / 5** ở cả 3 shot mẫu (`S1`, `S2`, `S3`) trên tier High và **không tiêu chí nào < 3**.
- **Quyết định S1 đã chốt:** **Vùng `[11]` Thảo Nguyên Huyết Nguyệt** là shot **`S1`** chính (camera hạ xuống `groundOffset = 2 m` nhìn dọc con đường ở trung cảnh về Làng Trại Chiến Mã và hai tầng núi Thiết Sơn `[4]`, không bị cột đá che núi). Shot `S1_19` (Sa Mạc Cát Đỏ `[19]`) giữ lại làm shot phụ tham khảo, **không chấm điểm**.
- **Trạng thái hiện tại:**
  - **`S1`:** Đã có ảnh tham chiếu [`docs/reference.png`](reference.png) (dùng làm chuẩn tâm trạng/ánh sáng chạng vạng sau hoàng hôn, **không** lấy vật thể hiện đại). Điểm Pha 2A & Pha 2B đã cập nhật ở Mục 4 (đã duyệt mốc `phase2b-complete`).
  - **`S2` (Nghịch Thiên thành):** **Đã chấm điểm chính thức Giai đoạn 7D** (xem Mục 5 bên dưới — gồm góc mặt đất `S2` thấy vỏ mây ma lực hòa cùng mây thường và góc đối chứng `S2_eye` bên trong Mắt bão; đạt trung bình **`4.13 / 5`**, mọi tiêu chí `≥ 3.5`, và các tiêu chí nghiệm thu 2, 3, 8 đều `≥ 4.0`).
  - **`S3`:** Đã tự chấm lại sau Pha 8 (Mục 6), **`3.98 / 5`**; vẫn chờ bạn duyệt vì chưa có ảnh tham chiếu.
- **Nguyên tắc chấm điểm:** Chấm **chất lượng thị giác và ánh sáng** (bầu trời, khí quyển, hướng sáng, bóng đổ, vật liệu mặt đất, cây bụi tiền cảnh, phát sáng tràn, quang học máy ảnh, chi tiết vật thể), **KHÔNG đưa vật thể hiện đại** từ ảnh tham chiếu vào thế giới Aurelia.

---

## 1. Định nghĩa thang chấm 8 tiêu chí (Mức 1 / 3 / 5)

| # | Tiêu chí | Mức **1** (Rất yếu / Thô) | Mức **3** (Chấp nhận được / Bán thực) | Mức **5** (Đạt trần WebGL photoreal ~75–85%) |
| --- | --- | --- | --- | --- |
| **1** | **Bầu trời & dải màu** | Gradient màu bệt 2–3 màu, đĩa mặt trời tròn trắng mờ nhân tạo, không mây hoặc vệt noise nhòe. | Dải hoàng hôn/bình minh tự nhiên hơn, có lớp mây đọc được hình khối nhưng còn lặp hoặc thiếu dải động. | Bầu trời Rayleigh/Mie giàu dải động (hồng-cam-tím / xanh-vàng bình minh), nhiều lớp mây dài/tầng có chiếu sáng từ mặt trời, không banding. |
| **2** | **Khí quyển / độ sâu lớp** | Sương đều một màu `FogExp2` hoặc hoàn toàn không có lớp độ sâu; núi xa và gần lẫn vào nhau. | Thấy tách lớp tiền–trung–hậu cảnh cơ bản, có mờ dần theo khoảng cách nhưng màu sương chưa khớp bầu trời. | Aerial perspective rõ nhiều lớp núi/vách đá/dưới nước mờ dần và đổi sắc tự nhiên theo độ cao/độ sâu; màu tán xạ khớp bầu trời hoặc nước. |
| **3** | **Hướng sáng, bóng, rim** | Không thấy bóng đổ mặt đất, hoặc bóng sai/ám tím giả; vật thể trông như đang bay trên mặt đất. | Có hướng nắng rõ và bóng đổ cơ bản ở cự ly gần, nhưng thiếu độ mềm/cascade xa, thiếu rim và AO khe. | Ánh sáng thấp ấm/rõ hướng, bóng đổ dài liên tục qua nhiều cascade, có contact AO và viền sáng (rim) tự nhiên trên gờ vật thể/kiến trúc. |
| **4** | **Vật liệu mặt đất** | Màu đỉnh (vertex color) trơn hoặc 1 texture lặp rõ; không có normal map, roughness hay hạt sỏi/đất. | Đã có PBR splat với normal/roughness cơ bản, nhưng còn thấy lặp gạch hoặc chuyển tiếp vùng/độ dốc cứng. | PBR nhiều lớp (đất, cát, sỏi lớn nhỏ, đá triplanar trên vách dốc), không lộ lặp, có biến thiên màu quy mô lớn và chi tiết gần sắc nét. |
| **5** | **Cây bụi & clutter tiền cảnh** | Trống trơn hoặc vài khối hình học low-poly (hình nón, trụ, khối cầu) rời rạc, không có cỏ/sỏi nền. | Có model thực vật/đá tốt hơn, mật độ vừa phải nhưng silhouette còn cứng, thiếu rác nền nhỏ hoặc thiếu gió. | Tiền cảnh dày lớp tự nhiên (bụi khô, cỏ, sỏi đá nhỏ, san hô/rong biển ở S3) bằng asset LOD + instancing, có gió/dòng nước và tán lá thật. |
| **6** | **Phát sáng & ánh sáng tràn** | Không có nguồn phát sáng, hoặc bề mặt emissive phát sáng khô cứng nhưng không hề hắt ánh sáng ra mặt đất/vật xung quanh. | Có nguồn sáng thuộc lore Aurelia (đuốc, lửa trại, tinh thể, cửa sổ, sinh vật phát quang) kèm bloom cơ bản nhưng thiếu spill ra mặt đất. | Nguồn sáng Aurelia phát sáng có ngưỡng bloom vật lý, ánh sáng tràn rõ lên nền đất/tường/nước xung quanh (light thật gần hoặc projected/decal light). |
| **7** | **Quang học máy ảnh** | Răng cưa nặng (không AA sau composer), viền anime/bóng tím/bão hòa gắt, không có cảm giác ống kính. | Đã bỏ grade hoạt hình, có tone mapping AgX/Neutral + SMAA và bloom dịu nhưng hình còn "khô" như CGI thô. | Hình ảnh sạch răng cưa (SMAA/TAA), tone mapping điện ảnh tự nhiên, bloom kiểm soát, DOF nhẹ có chọn lọc ở tiền/hậu cảnh, hạt phim & vignette tinh tế. |
| **8** | **Chi tiết vật thể** | Chưa có vật thể chính hoặc chỉ là khối hộp/hình nón blockout trơn màu không có chi tiết kiến trúc/bề mặt. | Vật thể Aurelia có hình khối đọc rõ từ xa và vật liệu PBR cơ bản nhưng thiếu chi tiết vừa/nhỏ (mái, cột, hoa văn, mòn cũ). | Công trình/đạo cụ hero (làng Trại Chiến Mã, Nghịch Thiên thành, Cung điện đáy biển) có silhouette ấn tượng, vật liệu PBR nhiều lớp, mòn tự nhiên và tỷ lệ rõ ràng. |

---

## 2. Bảng điểm Baseline — Giai đoạn 0

| # | Tiêu chí | **`S1`** *(Huyết Nguyệt `[11]`, cao `2 m`)* | **`S2`** *(Nghịch Thiên thành)* | **`S3`** *(Đáy biển `[6]`)* |
| --- | --- | :---: | :---: | :---: |
| 1 | Bầu trời & dải màu | *Pending* | **2.0** *(prov.)* | **0.5** *(prov.)* |
| 2 | Khí quyển / độ sâu lớp | *Pending* | **1.5** *(prov.)* | **0.0** *(prov.)* |
| 3 | Hướng sáng, bóng, rim | *Pending* | **1.0** *(prov.)* | **0.5** *(prov.)* |
| 4 | Vật liệu mặt đất | *Pending* | **1.0** *(prov.)* | **0.5** *(prov.)* |
| 5 | Cây bụi & clutter tiền cảnh | *Pending* | **1.0** *(prov.)* | **0.0** *(prov.)* |
| 6 | Phát sáng & ánh sáng tràn | *Pending* | **0.0** *(prov., thiếu nguồn sáng)* | **0.0** *(prov., thiếu nguồn sáng)* |
| 7 | Quang học máy ảnh | *Pending* | **1.5** *(prov.)* | **1.0** *(prov.)* |
| 8 | Chi tiết vật thể | *Pending* | **0.0** *(prov., chưa có đảo)* | **0.0** *(prov., chưa có cung điện)* |
| — | **Trung bình** | **Pending** | **1.00 / 5** *(provisional)* | **0.31 / 5** *(provisional)* |

> *Shot phụ `S1_19` ([`S1_19.png`](baseline/S1_19.png), vùng `[19]` Sa Mạc Cát Đỏ) được giữ lại để đối chiếu bổ sung và **không chấm điểm**.*

---

## 3. Nhận xét chi tiết theo từng Shot

### A. `S1` — Thảo Nguyên Huyết Nguyệt `[11]` ([`S1.png`](baseline/S1.png)) — trạng thái `PENDING`
- **Bố cục đã tinh chỉnh (`x = 2900, z = -500, groundOffset = 2.0 m`, nhìn về `town_chien_ma` `(2816, -711)`):**
  - Camera ngang tầm mắt (`2 m`), có bụi cây tiền cảnh bên trái, con đường đất chạy chéo từ tiền cảnh trái qua trung cảnh dẫn thẳng vào **Làng Trại Chiến Mã** (`town_chien_ma`).
  - Làng ở trung–hậu cảnh có cối xay gió, nhà mái ngói, hàng rào và **cửa sổ đang phát sáng vàng ấm** — tức đã có sẵn cả **vật thể chính Aurelia** (tiêu chí 8) lẫn **nguồn sáng Aurelia** (tiêu chí 6, dù hiện chưa có ánh sáng tràn ra mặt đất).
  - Phía sau là **hai tầng núi Thiết Sơn `[4]`** trải rộng toàn bộ đường chân trời, **không bị các cột đá che khuất** (cột đá chỉ đứng rìa trái/phải xa).
- **Hạn chế đồ họa hiện tại (sẽ khắc phục ở Pha 2–4):** mặt đất đỏ trơn không PBR/sỏi, bụi cây là khối đa diện `icosahedron` xanh phẳng, trời hoàng hôn hồng-tím phẳng với vệt cirrus nhòe, bóng đổ bị ám tím và cửa sổ phát sáng chưa hắt sáng ra nền đất.
- **Ràng buộc cho Pha 1B:** khi tạo địa hình mới quanh `S1`, **phải giữ ít nhất 2 lớp núi tách biệt** nhìn thấy từ điểm đặt camera này và kiểm tra lại bố cục trước khi đề xuất dời camera.

### B. `S2` — Nghịch Thiên Thành lúc bình minh ([`S2.png`](baseline/S2.png)) — `PROVISIONAL: 1.00 / 5`
- Bầu trời xanh coban kiểu anime (tạm dùng `golden_hour` do chưa có preset `dawn`), thiếu mây cumulus 3D (bị khóa tại Hub), núi vùng `[5]` có các cột đá/thông tuyết hình nón thô.
- Phần trời phía trên trống rộng, toàn bộ khối đảo bay rộng `400 m` (chiếm `~11.3°` góc ngang ở `2,029 m`) nằm gọn trong khung.
- Tiêu chí 6 & 8 tạm `0.0` do đảo bay và vòng rune/pha lê chưa tồn tại (chỉ xây ở Pha 7).

### C. `S3` — Cung điện đáy biển vùng `[6]` ([`S3.png`](baseline/S3.png)) — `PROVISIONAL: 0.31 / 5`
- Camera đặt ở độ sâu `58.0 m` dưới mặt nước (`+13.6 m` trên đáy biển cục bộ), cách vị trí dự kiến Cung điện đáy biển (`-7150, -180`, sâu `94.46 m`) đúng `123.1 m`, góc nhìn `-8.62°`.
- Hiện không có cảm giác dưới nước vì mặt nước 1 mặt `FrontSide` tàng hình khi nhìn từ dưới lên, lộ bầu trời ban ngày; đáy biển trơn xanh, chưa có san hô/rong biển sâu, chưa có hấp thụ màu/caustics/god rays, và chưa có Cung điện phát quang sinh học (chỉ xây ở Pha 5 & 8).

---

## 4. Nhật ký tiến độ chấm điểm S1 (so với [`docs/reference.png`](reference.png))

| # (Mục 2.3) | Tiêu chí | Pha 0/1 | Pha 2A | **Pha 2B** (`phase2b-complete`) | Ghi chú giới hạn chính |
| :---: | :--- | :---: | :---: | :---: | :--- |
| **1** | Bầu trời & dải màu | 1.5 | 3.5 | **4.0** | Đỉnh trời dịu hơn, mây đứt đoạn đa độ dày toàn khung (hết sọc lặp); `NeutralToneMapping`. |
| **2** | Khí quyển / độ sâu lớp | 1.0 | 3.5 | **3.8** | 4 lớp chiều sâu rõ, 0 halo/barcode; chờ vật liệu đá & normal địa hình (Pha 3) để đạt ≥ 4.0. |
| **3** | Hướng sáng, bóng, rim | 1.5 | 3.0 | **3.5** | Đã có GTAO tiếp xúc (`0` rò trời) + Sky Rim + bóng núi; chờ normal/sỏi PBR (Pha 3) và tán bụi thật (Pha 4) để đạt ≥ 4.0. |
| **4** | Vật liệu mặt đất | 1.0 | *—* | *Chưa đổi (Pha 3)* | Giữ nguyên vertex color + plaster cũ. |
| **5** | Cây bụi & clutter tiền cảnh | 1.0 | *—* | *Chưa đổi (Pha 4)* | Giữ nguyên bụi icosahedron & tháp đá cũ. |
| **6** | Phát sáng & ánh sáng tràn | 1.0 | *2A* | **3.8** | Cửa sổ + đèn lồng Aurelia + pool `PointLight` hoạt động cho mọi thị trấn & Hub; chờ bề mặt đất PBR bắt sáng hạt sỏi (Pha 3) để đạt ≥ 4.0. |
| **7** | Quang học máy ảnh | 1.5 | *2A* | **4.0** | Neutral tone mapping, SMAA, bloom ngưỡng vật lý, Light DOF (tự tắt ở `play`), film grain & vignette tinh tế. |
| **8** | Chi tiết vật thể | 1.5 | *—* | *Chưa đổi (Pha 6–8)* | Kiến trúc khối cơ bản cũ. |

---

## 5. Bảng chấm điểm chính thức `S2` — Nghịch Thiên Thành (Giai đoạn 7D, `1920×1080`, tier High)

> **Bối cảnh thiết kế đã chốt:** Từ Giai đoạn 7C rev2, người chơi ngoài trời **không thấy công trình** mà chỉ thấy một **đám mây tích ma lực lớn** hòa cùng 15 đám mây tích thường trên bầu trời (`S2`). Toàn bộ Nghịch Thiên thành Gothic trắng–vàng lộ diện bên trong **Mắt bão** (`S2_eye`). Hai bookmark đều cố định tại cùng thời điểm `worldTime = 80160 s` (`freezeWorldTime(true)`).

| Baseline Pha 0 (`docs/baseline/S2.png`) | Giai đoạn 7D — `S2` mặt đất bình minh (`docs/phase7_shots/S2_ground.png`) | Giai đoạn 7D — `S2_eye` trong Mắt bão (`docs/phase7_shots/S2_eye.png`) |
| :---: | :---: | :---: |
| ![Baseline S2](baseline/S2.png) | ![S2 mặt đất 7D](phase7_shots/S2_ground.png) | ![S2 Mắt bão 7D](phase7_shots/S2_eye.png) |

| # | Tiêu chí | Baseline Pha 0 | **Pha 7D (`S2` + `S2_eye`)** | Đạt nghiệm thu? | Lý do chấm điểm chi tiết |
| :---: | :--- | :---: | :---: | :---: | :--- |
| **1** | **Bầu trời & dải màu** | 2.0 | **4.5** | ĐẠT | Bầu trời bình minh Rayleigh/Mie chuyển mượt từ xanh coban đỉnh trời xuống tím oải hương và hồng cam chân trời, kết hợp vệt mây cirrus mượt cùng 5 đám mây tích 3D thể tích (mây đảo + 4 mây trời thường) cùng tông hồng đào–xanh tím; không banding, không quầng giả. |
| **2** | **Khí quyển / độ sâu lớp** | 1.5 | **4.3** | **ĐẠT (`≥ 4`)** | `S2` tách rõ 4 lớp chiều sâu từ cột đá tiền cảnh, sườn núi Thiết Sơn `[4]` phủ sương hồng vàng bình minh, dãy núi xa tím nhạt tới khối mây tích 3D hòa khí quyển ở cao độ `~1.177 m`. Trong `S2_eye`, tường mây bão 360° ôm trọn rìa đảo tách bạch khỏi bầu trời mở trên đỉnh. |
| **3** | **Hướng sáng, bóng, rim** | 1.0 | **4.3** | **ĐẠT (`≥ 4`)** | Ánh sáng bình minh nghiêng thấp bên trái khắc rõ sườn sáng hồng cam và mặt khuất xanh tím trên cả đỉnh núi lẫn 5 đám mây (tán xạ 4 octave + viền ngược sáng). Trong `S2_eye`, nắng xiên tạo bóng đổ CSM sắc nét trên mặt đá trắng, có GTAO tiếp xúc không chảy viền và ánh sáng hắt trời lên các mặt tối. |
| **4** | **Vật liệu mặt đất** | 1.0 | **3.9** | ĐẠT | Sườn núi đá PBR triplanar ở `S2` và khối đá vôi trắng ashlar / ngói phiến / vàng chạm / đá tầng trim sheet trong `S2_eye` đọc rõ vân vật liệu không lộ lặp gạch. Chấm `3.9` vì ở góc ngước lên của `S2` diện tích mặt đất cận cảnh ít lộ sỏi chi tiết gần. |
| **5** | **Cây bụi & clutter tiền cảnh** | 1.0 | **3.6** | ĐẠT | `S2` có dải đá nhọn đặc trưng Thảo Nguyên `[11]` ở mép dưới, còn `S2_eye` có cây phong/sồi và cỏ dương xỉ Giai đoạn 4 điểm xuyết các sân bậc thang. Chấm `3.6` vì `S2` ngước cao nên thảm cỏ/bụi mặt đất gần ít chiếm khung hình. |
| **6** | **Phát sáng & ánh sáng tràn** | 0.0 | **4.0** | ĐẠT | `S2_eye` thể hiện dải rune xanh lam phát sáng có ngưỡng bloom dịu trên Tháp Chuông, vòng rune quay quanh đỉnh, vệt ánh sáng thác chảy ngược và mái vòm vàng bắt nắng, hoàn toàn không cháy lóa. Ban đêm ngoài vỏ mây có thêm nhịp lóe rune lõi rất nhẹ. |
| **7** | **Quang học máy ảnh** | 1.5 | **4.2** | ĐẠT | `NeutralToneMapping`, SMAA sạch răng cưa trên toàn bộ chóp nhọn Gothic ở `S2_eye`, 9-tap bilateral sau GTAO sạch hoàn toàn hạt nhiễu lẫn viền xám quanh công trình qua sương, bloom kiểm soát và vignette tinh tế. |
| **8** | **Chi tiết vật thể** | 0.0 | **4.2** | **ĐẠT (`≥ 4`)** | `S2` giấu kín thành đúng thiết kế bằng mây tích 3D đa chỏm xơ tự nhiên sánh vai mây thường; `S2_eye` phô diễn trọn khối Nghịch Thiên thành Gothic trắng–vàng `53.306` tris: Tháp Chuông chóp thánh giá, cửa sổ vòm nhọn 2 tâm, hoa hồng 12 nan đá nổi, trụ chống bay, mái vòm vàng, thác ngược và đá vệ tinh. Còn dư địa tăng họa tiết chạm khắc ở Pha 9–10 nên dừng ở `4.2`. |
| — | **Trung bình `S2` (7D)** | **1.00 / 5** | **4.13 / 5** | **ĐẠT (`≥ 4.0`, không mục `< 3`)** | **Tất cả tiêu chí nghiệm thu của Giai đoạn 7 (tiêu chí 2: `4.3`, tiêu chí 3: `4.3`, tiêu chí 8: `4.2`) đều vượt ngưỡng `≥ 4/5`.** |

---

## 6. Chấm lại `S3` — Cung điện đáy biển (Giai đoạn 8, 25/12/2026, `1920×1080`, tier High)

> Điểm do người làm tự chấm, **chưa có ảnh tham chiếu và chưa được duyệt**. Ảnh: [`docs/phase8_shots/`](phase8_shots/).

| # | Tiêu chí | Baseline | **Pha 8** | Lý do |
| :---: | :--- | :---: | :---: | :--- |
| 1 | Bầu trời & dải màu (nước) | 0.5 | **3.9** | Nước sáng dần lên trên, tối dần xuống dưới, không banding; mặt nước có cửa sổ Snell. |
| 2 | Khí quyển / độ sâu lớp | 0.0 | **4.3** | Hấp thụ theo kênh màu, cung điện, vòm và rạn xa tách lớp rõ. |
| 3 | Hướng sáng, bóng, rim | 0.5 | **4.0** | Tia nắng và lưới sáng ở vùng nông, viền sáng trên vòm. Ở đáy rãnh không có bóng nắng (chủ ý, để tiết kiệm). |
| 4 | Vật liệu mặt đất | 0.5 | **3.5** | Đáy có đá cuội, vỏ ốc, sao biển; bùn đáy còn tối và ít gợn cát. |
| 5 | Cây bụi & clutter tiền cảnh | 0.0 | **3.8** | Rong, 5 kiểu san hô, đá; mỗi kiểu còn ít biến thể. |
| 6 | Phát sáng & ánh sáng tràn | 0.0 | **4.3** | Đèn trai, cửa sổ, sứa và ngọc phát sáng, sáng tràn lên sân và tường. |
| 7 | Quang học máy ảnh | 1.0 | **4.0** | Hình đung đưa nhẹ, bloom kiểm soát, sạch răng cưa. |
| 8 | Chi tiết vật thể | 0.0 | **4.0** | Vương miện vỏ sò, cổng san hô, điện hội đồng; tường điện còn phẳng. |
| — | **Trung bình** | **0.31** | **3.98** | Tiêu chí nghiệm thu 2, 3, 6, 8 đều `≥ 4`; trung bình còn thiếu `0.02` so với ngưỡng `4.0`. |


---

## 7. Chấm lần cuối (Giai đoạn 9, 25/12/2026, tier High)

> Người làm tự chấm, **chờ bạn duyệt**. Ảnh: [`docs/phase9_shots/`](phase9_shots/). Chỉ `S1` có ảnh tham chiếu ([`reference.png`](reference.png)); `S2` giữ điểm Pha 7D, `S3` giữ điểm Mục 6.

| # | Tiêu chí | `S1` | `S2` | `S3` | Ghi chú `S1` |
| :---: | :--- | :---: | :---: | :---: | :--- |
| 1 | Bầu trời & dải màu | 4.3 | 4.5 | 3.9 | Tím, hồng, cam sát ảnh tham chiếu. |
| 2 | Khí quyển / độ sâu lớp | 4.2 | 4.3 | 4.3 | Bốn lớp núi tách rõ. |
| 3 | Hướng sáng, bóng, rim | 3.8 | 4.3 | 4.0 | Cột đá có viền sáng nhẹ, khối nhà còn phẳng. |
| 4 | Vật liệu mặt đất | 3.6 | 3.9 | 3.5 | Sỏi nhỏ và đều, chưa có lớp đá cuội dày như ảnh. |
| 5 | Cây bụi & clutter tiền cảnh | 3.6 | 3.6 | 3.8 | Đã đổi sang màu khô nâu đỏ; bụi ngay trước máy quay còn thưa. |
| 6 | Phát sáng & ánh sáng tràn | 3.9 | 4.0 | 4.3 | Cửa sổ và đèn hắt sáng ra sân. |
| 7 | Quang học máy ảnh | 4.1 | 4.2 | 4.0 | |
| 8 | Chi tiết vật thể | 3.5 | 4.2 | 4.0 | Nhà làng là khối đơn giản. |
| — | **Trung bình** | **3.88** | **4.13** | **3.98** | |

**Kết quả so với ngưỡng cuối dự án** (trung bình `≥ 4.0` ở cả ba shot, không mục nào `< 3`): không mục nào dưới `3`, nhưng ở lần chấm này **`S1` và `S3` chưa tới `4.0`**. Muốn đạt cần mô hình nhà làng chi tiết hơn và mặt đất, đáy biển nhiều lớp hơn.

### 7.1. Sau đợt nâng nhà làng, mặt đất và đáy biển

> Vẫn là người làm tự chấm, **chờ bạn duyệt**. `S2` không đổi (4.13).

| # | Tiêu chí | `S1` trước | `S1` sau | `S3` trước | `S3` sau | Đổi gì |
| :---: | :--- | :---: | :---: | :---: | :---: | :--- |
| 1 | Bầu trời & dải màu | 4.3 | 4.3 | 3.9 | 4.0 | Nền nước quanh vòm bớt tối. |
| 2 | Khí quyển / độ sâu lớp | 4.2 | 4.2 | 4.3 | 4.3 | |
| 3 | Hướng sáng, bóng, rim | 3.8 | 3.9 | 4.0 | 4.0 | Mái, khung gỗ và hiên cho nhà có khối. |
| 4 | Vật liệu mặt đất | 3.6 | 3.9 | 3.5 | 3.9 | Bãi sỏi xen đất nứt; cát gợn sóng, quảng trường có hoa văn. |
| 5 | Cây bụi & clutter tiền cảnh | 3.6 | 4.0 | 3.8 | 4.1 | Đá cuội nhiều cỡ, cỏ khô, bụi tròn; vườn san hô chân vòm. |
| 6 | Phát sáng & ánh sáng tràn | 3.9 | 4.0 | 4.3 | 4.3 | Phòng sáng phòng tối, đèn cửa; vòm hắt sáng xuống cát. |
| 7 | Quang học máy ảnh | 4.1 | 4.1 | 4.0 | 4.0 | |
| 8 | Chi tiết vật thể | 3.5 | 4.0 | 4.0 | 4.1 | Nhà làng dựng lại (`TownHouses.ts`). |
| — | **Trung bình** | **3.88** | **4.05** | **3.98** | **4.09** | Cả ba góc `≥ 4.0`, không mục nào `< 3`. |

Còn yếu nhất: mặt đất ở cả hai góc (3.9), cối xay gió và tường thành vẫn là khối đơn giản.
