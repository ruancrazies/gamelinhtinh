# Hiệu năng Server Baseline — Hoàn tất Giai đoạn 2 (`SERVER_PERF_BASELINE`)

Tài liệu này ghi nhận kết quả đo tải nền (**chưa tối ưu, chưa đổi giao thức JSON `v2`**) của authoritative server Node.js/TypeScript (`apps/server/src/gameServer.ts`) chạy ở `30 Hz` mô phỏng (`33,33 ms/tick`) và `15 Hz` snapshot, làm căn cứ đối chiếu với **Cổng quyết định ngôn ngữ** cuối Giai đoạn 2.

Dữ liệu thô được lưu tại:
- Ma trận 10–200 bot (lượt 1): [`docs/baseline/server_load_metrics.json`](baseline/server_load_metrics.json)
- Ma trận kiểm chứng 100–200 bot (lượt 2, máy nguội): [`docs/baseline/server_load_100_200_recheck.json`](baseline/server_load_100_200_recheck.json)
- V8 CPU profile (100 bot tụ một chỗ & 100 bot tản): [`docs/baseline/server_cpu_profile_summary.json`](baseline/server_cpu_profile_summary.json)
- Bài ngâm 50 bot liên tục 30 phút: [`docs/baseline/server_soak_50bot_30m.json`](baseline/server_soak_50bot_30m.json)

---

## 0. Kết luận sau tối ưu (23/12/2026, giao thức v5)

**Quyết định: giữ TypeScript, mục tiêu 100 người mỗi shard.** Các mục từ 1 trở xuống là số đo cũ, trước khi tối ưu, giữ lại để so sánh.

| Kịch bản | Tick p50 / p99 / max (ms) | Dừng GC lâu nhất | RSS | Gửi mỗi người |
| --- | --- | --- | --- | --- |
| 10 bot, tụ | 1,1 / 2,7 / 3,8 | 1,4 ms | 248 MB | 4,9 KB/s |
| 10 bot, tản | 2,2 / 4,1 / 7,5 | 1,7 ms | 275 MB | 3,0 KB/s |
| 50 bot, tụ | 2,8 / 6,5 / 14,5 | 1,8 ms | 284 MB | 11,0 KB/s |
| 50 bot, tản | 5,6 / 9,1 / 14,5 | 3,0 ms | 345 MB | 3,0 KB/s |
| **100 bot, tụ** | 4,4 / **12,2** / 26,4 | 8,7 ms | 406 MB | 22,4 KB/s |
| **100 bot, tản** | 8,6 / **13,7** / 17,7 | 4,4 ms | 372 MB | 3,0 KB/s |
| 200 bot, tụ (tiến trình bot quá tải, chỉ để tham khảo) | 10,1 / 31,7 / 64,6 | 6,5 ms | 498 MB | 49,4 KB/s |
| 200 bot, tản | 15,2 / 23,2 / 37,4 | 4,8 ms | 470 MB | 3,0 KB/s |
| **Ngâm 30 phút, 100 bot, tản** | 9,1 / **14,7** / 81,6 | 18,9 ms | đỉnh 385 MB | 3,2 KB/s |

Dữ liệu: [`server_load_v5.json`](baseline/server_load_v5.json), [`server_soak_100bot_30m.json`](baseline/server_soak_100bot_30m.json). Server và bot chạy chung một laptop (mục 1), không qua mạng thật.

| Tiêu chí của cổng | Ngưỡng | Ở 100 người | Kết quả |
| --- | --- | --- | --- |
| Tick p99 | dưới 16,7 ms | 12,2 đến 14,7 ms | Đạt |
| Dừng do GC | dưới 100 ms, không thường xuyên | lâu nhất 18,9 ms, chiếm 0,58% thời gian | Đạt |
| Số người mỗi shard | 100 | 100 người trong 30 phút, không ai rớt | Đạt |
| Bộ nhớ | vừa máy 8 GB | dưới 0,5 GB mỗi shard | Đạt |

Khoảng dư về p99 chỉ còn 12 đến 27%. Ở 200 người thì p99 vượt ngưỡng, nên muốn đông hơn hãy thêm shard hoặc lớp trước khi nghĩ tới Rust. Cần đo lại trên VPS thật, vì CPU của VPS có thể yếu hơn.

**Những thay đổi tạo ra kết quả này** (100 bot tụ một chỗ: p99 từ 60,6 xuống 12,2 ms, băng thông từ 514 xuống 22 KB/s mỗi người):

1. Lưới không gian cho mọi phép tìm mục tiêu, và chỉ mục cho địa điểm khi tính độ cao.
2. Snapshot nhị phân chỉ gửi phần thay đổi, mã hóa một lần rồi dùng chung cho mọi người xem.
3. Người xem chia nhau các tick để nhận snapshot. Mỗi người vẫn nhận 15 Hz nhưng chi phí không dồn vào một tick (p99 18,1 xuống 12,2 ms khi tụ, 16,7 xuống 13,7 ms khi tản).

**Bộ nhớ khi chạy lâu.** Bài ngâm cho thấy heap tăng khoảng 22 MB/giờ. So hai ảnh chụp heap thì phần lớn là mảng số đo của script và mã JIT. Phần thuộc về game là `SpatialGrid` giữ lại mọi ô từng có người đi qua; đã sửa **sau** bài ngâm. Chưa có bài ngâm nhiều ngày, nên hãy theo dõi cảnh báo `MemoryHigh` trong beta.

---

## 1. Cấu hình máy đo & phương pháp

| Hạng mục | Giá trị thực tế |
| --- | --- |
| **Hệ điều hành** | Windows (`win32 10.0.26300`, x64) |
| **CPU** | 11th Gen Intel(R) Core(TM) i5-1135G7 @ 2.40 GHz (4 nhân vật lý / 8 luồng logic, laptop TDP 15–28 W) |
| **RAM hệ thống** | 15,73 GB |
| **Runtime** | Node.js `v24.22.1` (V8), `ws@8.23.4`, chạy qua `tsx` |
| **Kiến trúc đo** | **Hai tiến trình OS tách biệt** (`apps/server/scripts/loadTestServer.ts` + `apps/server/scripts/loadTestBots.ts`) qua `ws://127.0.0.1:<ephemeral>` |
| **Cấu hình server** | `tickHz = 30`, `snapshotHz = 15`, `interestCellSize = 100 m`, `interestRadius = 180 m`, `maxAlivePerPlayer = 14`, `maxAliveGlobal = 14 × maxPlayers`, 144 tile địa hình + collider Hub City & landmarks |
| **Hành vi bot** | Chạy vòng gửi 30 Hz bù trôi, cấp 35; di chuyển/chạy nhanh/nhảy/né, áp sát đánh cận chiến và dùng ma pháp (Hỏa Cầu, Ma Lực Đạn, Phun Lửa, niệm Lưu Tinh Hỏa) lên quái sinh tự nhiên |
| **Hai kiểu phân bố** | **`clustered` (tụ một chỗ):** tất cả bot sinh cùng 1 điểm ngoài thành `(650, 650)` trong bán kính `180 m` chung ~14–15 quái.<br>**`spread` (tản khắp bản đồ):** bot sinh xoay vòng trên các điểm đất khô có bảng sinh quái, khoảng cách cặp đôi tối thiểu **`480 m`** (> 2× `interestRadius` và > 2× `despawnDist`), mỗi bot kích hoạt ~14 quái riêng |
| **Thời lượng ma trận** | Mỗi kịch bản chạy cặp tiến trình mới hoàn toàn: `10 s` khởi động (để quái sinh đủ) + `25 s` đo ổn định (~750 tick ở 30 Hz) |
| **Giám sát nghẽn bot** | Tự động gắn cờ `[BOT NGHẼN]` nếu tiến trình bot dùng `≥ 80%` 1 luồng CPU, event-loop p99 `≥ 30 ms`, hoặc tốc độ gửi tụt `< 26 Hz/bot` — tách bạch rõ để không tính nhầm vào số của server |

Lệnh tái lập:
```bash
npm run qa:load
npx tsx apps/server/scripts/qaServerLoad.ts --suite profile
npm run qa:soak
```

---

## 2. Kết quả ma trận đo tải (10, 50, 100, 200 bot)

> **Lưu ý về lượt 1 vs lượt 2 ở mốc 100–200 bot:** Ở lượt chạy liền mạch đầu tiên (`server_load_metrics.json`), sau 4 kịch bản liên tiếp CPU laptop i5-1135G7 gặp hiện tượng giảm xung nhiệt/tranh chấp máy đo khiến `100bot_clustered` và `100bot_spread` bị tụt nhịp sớm (`botElDelayP99` vọt lên `36–90 ms`). Lượt kiểm chứng máy nguội (`server_load_100_200_recheck.json`) tái hiện số ổn định, khớp sát với lượt `profile` và không bị nghẽn bot ở mốc 100 bot. Bảng chính dưới đây dùng số sạch không bị nghẽn máy đo cho mốc 10, 50 (lượt 1) và 100, 200 (lượt 2), đồng thời ghi chú minh bạch cả số lượt 1 ngay bên dưới.

### 2.1. Kiểu `clustered` (tụ một chỗ — mọi người nhìn thấy nhau, ~14–15 quái)

| Bot | Quái sống TB | Tick p50 / p99 / max (ms) | Tick trễ `>33,3ms` / `>16,7ms` / lịch trễ | GC (lần / p99 / max / tổng ms) | Bộ nhớ Peak RSS / HeapUsed (MB) | Tx mỗi người (B/s) | Tổng băng thông ra | CPU Server / Bot | Trạng thái đo |
| ---: | ---: | --- | --- | --- | --- | ---: | ---: | --- | --- |
| **10** | 14,1 | `1,68` / `5,28` / `15,80` | `0` / `0` / `0` | `69×` / `2,75` / `2,75` / `34,9` | `238,0` / `28,7` | `110.412` | `1,10 MB/s` (`8,83 Mbps`) | `10,4%` / `5,6%` | Sạch (`30,0 Hz`) |
| **50** | 15,3 | `7,02` / `19,43` / `21,17` | `0` / `44` / `0` | `121×` / `2,30` / `3,32` / `81,8` | `283,9` / `44,1` | `295.261` | `14,76 MB/s` (`118,10 Mbps`) | `29,9%` / `22,3%` | Sạch (`30,0 Hz`), p99 > 16,7 ms |
| **100** | 15,4 | `19,70` / `60,60` / `76,77` | `153` / `374` / `126` | `151×` / `4,10` / `4,10` / `135,4` | `358,0` / `81,9` | `514.061` | `51,41 MB/s` (`411,25 Mbps`) | `65,9%` / `57,6%` | Sạch (`29,4 Hz`), quá tải `snapshots` |
| **200*** | 14,5 | `50,00` / `243,18` / `259,47` | `137` / `169` / `59` | `136×` / `4,28` / `4,35` / `146,6` | `378,6` / `98,7` | `386.856`* | `77,37 MB/s` (`618,97 Mbps`)* | `86,6%` / **`86,2%`** | **[BOT NGHẼN — không tính là số thuần của server]** |

\* **Ghi rõ nghẽn tiến trình bot ở `200bot_clustered`:** Tiến trình bot đơn luồng phải giải mã (`JSON.parse`) `~77 MB/s` (`619 Mbps`) bản tin snapshot JSON (`200 × 200` bản ghi người chơi mỗi khung), khiến CPU tiến trình bot đạt **`86,2%`** (lượt 1: **`90,4%`**, `botHz` tụt còn **`11 Hz`**, `botElDelayP99 = 101–924 ms`). Áp lực đọc TCP ngược (backpressure) từ tiến trình bot làm `writev` trên server bị chậm theo, đồng thời server chỉ gửi được `10,7 Hz` tick (`~5,3 Hz` snapshot) nên băng thông thực tế bị kìm xuống dưới mức lý thuyết (~`1,7 Gbps` nếu giữ đủ `15 Hz`). **Không coi các con số tick `243–847 ms` ở `200bot_clustered` là hiệu năng thuần của server** — nhưng ngay cả khi tách hẳn bot sang máy khác, riêng chi phí `JSON.stringify` `O(N²)` tại `100` bot đã tốn `14,5 ms` trung bình (`74%` tick), nên ở `200` bot tụ một chỗ chắc chắn server vẫn vượt ngân sách `33,3 ms` vì băng thông và tuần tự hóa bậc hai.

*(Tham chiếu lượt 1 có giảm xung nhiệt/nghẽn máy đo: `100bot_clustered` đạt p50/p99 = `30,72 / 214,64 ms`, `botCPU = 71,9%`, `botElP99 = 90,2 ms` [BOT NGHẼN]; `200bot_clustered` đạt p50/p99 = `177,03 / 846,55 ms`, `botCPU = 90,4%`, `botHz = 11,0` [BOT NGHẼN].)*

### 2.2. Kiểu `spread` (tản khắp bản đồ — cách nhau ≥ 480 m, ~14 quái/người)

| Bot | Quái sống TB (Đỉnh) | Tick p50 / p99 / max (ms) | Tick trễ `>33,3ms` / `>16,7ms` / lịch trễ | GC (lần / p99 / max / tổng ms) | Bộ nhớ Peak RSS / HeapUsed (MB) | Tx mỗi người (B/s) | Tổng băng thông ra | CPU Server / Bot | Trạng thái đo |
| ---: | ---: | --- | --- | --- | --- | ---: | ---: | --- | --- |
| **10** | 143,4 (145) | `2,60` / `6,11` / `7,34` | `0` / `0` / `0` | `83×` / `2,61` / `2,61` / `63,6` | `273,7` / `42,1` | `66.446` | `0,66 MB/s` (`5,32 Mbps`) | `10,8%` / `4,6%` | Sạch (`30,0 Hz`) |
| **50** | 701,1 (706) | `13,70` / `26,20` / `45,22` | `4` / `180` / `6` | `178×` / `4,02` / `4,73` / `203,8` | `364,0` / `82,6` | `65.960` | `3,30 MB/s` (`26,38 Mbps`) | `52,4%` / `12,0%` | Sạch (`30,0 Hz`), p99 > 16,7 ms |
| **100** | 1.415,1 (1.435) | `28,80` / `47,31` / `66,27` | `230` / `731` / `392` | `455×` / `3,70` / `3,93` / `379,9` | `388,9` / `79,2` | `64.830` | `6,48 MB/s` (`51,86 Mbps`) | **`99,4%`** / `17,3%` | Sạch (`29,3 Hz`), bão hòa 1 nhân server |
| **200** | 2.416,2 (2.529) | `101,19` / `177,05` / `184,83` | `184` / `184` / `49` | `430×` / `2,58` / `6,57` / `324,5` | `403,7` / `94,9` | `15.003`† | `3,00 MB/s` (`24,00 Mbps`)† | **`90,5%`** / `22,2%` | Sạch (không nghẽn bot), server tụt còn `7,4 Hz` |

† Ở `200bot_spread`, tiến trình bot chỉ dùng `22,2%` CPU và giữ nguyên `30,04 Hz` (`botConstrained = false`) — đây là **giới hạn thuần của server** khi mô phỏng `2.416` quái cùng lúc. Băng thông ra giảm còn `15 KB/s/người` chỉ vì tốc độ tick server tụt từ `30 Hz` xuống `7,38 Hz` (~3,7 snapshot/giây thay vì 15); nếu chạy đủ 30 Hz thì băng thông `spread` luôn tuyến tính cố định `~65 KB/s/người` (`~104 Mbps` cho 200 người) nhờ `SparseInterestGrid`.

*(Tham chiếu lượt 1: `100bot_spread` rơi vào vòng xoáy quá tải + giảm xung nhiệt máy đo: `p50/p99 = 163,72 / 314,58 ms`, `4,87 Hz`, `botElP99 = 35,98 ms`; `200bot_spread` đạt `p50/p99 = 138,89 / 220,13 ms`, `5,67 Hz`, `botCPU = 20,1%`.)*

### 2.3. Phân rã thời gian từng pha trong `GameServer.tickOnce()` (trung bình ms/tick)

| Kịch bản | `inputs` (ms) | `worldStep` (ms / %) | `events` (ms / %) | `snapshots` (ms / %) | Tổng TB (ms) |
| --- | ---: | --- | --- | --- | ---: |
| `10bot_clustered` | 0,046 | `0,952` (50,7%) | `0,168` (8,9%) | `0,711` (37,9%) | 1,877 |
| `50bot_clustered` | 0,082 | `2,400` (30,5%) | `0,760` (9,7%) | **`4,622` (58,8%)** | 7,864 |
| `100bot_clustered` | 0,083 | `3,930` (20,0%) | `1,057` (5,4%) | **`14,533` (74,1%)** | 19,603 |
| `10bot_spread` | 0,046 | **`1,929` (70,2%)** | `0,185` (6,7%) | `0,589` (21,4%) | 2,749 |
| `50bot_spread` | 0,075 | **`11,077` (78,9%)** | `0,486` (3,5%) | `2,394` (17,1%) | 14,032 |
| `100bot_spread` | 0,065 | **`24,898` (84,1%)** | `0,538` (1,8%) | `4,118` (13,9%) | 29,619 |
| `200bot_spread` | 0,191 | **`97,017` (90,9%)** | `1,180` (1,1%) | `8,316` (7,8%) | 106,704 |

---

## 3. Bài ngâm 50 bot liên tục 30 phút (theo dõi rò rỉ bộ nhớ)

Chọn kịch bản **`50bot_spread`** (`~701` quái sống liên tục sinh/chiến đấu/chết/rơi đồ/phóng đạn/Bỏng, 50 bot đi/đánh/dùng chiêu ở 30 Hz, không bị nghẽn bot) để kiểm tra rò rỉ bộ nhớ trên mọi bảng dữ liệu của `WorldSim`, `MonsterSim`, `SpellSim` và `GameServer`.

### 3.1. Tổng hợp toàn bộ phiên ngâm (`53.818` tick hoạt động = `29,9` phút mô phỏng thật)

> **Ghi nhận sự kiện máy đo:** Giữa phút 2 và phút 19 (`t = 120 s` → `1143,9 s`), Windows tự tạm nghỉ hệ thống **`1.023,9 s` (~17 phút)**. Sau khi tỉnh dậy, toàn bộ 50 kết nối WebSocket vẫn sống nguyên (`0` ngắt kết nối, `0` lỗi rate-limit) và chạy liên tục thêm **27 phút không nghỉ** đến đủ `54.000` nhịp gửi bot (`2.700.000` input, `1.345.450` snapshot, `262.989` sự kiện sát thương, `8.010` quái bị hạ, `5,97 GB` dữ liệu gửi ra). Do khoảng nghỉ OS nằm trong tổng thời gian tường (`2.813 s`), tốc độ trung bình hoạt động thật được tính trên `1.793,9 s` (`53.818 / 30 Hz`).

| Chỉ số | Giá trị đo được |
| --- | --- |
| **Tổng tick / input / snapshot** | `53.818` tick · `2.700.000` input · `1.345.450` snapshot · `8.010` lượt hạ quái |
| **Kết nối cuối phiên / ngắt / rate-limit** | `50 / 50` kết nối · `0` disconnect · `0` `rate_limited` |
| **Tick p50 / p95 / p99 / max** | `11,79 ms` / `19,15 ms` / `31,65 ms` / `381,21 ms` *(đỉnh `381 ms` xảy ra lúc tỉnh sau OS sleep)* |
| **Phân rã pha TB (p99)** | `inputs 0,06 ms` · `worldStep 9,79 ms (p99 23,87 ms)` · `events 0,34 ms` · `snapshots 2,23 ms (p99 9,23 ms)` |
| **Tick trễ (`>33,3 ms` / `>16,7 ms`)** | `416` tick (`0,77%`) / `5.335` tick (`9,91%`) |
| **GC (toàn phiên)** | `12.864` lần (`10.950` minor, `957` major, `957` khác) · **p50 `0,66 ms` · p99 `2,85 ms`** · max `144,33 ms` (`5` lần >50 ms, `2` lần >100 ms — xảy ra quanh đợt tỉnh giấc OS) · tổng GC `11,09 s` (`0,62%` thời gian chạy thật) |
| **Băng thông (tính trên 1.794 s hoạt động)** | **`66.532 B/s/người`** · tổng **`3,33 MB/s` (`26,61 Mbps`)** (tổng `5,97 GB`) |
| **Quái sống TB** | `700,8` con (ổn định quanh `696–709` suốt 30 phút) |

### 3.2. Diễn biến bộ nhớ (lấy mẫu mỗi 30 giây, phân tích 5 khối 5,5 phút liên tục sau khi tỉnh giấc)

| Khối thời gian (sau `t = 1204 s`, chạy liên tục) | `HeapUsed` min / TB / max (MB) | `HeapTotal` TB (MB) | `RSS` TB (MB) | `External` (MB) | `winP99` TB (ms) |
| --- | --- | ---: | ---: | ---: | ---: |
| Idle nền (0 bot, đã nạp 144 tile + collider) | `19,97` | — | `219,73` | `~140,9` | — |
| Khởi đầu (`t = 0..120 s`, 5 mẫu) | `38,32` / `56,95` / `82,59` | `157,40` | `360,85` | `140,88` | `20,14` |
| **Khối 1** (`1204..1504 s`, 11 mẫu) | `22,87` / `54,87` / `83,18` | `158,41` | `282,32` | `140,88` | `20,25` |
| **Khối 2** (`1534..1834 s`, 11 mẫu) | `20,18` / `49,10` / `84,35` | `160,03` | `264,79` | `140,88` | `17,84` |
| **Khối 3** (`1864..2164 s`, 11 mẫu) | `20,97` / `42,94` / `72,36` | `161,08` | `260,97` | `140,88` | `18,85` |
| **Khối 4** (`2194..2494 s`, 11 mẫu) | `34,03` / `60,01` / `79,88` | `163,98` | `304,24` | `140,88` | `19,77` |
| **Khối 5** (`2524..2813 s`, 11 mẫu) | `30,48` / `56,10` / `90,04` | `166,90` | `284,81` | `140,88` | `27,03` |
| Kết thúc (`t = 2813,2 s`) | `62,85` (đỉnh `90,04`) | `166,26` | `280,77` (đỉnh `365,20`) | `140,88` | `20,19` |

**Kết luận theo dõi bộ nhớ 30 phút:**
1. **Không có rò rỉ bộ nhớ gameplay nghiêm trọng (không tăng mất kiểm soát):**
   - `External` (buffer địa hình & mạng) đứng yên tuyệt đối **`140,87–140,96 MB`** suốt 30 phút (biến thiên `< 0,1 MB`).
   - `RSS` kết thúc ở **`280,8 MB`**, thấp hơn lúc khởi đầu (`343,9 MB`, đỉnh `365,2 MB`), dao động ổn định `256–312 MB`.
   - `HeapUsed` dao động dạng răng cưa sạch `20–90 MB` theo chu kỳ major GC; mọi `Map`/`Set` thực thể (`MonsterSim.byId`, `MonsterSim.dots`, `SpellSim.burning`, `WorldSim.players`) đều được dọn đúng sau `8.010` lượt diệt quái.
2. **Có một độ dốc tăng nhẹ trên `HeapTotal` (`+8,5 MB` trong 27 phút chạy liên tục, `158,4 → 166,9 MB`) và đáy `HeapUsed` (`~20 → 30 MB`), xuất phát từ 2 nguồn cụ thể:**
   - **Nguồn thật trong `GameServer` (`apps/server/src/gameServer.ts:101, 521`):** mảng `this.tickDurationsMs.push(durMs)` **không giới hạn kích thước** — tích lũy toàn bộ `53.818` số thực (`~0,43 MB` trong 30 phút, tức ~`20 MB/ngày` nếu chạy server dài ngày, và làm `getMetrics()` sort toàn mảng ngày càng chậm). Cần đổi sang ring buffer cố định (ví dụ `1.800` mẫu gần nhất = 60 giây).
   - **Nguồn từ chính script đo (`apps/server/scripts/loadTestServer.ts`):** lưu toàn bộ `5` mảng per-tick (`5 × 53.818` số ≈ `2,15 MB`) + `12.864` mẫu `gcSamples` (`~1,2 MB`) ≈ **`~3,4 MB`** cố tình giữ lại đến cuối phiên để tính phân vị chính xác, cộng với phần phình phân mảnh vùng nhớ old-space bình thường của V8.

---

## 4. Đối chiếu "Cổng quyết định ngôn ngữ" (cuối Giai đoạn 2)

Theo `docs/Kế hoạch xây dựng server — game thế giới mở nhiều người chơi.md`, 4 tiêu chí cổng ngôn ngữ được đánh giá **sau khi tối ưu TypeScript** (không cấp phát trong vòng tick, tái dùng đối tượng, mỗi shard 1 tiến trình). Bảng dưới đối chiếu **trạng thái hiện tại (trước tối ưu)** để làm mốc chuẩn:

| Tiêu chí trong Kế hoạch | Ngưỡng | Kết quả đo hiện tại (chưa tối ưu) | Đánh giá sơ bộ |
| --- | --- | --- | --- |
| **1. Tick p99** | `< 16,67 ms` (½ ngân sách 30 Hz) | **10 bot:** `5,28 ms` (tụ) / `6,11 ms` (tản) — **Đạt**<br>**50 bot:** `19,43 ms` (tụ) / `26,20 ms` (tản) — **Vượt nhẹ**<br>**100 bot:** `60,60 ms` (tụ) / `47,31 ms` (tản) — **Trượt**<br>**200 bot:** `177,05 ms` (tản) — **Trượt** | **Chưa đạt ở ≥ 50 bot**, nhưng 75–90% chi phí là lỗi thuật toán `O(N²)` / `O(M×P)` và `JSON.stringify` (xem mục 5), không phải giới hạn CPU của V8 |
| **2. Dừng do GC** | Không xảy ra thường xuyên & không vượt dung sai né (`100–150 ms`) | Ma trận 10–200 bot: **GC p99 `2,3–4,3 ms`, max `2,6–6,6 ms`** (`0` lần > 50 ms).<br>Ngâm 30 phút (50 bot, `12.864` lần GC): **GC p99 `2,85 ms`**, chỉ `2` lần > 100 ms (`max 144,3 ms`, quanh sự kiện OS sleep), tổng GC chỉ `0,62%` thời gian chạy | **ĐẠT** — V8 GC hoàn toàn không phải điểm nghẽn ngay cả trước khi tối ưu cấp phát |
| **3. Số người mục tiêu mỗi shard** | Đạt mục tiêu thiết kế mỗi shard (chưa chốt; `MAX_PLAYERS_PER_ZONE` tạm là 100) | Chưa tối ưu: giữ ổn định `30 Hz` đến **`~50` bot** (`p50 = 7–13,7 ms`), sụp nhịp ở **`100` bot** (`p99 = 47–61 ms`) | **Chưa đạt mốc 100 bot trước tối ưu** — cần tối ưu 3 điểm nghẽn ở mục 5 rồi đo lại mới chốt cổng |
| **4. Bộ nhớ mỗi thực thể** | Không vượt giới hạn máy (VPS khởi điểm 8 GB RAM) | Nền idle (144 tile địa hình + collider): **`220 MB` RSS** (`18–20 MB` HeapUsed).<br>Tải đỉnh `200bot_spread` (`200` người + `2.529` quái = `2.729` thực thể): **`403,7 MB` RSS** (`+181,8 MB` so với nền ≈ **`~67 KB/thực thể`** RSS, **`~29 KB/thực thể`** HeapUsed) | **ĐẠT DƯ SỨC** — dưới `5%` RAM máy 8 GB ngay cả ở 200 người + 2.500 quái |

### Nhận định cổng ngôn ngữ ở thời điểm hiện tại
- **Quyết định tạm thời: GIỮ TypeScript/Node.js — CHƯA port sang Rust/WASM.**
- **Lý do có số đo:**
  1. Hai tiêu chí đặc thù của runtime quản lý bộ nhớ (**GC pause** `p99 = 2,85 ms` và **RAM** `~404 MB` cho `2.729` thực thể) đều **đạt rất tốt**.
  2. Nguyên nhân trượt tick p99 ở 50–200 bot **không đến từ tốc độ tính toán thuần của V8**, mà đến từ **3 điểm nghẽn kiến trúc & thuật toán** (mục 5) khiến độ phức tạp leo thang bậc hai (`O(N²)` khi tuần tự hóa snapshot tụ đông và `O(M × P)` khi quét mục tiêu / tính chiều cao địa hình lặp lại). Port nguyên thiết kế đó sang Rust vẫn sẽ kẹt ở băng thông `411 Mbps` cho 100 người và độ phức tạp bậc hai.
  3. Cần thực hiện đợt tối ưu TypeScript (đúng như ghi chú trong Kế hoạch: *"đo ở 10, 50, 100 và 200 bot sau khi đã tối ưu"*) rồi chạy lại đúng bộ script `qa:load` này để ra quyết định cổng cuối cùng.

---

## 5. Ba điểm nghẽn lớn nhất (có số đo) & đề xuất cách sửa

Dữ liệu trích trực tiếp từ phân rã pha `tickOnce()` và V8 CPU Profiler (`docs/baseline/server_cpu_profile_summary.json`, chu kỳ lấy mẫu `250 µs`):

### Điểm nghẽn #1: Tuần tự hóa JSON & gửi snapshot lặp lại `O(N²)` khi đông người tụ một chỗ
- **Số đo:**
  - Ở `100bot_clustered`, pha `broadcastSnapshots` chiếm **`74,1%` thời gian tick** (`14,53 ms` TB trên tổng `19,60 ms`), riêng `serializeMessage` (`JSON.stringify`) chiếm **`46,4%` self-time** (`4.381 ms`) và `writev` (`ws.send`) chiếm **`13,9%` self-time** (`1.313 ms`) — tổng **`60,3%` toàn bộ CPU server** chỉ để đóng gói và đẩy JSON!
  - Băng thông ra phình bậc hai theo số người tụ trong `180 m`: `10` bot = `8,8 Mbps` → `50` bot = `118,1 Mbps` (`295 KB/s/người`) → `100` bot = **`411,25 Mbps` (`514 KB/s/người`)**! Mỗi nhịp `15 Hz`, server gọi `JSON.stringify` lại toàn bộ danh sách `100` người chơi **100 lần độc lập** (150.000 đối tượng JSON/giây), đồng thời gửi đầy đủ mọi trường ít đổi (`name`, `maxHp`, `maxMp`, `level`, `exp`, `defId`...) 15 lần mỗi giây.
- **Đề xuất cách sửa (chưa làm trong bước này):**
  1. **Tách `selfState` khỏi phần chung và cache chuỗi/buffer từng thực thể mỗi snapshot tick:** serialize mỗi `PlayerSnapshot`/`MonsterSnapshot` **đúng 1 lần** (`O(N)` thay vì `O(N²)`), rồi ghép payload cho từng người nhận (cắt ngay ~70–85% CPU `JSON.stringify` mà chưa cần đổi giao thức).
  2. **Chuyển giao thức snapshot sang nhị phân (binary `ArrayBuffer` + lượng tử hóa `int16`/`uint16`) kèm delta-compression** (chỉ gửi `name`/`defId`/`maxHp` khi thực thể mới vào tầm nhìn, chỉ gửi vị trí/máu/hành động khi thay đổi) — dự kiến giảm băng thông **`8–15×`** (từ `514 KB/s` xuống `< 40–60 KB/s/người` ở 100 người tụ đông).
  3. **Giới hạn mật độ hiển thị / giảm tần số cập nhật cho thực thể ở xa** (ví dụ `15 Hz` trong `40 m`, `5 Hz` ở `40–180 m`, trần số người chơi gửi chi tiết trong khu tụ đông).

### Điểm nghẽn #2: Quét mục tiêu toàn cục tuyến tính `O(M × P)` và `O(P × (M + P))` không dùng chỉ mục không gian trong `WorldSim` / `MonsterSim` / `SpellSim`
- **Số đo:**
  - Ở `100bot_spread` (`1.415` quái), `worldStep` chiếm **`84,1%` thời gian tick** (`24,90 ms` TB); đến `200bot_spread` (`2.416` quái), `worldStep` vọt lên **`97,02 ms` (`90,9%` tick)** — tăng **`~3,9×`** khi số thực thể chỉ tăng **`~1,9×`** (đặc trưng rõ của độ phức tạp bậc hai!).
  - Trong V8 CPU profile của `prof_100bot_spread`, nhóm quét tuyến tính chiếm trực tiếp **`> 28%` tổng CPU server**:
    - `MonsterSim.updateIdle` (`9,7%` self / `17,0%` total — mỗi quái duyệt toàn bộ mảng `alivePlayers` để dò aggro)
    - `MonsterSim.nearestDistanceToPlayers` (`6,8%` self — mỗi quái chưa aggro duyệt lại toàn bộ `orderedPlayers` mỗi tick để kiểm tra `despawnDist`)
    - `SpellSim.step` / `updateProjectiles` (`13,1%` total, trong đó `distanceToBody` `5,8%` self + `eligibleTargets` `1,8%` self — mỗi viên đạn duyệt toàn bộ `1.500+` thực thể trên cả bản đồ!)
    - `WorldSim.step` gọi `buildTargets = () => [...this.monsters.monsters, ...orderedPlayers]` **bên trong vòng lặp từng người chơi** (`packages/shared/src/worldSim.ts:204, 216`) — sao chép `1.500–2.600` phần tử × `100–200` người chơi = **`150.000–520.000` tham chiếu/tick**, và `PlayerSim` quét tuyến tính toàn mảng đó cho aim-assist & cận chiến (`playerSim.ts` anonymous `4,3%` self).
- **Đề xuất cách sửa (chưa làm trong bước này):**
  1. **Dùng lưới không gian (`SparseInterestGrid` chuyển sang `packages/shared/src` hoặc lưới tái dùng không cấp phát)** ngay trong `WorldSim.step()`: xây 1 lần đầu tick cho `players` và `monsters`, thay mọi vòng lặp duyệt toàn bản đồ trong `MonsterSim` (aggro, despawn, kỹ năng), `PlayerSim` (aim-assist, cận chiến) và `SpellSim` (đạn, nổ lan) bằng `queryRadius` cục bộ.
  2. **Xóa `buildTargets()` trong vòng lặp `for (const player of orderedPlayers)`** — chỉ truyền danh sách mục tiêu lân cận (hoặc truy vấn lưới theo bán kính `35 m`).
  3. **Giảm tần số kiểm tra `despawnDist` và dò aggro của quái `idle`** (ví dụ mỗi 5–10 tick lệch pha theo `monsterId`, thay vì 30 lần/giây cho cả `2.400` con quái đang đứng yên).

### Điểm nghẽn #3: Truy vấn độ cao địa hình + lặp `WORLD_SITES` mỗi tick cho mọi quái và người chơi
- **Số đo:**
  - Trong V8 CPU profile `prof_100bot_spread`, riêng chuỗi tính độ cao mặt đất chiếm tới **`24,5%` total-time** (`getWalkableSurfaceHeight` `3.279 ms`), trong đó:
    - `applySitesAnalyticWorld` (`packages/shared/src/worldTerrain.ts`) chiếm **`11,0%` self-time** (`1.468 ms` — đứng #1 self-time của toàn server khi tản!) vì mỗi lần gọi `getRegionalHeight(x, z)` lại duyệt toàn bộ mảng `WORLD_SITES` bằng `Math.hypot` dù địa điểm ở cách xa hàng chục km;
    - `getRegionalHeight` chiếm **`7,6%` self-time** (`1.019 ms`), `meshLandmarks.samplesAt` chiếm **`2,6%` self-time**, `worldRivers.sample` chiếm **`1,5%` self-time**;
    - `MonsterSim.syncY` một mình chiếm **`11,9%` total-time** và `PlayerSim.tryMove` / `walkPhysics.moveHorizontal` chiếm **`9,9%` total-time**.
  - Thậm chí ở `prof_100bot_clustered` (chỉ có 14 quái), `applySitesAnalyticWorld` + `getRegionalHeight` vẫn nằm trong top 5 (`8,5%` self-time).
- **Đề xuất cách sửa (chưa làm trong bước này):**
  1. **Chỉ gọi `syncY` khi quái thật sự di chuyển** (`dx !== 0 || dz !== 0`), không tính lại độ cao 30 lần/giây cho quái đứng yên (`idle` đang chờ / `dead` / `windup`).
  2. **Tiền xử lý / lập chỉ mục không gian cho `WORLD_SITES` và `meshLandmarks`** (hoặc bake sẵn phẳng hóa `site` vào dữ liệu tile 4 m / kiểm tra AABB nhanh trước khi vào `applySitesAnalyticWorld` — khi ngoài bán kính mọi site sẽ thoát `O(1)` ngay lập tức thay vì lặp toàn bộ danh sách site và gọi `Math.hypot`).
  3. **Thêm cache độ cao ngắn hạn theo ô nhỏ hoặc tránh gọi lặp `getWalkableSurfaceHeight` nhiều lần** cho cùng một `(x, z)` trong cùng một tick (hiện `walkPhysics` và `MonsterSim` có thể gọi lại độ cao cùng điểm nhiều lần trong 1 bước).

*(Phát hiện phụ từ bài ngâm 30 phút cần sửa kèm khi tối ưu: đổi `GameServer.tickDurationsMs` từ mảng tăng vô hạn sang ring buffer cố định để tránh tích lũy ~20 MB/ngày.)*
