# Kế hoạch công trình và quái vật

Lập ngày 23/12/2026. Trạng thái (24/12/2026): **giai đoạn 1, 2 và phần quái của giai đoạn 6 đã code xong, và các giai đoạn 3, 4, 5 cũng đã xong; công trình của 21 điểm mốc đã làm ở PR 6. Còn chờ bạn duyệt: ảnh hầm, ảnh quái, và chỉ số cùng đồ rơi của Nhện hang chúa và Mạnh Chương.**

## 1. Mục tiêu

Làm trọn một nơi trước rồi mới nhân rộng: **Mê Cung Đồng Hoang** (vùng 16), gồm một hầm ngục đi vào được và 9 loài quái có hình dáng riêng. Sau đó dùng lại đúng cách làm đó cho các vùng cấp thấp 7, 11, 12, 15 và 19.

**Xong nghĩa là:** một nhóm người chơi online đi từ ngoài đồng vào hầm, đánh qua các phòng, hạ trùm và đi ra, trên cả server lẫn bản chơi một mình, không kẹt tường và không tụt khung hình quá ngân sách ở mục 6.

**Không làm trong kế hoạch này:** mô hình quái mua ngoài hoặc tạo bằng AI, hầm riêng cho từng nhóm, hầm ngục thứ hai, Cung điện đáy biển, và các loài từ vùng cấp cao.

## 2. Hiện trạng (đã kiểm tra trong code)

| Phần | Hiện có | Còn thiếu |
| --- | --- | --- |
| Quái | 85 loài có chỉ số, chiêu và bảng rơi đồ | Chỉ 6 kiểu thân dùng chung. Nhện có 6 chân, Cerberus có một đầu, Mimic là hình người |
| Chi phí vẽ | Mỗi con 14–31 mesh, 650–5.800 tam giác | Mỗi mesh là một lệnh vẽ, nên đàn 14 con tốn khoảng 200–430 lệnh, chưa tính bóng |
| Vùng 16 | Có tên, có bảng sinh 9 loài | Không điểm nào trên bản đồ thuộc vùng 16, nên bảng này chưa từng được dùng. 9 loài hiện chỉ xuất hiện ở vùng khác |
| Cửa hầm | `site_goblin_entrance` tại `(-4915, 13347)`, cách Thủ phủ Nanh Vàng khoảng 3,4 km | Chỉ là khối đá với mảng đen, không vào được |
| Nền đất | Phẳng ở cao độ 4,2 m trong bán kính ít nhất 120 m | — |
| Va chạm | Collider tường và trần dùng chung cho client và server; quái cỡ thường bị tường chặn | Quái đi thẳng tới mục tiêu nên sẽ kẹt sau tường. Quái cũng nhìn thấy người chơi xuyên tường |
| Sinh quái | Ngẫu nhiên, cách người chơi từ 45 m | Không có điểm sinh cố định. Cột `respawnSeconds` trong dữ liệu chưa được dùng |
| Camera | Không xuống dưới đất, không xuyên trần | Chưa tránh tường, nên trong hành lang sẽ chui vào tường |
| Công trình các vùng | Khối thô, ghi rõ trong code là để thay sau | Bản chi tiết |
| Hub City (cập nhật 26/12/2026) | Đã có bản chi tiết: nhà dân, điểm mốc, cầu, kè sông, cây cỏ (`world/hub/`) | Xong |
| Thị trấn các vùng (cập nhật 26/12/2026) | Đã có bản chi tiết: đạo cụ, quầy, giếng, cổng và tháp thành, cối xay, chuồng (`TownProps.ts`), cư dân (`humanoidMeshes.ts`), gia súc (`farmAnimalMeshes.ts`) | Xong |

## 3. Quyết định thiết kế

### 3.1. Hầm nằm trong một gò đất, không đào xuống dưới

Địa hình hiện chỉ có một độ cao tại mỗi điểm, và người chơi không thể đứng thấp hơn mặt đất. Tôi đã cân nhắc ba cách:

| Cách | Ưu | Nhược |
| --- | --- | --- |
| **A. Gò đất lớn, phòng nằm bên trong (chọn)** | Đi bộ thẳng vào, không màn hình chờ. Sàn hầm là mặt đất có sẵn, nên quái, đạn và server chạy đúng ngay | Từ ngoài thấy một gò lớn; hầm có một tầng |
| B. Dịch chuyển vào một nơi kín ở chỗ khác | Hầm lớn tùy ý, nhiều tầng | Mất cảm giác liền mạch; phải làm thêm dịch chuyển trên server và cho quái đi trên sàn không phải mặt đất |
| C. Khoét lỗ trong địa hình | Đúng nghĩa "xuống hầm" | Phải sửa địa hình, va chạm, vẽ và dữ liệu đã bake cùng lúc |

Hành lang tối dần, trần thấp dần và đất đá quanh cửa sẽ tạo cảm giác đi xuống. Nếu sau này cần hầm nhiều tầng thì làm cách B, và phần quái, phòng, ánh sáng vẫn dùng lại được.

### 3.2. Goblin không phải là quái

GDD Phần 2 xếp Goblin là chủng tộc, và vùng 16 là nơi khởi đầu của tộc này. Vì vậy hầm **không có Goblin để giết**. Goblin giữ một trạm buôn nhỏ ở phòng đầu, là chỗ an toàn; quái chiếm các phòng sâu hơn.

### 3.3. Một bản thiết kế, dùng cho cả hai bên

Sơ đồ hầm (tường, trần, cửa, đuốc, điểm sinh quái) là một file dữ liệu trong `packages/shared/src`. Client dựng hình từ đó, server dựng va chạm từ đó. Nhờ vậy tường nhìn thấy và tường chặn người luôn trùng nhau.

### 3.4. Quái dựng bằng code, thay được về sau

Mỗi loài có một hàm dựng riêng trong `apps/client/src/game/monsters/`. Loài chưa làm vẫn dùng kiểu thân cũ. Chỉ số, chiêu, chiều cao và vùng trúng đòn **không đổi**, nên cân bằng game giữ nguyên.

## 4. Chín loài quái

Mục tiêu là nhận ra loài từ 25 m chỉ qua bóng dáng, và đọc được đòn sắp đánh qua tư thế.

| Loài | Cao | Hình dáng | Cử động và báo đòn |
| --- | --: | --- | --- |
| Chuột khổng lồ | 0,6 m | Lưng gù, mõm nhọn, răng cửa, đuôi trụi dài | Chạy lon ton sát đất; chồm hai chân trước rồi cắn |
| Nhện khổng lồ | 1,2 m | 8 chân gập khớp, bụng to, 8 mắt, càng nọc | Chân bước so le; nhổm bụng lên trước khi phun tơ |
| Chất nhờn | 0,5 m | Khối nhớt trong, có lõi sáng và mảnh xương bên trong | Nhún co giãn khi đi; phồng lên trước khi phun axit; tách đôi khi chết |
| Rương bẫy | 1 m | Rương gỗ nẹp sắt; khi lộ mặt có răng, lưỡi và chân ngắn | Lúc giả dạng đứng yên như rương thật; mở nắp thật rộng trước khi nuốt |
| Kobold | 1 m | Bò sát nhỏ, mõm dài, sừng, đuôi, đèn mỏ, cuốc chim | Lom khom, ngó nghiêng; giơ cuốc quá đầu; hú gọi bầy |
| Bộ xương | 1,7 m | Xương sườn rỗng, hộp sọ, hàm rời, kiếm và khiên gỉ | Đi khựng từng nhịp; khi chết đổ rời thành đống xương |
| Thây ma | 1,75 m | Lệch vai, áo rách, một tay buông thõng | Lê một chân; đưa hai tay ra trước rồi vồ |
| Quỷ ăn xác | 1,7 m | Gầy, tay dài quá gối, móng lớn, lưng còng | Bò bốn chi khi đuổi, đứng dậy khi cào |
| Gargoyle | 1,5 m | Tượng đá có cánh, sừng, vết nứt phát sáng | Ngồi xổm bất động như tượng; xòe cánh rồi bổ nhào |

**Ngân sách mỗi con:** tối đa 4 lệnh vẽ và 6.000 tam giác khi gần; bản đơn giản 1 lệnh vẽ khi xa hơn 35 m. Để đạt mức này, thân mỗi con là một mesh có xương (`SkinnedMesh`) thay cho hàng chục mesh rời như hiện nay.

Năm loài chỉ hoạt động ban đêm (Bộ xương, Thây ma, Nhện, Gargoyle, Quỷ ăn xác). Trong hầm luôn tối, nên chúng sẽ có mặt cả ngày; ngoài trời vẫn giữ luật cũ.

## 5. Hầm ngục

Gò đất khoảng 94 × 112 m, cao 27 m. Hầm là hang tự nhiên: đường hầm uốn cong rộng 3–7 m, buồng bầu dục rộng từ 8 m (ngách cụt) tới 38 m (Đại động), trần cao 2,5–13 m. Nền lên xuống từ 0 tới 8,5 m: Ngã ba, Hầm mộ và Đại động ở thấp, Mỏ Kobold lưng chừng, Kho báu gần đỉnh.

Sơ đồ dưới đây chỉ cho thấy phòng nào nối với phòng nào:

```text
                     ┌──────────────────┐
                     │ 7. Đại động      │
                     │ Nhện, chỗ trùm   │
                     └────────┬─────────┘
   ┌───────────────┐   ┌──────┴───────┐   ┌───────────────┐
   │ 6. Kho báu    ├───┤ 5. Sảnh tượng├───┤ 4. Hầm mộ     │
   │ Rương bẫy     │   │ Gargoyle     │   │ Xương, Thây ma│
   └───────────────┘   └──────┬───────┘   │ Quỷ ăn xác    │
                              │           └───────┬───────┘
   ┌───────────────┐   ┌──────┴───────┐   ┌───────┴───────┐
   │ 3. Hang nhớt  ├───┤ 2. Ngã ba    ├───┤ 3b. Mỏ Kobold │
   │ Chất nhờn     │   │ Chuột        │   │ Kobold        │
   └───────────────┘   └──────┬───────┘   └───────────────┘
                       ┌──────┴───────┐
                       │ 1. Trạm buôn │  an toàn, có Goblin
                       └──────┬───────┘
                           Cửa hang
```

- **Độ khó theo dữ liệu quái mới:** Ngã ba và Hang nhớt cấp 1–15, Mỏ Kobold 15–45, Hầm mộ 35–105, Đại động 55–95 (trước khi có trùm), Sảnh tượng 100–145, Kho báu 115–160. Quỷ ăn xác cấp 160–200 chỉ có một con, ở góc sâu nhất của hầm mộ.
- **Hai đường vòng:** Ngã ba – Mỏ Kobold – Hầm mộ – Sảnh tượng, và Sảnh tượng – Đại động – Hốc tối – Kho báu. Hang nhớt có thêm một ngách cụt.
- **Hồi quái** theo cột `respawnSeconds` có sẵn (60–120 giây), và không hồi khi còn người chơi trong phòng đó.
- **Hầm dùng chung** cho mọi người trong shard, hợp với định hướng thế giới chung của GDD.
- **Luật chết giữ nguyên:** chết trong hầm vẫn rơi đồ như ngoài thế giới.

## 6. Các giai đoạn

Cỡ việc là so tương đối giữa các giai đoạn: S nhỏ, M vừa, L lớn. Mỗi giai đoạn là một nhánh và một PR riêng.

### Giai đoạn 1 — Khung quái mới và 3 loài mẫu (M)

- Tách `MonsterBody.ts` thành khung chung và hàm dựng theo loài; mỗi con là một mesh có xương để giảm lệnh vẽ.
- Làm Chuột, Nhện và Chất nhờn: ba dáng khác nhau nhất, đủ để thử khung.
- Trang xem quái: đứng yên, đi, báo đòn, trúng đòn, chết; dùng để chụp ảnh so sánh.
- Lệnh kiểm tra mới `qa:monsters`: dựng được mọi loài, đúng chiều cao trong dữ liệu (lệch tối đa 10%), chân chạm đất, trong ngân sách.

**Đạt khi:** `qa:monsters` đạt, 82 loài còn lại trông như cũ, và **bạn duyệt ảnh 3 loài mẫu** trước khi tôi làm tiếp.

**Tình trạng (23/12/2026): đã code xong, chờ duyệt ảnh 3 loài mẫu.**

- Mô hình được tạc bằng code trong `apps/client/scripts/creatures/`, nung thành file GLB có xương và ảnh bề mặt bằng `npm run build:creatures`. Muốn sửa dáng thì sửa code rồi dựng lại, không sửa file GLB.
- Cử động viết bằng code trong `apps/client/src/game/monsters/`. Trong lúc file GLB đang tải, quái tạm dùng thân kiểu cũ.
- Khi gần: Chuột 1 lệnh vẽ, Nhện 2, Chất nhờn 3; mỗi con 4.500–5.700 tam giác. Xa hơn 35 m: 1 lệnh vẽ và dưới 1.200 tam giác.
- Xem quái: chạy `npm run dev` rồi mở `/monsters.html`.
- Giao thức online có thêm trường tùy chọn `skill` để quái ra đúng thế đòn khi chơi online.

### Giai đoạn 2 — Sáu loài còn lại (M)

- Rương bẫy, Kobold, Bộ xương, Thây ma, Quỷ ăn xác, Gargoyle.
- Cảnh thử 14 con cùng lúc, đo trước và sau.

**Đạt khi:** đàn 14 con đứng gần tốn không quá 60 lệnh vẽ, chưa tính bóng (hiện khoảng 200–430), và bản online hiện đúng tư thế như bản chơi một mình.

**Tình trạng (24/12/2026): đã code xong 6 loài, chờ duyệt ảnh.** Đã thử cả chơi một mình lẫn online.

### Giai đoạn 3 — Hầm chơi được, hình còn thô (L)

- File sơ đồ hầm, tường và trần trên cả client lẫn server.
- Điểm bên trong hầm thuộc vùng 16; quái ngẫu nhiên của vùng 7 không sinh trong gò.
- Điểm sinh quái cố định theo phòng.
- Quái tìm đường quanh tường và chỉ phát hiện người chơi khi không bị tường che.
- Camera tự tiến gần khi vướng tường.
- Lệnh kiểm tra mới `qa:dungeon`: đi được tới mọi phòng, không lọt tường, quái đuổi tới nơi từ mọi phòng kề, hai lượt chạy cho cùng kết quả.

**Đạt khi:** `qa:dungeon`, `qa:server`, `qa:online` và `qa:world` đạt; hai người chơi online cùng vào hầm và thấy cùng một đàn quái. **Bạn đi thử và chốt sơ đồ** trước khi làm đẹp.

**Tình trạng: đã xong; bạn chốt sơ đồ ngày 24/12/2026.**

- Gò đất, tường, va chạm, tìm đường, camera và phần lớn trang trí đến từ nhánh công trình (PR 6). Giai đoạn này chỉ thêm phần còn thiếu.
- Mỗi phòng khai báo quái của mình trong `dens` của `wildMaze` (`packages/shared/src/structurePlans.ts`): tổng 29 con trong 7 phòng. Muốn đổi loài hay số lượng thì sửa ở đó rồi chạy `npm run qa:dungeon`.
- Quái hồi theo `respawnSeconds`, không hồi khi còn người trong phòng, và rời hầm rồi quay lại cũng không làm chúng hồi sớm.
- Theo ý bạn, hầm được vẽ lại cho ngoằn ngoèo, có dốc và phòng to nhỏ khác nhau. Mỗi buồng khai báo bằng `chamber(...)`, mỗi đường hầm bằng `tunnel(...)`; `packages/shared/src/caveField.ts` ghép chúng thành nền, trần và vách dùng chung cho va chạm, tìm đường và hình vẽ. Nền chỉ có một lớp, nên hai đường hầm không thể chui qua nhau, và không thể thấp hơn mặt đất ngoài gò.
- Theo ý bạn, tổ nhện cạnh Ngã ba đổi thành hang nhớt; toàn bộ nhện dồn về Đại động, chỗ của trùm. `qa:dungeon` giữ cho hai phòng cạnh Ngã ba không có quái quá cấp 50.
- Quái trong mọi hang động đi vòng qua cột, quan tài và đống quặng thay vì đứng kẹt.
- Trạm buôn có 6 Goblin (2 người bán, 2 lính gác, 2 dân). Họ chỉ đứng bán cho có cảnh, chưa mua bán được.
- Bảng tên quái không còn hiện xuyên tường hang; bản đồ nhỏ và banner ghi đúng tên hầm.
- `qa:server` có thêm ca hai người cùng vào hầm.

### Giai đoạn 4 — Làm đẹp hầm (L)

- Gò đất, cửa hang, đá, cột chống, mạng nhện, quan tài, ray mỏ, tượng, trạm buôn Goblin.
- Ánh sáng trong hầm: chặn ánh trời và mặt trời, đuốc, nấm phát sáng, sương thấp, bụi.
- Cây cỏ không mọc xuyên gò; bản đồ và banner hiện đúng tên hầm.

**Đạt khi:** giữ ngân sách của `PERF_BASELINE.md` trên GPU T500 (Medium ≤ 16,7 ms, High ≤ 33,3 ms) trong phòng đông quái nhất, và bạn duyệt ảnh chụp từng phòng.

**Tình trạng (24/12/2026): đã code xong, chờ bạn duyệt ảnh.**

- Mỗi phòng có màu đá, ánh sáng, đèn và sương riêng, khai báo trong bảng `MOODS` của `apps/client/src/world/structures/caveMoods.ts`. Đường hầm chuyển dần từ màu phòng này sang phòng kia.
- Ánh đuốc được tô sẵn lên đá lúc dựng hầm (`bakeCaveLight`), nên mọi ngọn đuốc đều sáng ở mọi khoảng cách, kể cả ở mức đồ họa Low, mà không tốn thêm đèn động. Trong hầm, ngày và đêm sáng như nhau.
- Đèn theo phòng: đuốc, đèn lồng mỏ, nến trên gò sọ, nấm phát sáng, tinh thể tím.
- Vật kim loại và ngọn lửa ở sát ống kính tan dần, nên đuốc không còn che màn hình.
- Đứng khuất cửa hầm thì cảnh ngoài trời và bóng nắng không được vẽ nữa (`renderFrame` trong `main.ts`, `outOfDaylight` trong `RegionLandmarks.ts`).
- Đo ở 1920×1080, thời gian GPU trung vị mỗi khung hình trong Hầm mộ, Đại động và Sảnh tượng: Medium 10–11 ms (ngân sách 16,7 ms), High 13–16 ms (ngân sách 33,3 ms). Nếu vẫn vẽ cảnh ngoài trời thì Medium thường mất 18–20 ms. Quanh cửa hầm và trạm buôn, nơi còn thấy bên ngoài, vẫn phải vẽ đủ.

### Giai đoạn 5 — Trùm và phần thưởng (M)

- Trùm có hai giai đoạn đánh, đòn báo trước rõ ràng, cửa phòng mở lại khi trùm hoặc cả nhóm chết.
- Rương thưởng do server quyết định, mỗi người chơi nhận một lần cho mỗi lần hạ trùm.

**Đạt khi:** `qa:dungeon` có ca hạ trùm; bot thử nhận thưởng hai lần thì bị server từ chối.

**Tình trạng (25/12/2026): đã code xong. Chỉ số và đồ rơi là bản nháp, chờ bạn duyệt.**

- **Trùm là Nhện hang chúa** (`spider_queen`), cấp 110–120, cao 4,2 m, đứng giữa Đại động cùng 4 Nhện khổng lồ, hồi sau 10 phút. Mô hình tạc riêng ở `apps/client/scripts/creatures/spiderQueen.ts`.
- **Giai đoạn 1:** Quật càng, Vồ mồi, Mưa nọc (3 vũng), Phun tơ. **Giai đoạn 2 (dưới nửa máu):** gầm và miễn sát thương 2,2 giây, nhanh hơn 25%, Mưa nọc dữ (6 vũng), Dậm tám chân, Gọi bầy (tối đa 4 nhện con, chết theo mẹ). Khai báo bằng cột `phases` của loài trong `data/game_data.json`, nên trùm sau dùng lại được.
- **Báo đòn:** mọi đòn mạnh báo trước ít nhất 0,8 giây. Vùng trúng hiện đỏ trên đất, trải theo dốc của nền hang; mưa nọc hiện đủ mọi vũng ngay từ đầu. Chơi online cũng thấy (sự kiện `bossTelegraph`).
- **Cửa:** tơ bịt hai lối vào sau 3 giây giao tranh, tan khi trùm chết hoặc khi không còn ai sống trong phòng; trường hợp sau trùm hồi đầy máu. Trùm chỉ đánh người trong phòng, nên bắn tỉa từ hành lang vô ích. Luật ở `packages/shared/src/bossArena.ts`, client dự đoán bằng đúng luật đó.
- **Rương:** hiện ra khi trùm chết, chờ 5 phút, bấm X để mở. Mỗi người góp sức nhận một phần riêng, gồm cả người chỉ hồi máu nhưng đứng trong phòng. Server giữ danh sách và từ chối lần thứ hai (`npm run qa:boss`).
- **Sửa kèm:** quái không còn kẹt vĩnh viễn ở góc đá lồi trong hang.

### Giai đoạn 6 — Các vùng cấp thấp còn lại (L, chia theo vùng)

Làm lần lượt, mỗi vùng một PR. Sau giai đoạn này có 36 trong 85 loài mang hình dáng riêng.

| Thứ tự | Vùng | Công trình làm lại | Loài mới |
| --: | --- | --- | --- |
| 1 | 7 Thảo Nguyên Hoang Dã | Thủ phủ Nanh Vàng | 10: Sói quỷ, Gấu đá, Lợn rừng, Ong sát thủ, Bọ khổng lồ, Mandragora, Tiểu linh, Thần dê, Lửng chó tinh, Centaur |
| 2 | 12 Cao Nguyên Đá Vụn | Hang Ogre | 3: Ogre lưu vong, Gargoyle trưởng thành, Cự nhân một mắt |
| 3 | 11 Thảo Nguyên Huyết Nguyệt | Doanh trại Huyết Nguyệt | 7: Tiểu quỷ, Đại tiểu quỷ, Sói quỷ bầy đêm, Ác thú, Manticore, Chó địa ngục, Thủ lĩnh Orc phản loạn |
| 4 | 19 Sa Mạc Cát Đỏ | Kim Tự Tháp Cát Đỏ | 5: Chimera, Xà vương, Gà quỷ, Chó ba đầu, Tiểu ác ma hoang |
| 5 | 15 Bờ Đông | Cảng Bờ Đông | 2: Người cá hoang, Mực khổng lồ |

**Tình trạng (24/12/2026): đã code xong cả 27 loài, chờ duyệt ảnh; phần công trình của 5 vùng chưa làm trong nhánh này.**

- Làm quái của cả 5 vùng trước, gộp một PR, vì các loài dùng chung bộ khung thân.
- Sói quỷ bầy đêm chưa có ảnh mẫu: dùng dáng của Sói quỷ, đổi màu lông và vết nứt.
- Loài thân dài như Xà vương có khung cắt riêng (`bounds` trong `creatures.ts`) để không biến mất khi thân đã ra khỏi màn hình mà đuôi vẫn còn.

### Chỉnh lại quái và thêm hai con rồng (24/12/2026)

Người dùng gửi một bộ mẫu để tham khảo hướng thiết kế: loại sinh vật, bảng màu, giáp và ánh sáng. Bộ mẫu không nằm trong repo; mọi mô hình vẫn dựng bằng code của dự án.

- **Hai con rồng mới có mô hình riêng:** Tiamat và Mạnh Chương (`mengzhang`). Mạnh Chương là loài mới trong dữ liệu; **chỉ số và đồ rơi là bản nháp, chờ duyệt**. Cả hai đã dựng lại sát mẫu hơn, mỗi con có khuôn mặt tạc riêng (`tiamatHead.ts`, `mengzhangHead.ts`): Tiamat bay đứng, trán giáp xanh ngọc, má xòe gai vàng, cánh rất rộng; Mạnh Chương có mặt phủ hoa văn, rễ vàng mọc gạc ngọc lục, bờm trắng nhiều lớp, thân vẽ ô triện vàng và xanh ngọc, cổ vòng cao rồi cúi đầu. Riêng hai con này có ngân sách tam giác bằng cỡ mẫu (46.090 và 53.358; nhìn từ xa khoảng 8.000 và 12.000), các trùm khác vẫn giữ mức 13.000. **Hình dáng mới đã được duyệt (24/12/2026)** và đã thử trong trận chơi một mình: mỗi con tốn thêm không quá 0,8 ms mỗi khung hình trên card NVIDIA T500.
- **Đã chỉnh 20 loài:** Manticore, Chimera, Chó ba đầu, Nhện khổng lồ, Xà vương, Sói quỷ, Sói quỷ bầy đêm, Gấu đá, Mực khổng lồ, Centaur, Thần dê, Tiểu ác ma hoang, Tiểu quỷ, Đại tiểu quỷ, hai loài Gargoyle, Thây ma, Quỷ ăn xác, Bộ xương, Thủ lĩnh Orc.
- **Giữ nguyên vì bộ mẫu không có con tương ứng rõ ràng:** các loài còn lại đã có mô hình.

## 7. Rủi ro

| Rủi ro | Cách xử lý |
| --- | --- |
| Quái dựng bằng code vẫn không đủ đẹp | Bạn duyệt 3 loài mẫu ở giai đoạn 1; không đạt thì đổi cách làm trước khi tốn công cho 6 loài còn lại |
| Quái kẹt ở góc tường | Đường đi tính sẵn theo ô từ sơ đồ hầm; `qa:dungeon` thử từ mọi phòng |
| Tìm đường làm server chậm | Chỉ chạy cho quái trong hầm; đo lại bằng `qa:load` và so với `SERVER_PERF_BASELINE.md` |
| Ánh trời lọt vào hầm | Làm thử một phòng ở đầu giai đoạn 4 trước khi dựng hết |
| Sửa trùng file với Antigravity | Báo trước nhánh và danh sách file; không giao việc trên `apps/client/src/game` và `packages/shared/src` cùng lúc |

## 8. Cần bạn chốt

Nếu bạn không có ý khác, tôi làm theo cột đề xuất.

| # | Câu hỏi | Đề xuất | Cần trước |
| --: | --- | --- | --- |
| 1 | Hầm nằm trong gò đất hay dịch chuyển xuống nơi riêng? | Trong gò đất | Giai đoạn 3 |
| 2 | Phòng đầu có trạm buôn Goblin an toàn không? | Có | Giai đoạn 3 |
| 3 | Hầm dùng chung hay riêng cho từng nhóm? | Dùng chung | Giai đoạn 3 |
| 4 | Trùm là con gì? | **Nhện hang chúa**, vì GDD đã nhắc tới và hợp với hang (đã làm) | Giai đoạn 5 |
| 5 | Chỉ số và đồ rơi của trùm | Tôi soạn bản nháp, bạn thêm vào file Excel đang làm, rồi tôi nhập lại vào game | Giai đoạn 5 |
| 6 | Ai code? | Tôi code, bạn duyệt ảnh và chơi thử | Giai đoạn 1 |

Giai đoạn 1 và 2 chỉ phụ thuộc câu 6, nên có thể bắt đầu ngay khi bạn duyệt.
