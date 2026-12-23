# Kế hoạch xây dựng server — game thế giới mở nhiều người chơi

Cập nhật 20/12/2026 · Dựa trên GDD (bản 20/12) và mã nguồn trong src.zip · Ước lượng thô cho một lập trình viên chính

## Tiến độ (cập nhật 23/12/2026)

| Phần | Trạng thái | Bằng chứng |
| --- | --- | --- |
| Cổng 0, giai đoạn 1, giai đoạn 2 | Xong | `qa:damage`, `qa:spells`, `qa:data`, `qa:replay`, `headless-smoke`, `qa:server` |
| Cổng ngôn ngữ | **Giữ TypeScript**, 100 người mỗi shard | [Số đo, mục 0](SERVER_PERF_BASELINE.md) |
| Giai đoạn 3: dữ liệu và tài khoản | Xong | `qa:db`, `qa:online`; đã khôi phục thử từ bản sao lưu |
| Giai đoạn 4: PvP | Xong, trừ truy nã (chờ GDD chốt) | `qa:online`: né và ngắt niệm ở độ trễ 80, 120 và 150 ms, các kiểu gian lận bị từ chối |
| Giai đoạn 5: thế giới sống | Xong lát cắt đoàn xe và cướp đường | `qa:world-events` |
| Giai đoạn 6: nhiều shard | Xong | `qa:shards -- --transfers=1000`: không mất, không nhân đôi |
| Giai đoạn 7: vận hành | Xong phần làm được trên máy cá nhân | [Runbook](SERVER_RUNBOOK.md); đã thử nguyên bộ Compose, cập nhật, quay lui và khôi phục |

**Còn lại, cần bạn làm:** thuê VPS và tên miền, đo ping thật từ các nhà mạng, điền secret cho workflow Deploy, chọn nơi chép bản sao lưu ra ngoài máy chủ, chọn kênh nhận cảnh báo, và mời tester. Workflow Deploy chưa chạy lần nào trên GitHub.

**Khác với kế hoạch ban đầu:**

- World Service không phải tiến trình riêng. Mỗi shard chạy phần đó trên Postgres chung và thuê quyền giữ từng sự kiện có thời hạn, nên một shard chết thì shard khác nhận tiếp. Bớt được một dịch vụ phải vận hành; khi số sự kiện lớn thì vẫn tách ra được.
- Không có gateway riêng. Caddy định tuyến, còn đăng nhập và danh bạ shard nằm trong từng shard.
- Không dùng Redis.

**Giới hạn đã biết:**

- Nhóm, trò chuyện, giao hữu và giao dịch chỉ có trong một shard. Khách (không tài khoản) không đi phà được.
- Ai đã rời shard lúc sự kiện kết thúc vẫn nhận uy tín, nhưng không nhận EXP.
- Server sập đột ngột có thể mất EXP lẻ kể từ lần tự lưu gần nhất. Vật phẩm và cấp độ được ghi ngay nên không mất.

## 1. Mục tiêu và nguyên tắc

Mục tiêu: một server có thẩm quyền (authoritative) chạy mô phỏng chiến đấu thời gian thực, giữ thế giới chạy liên tục và cho nhiều người chơi cùng sống trong một thế giới, đúng theo GDD: server quyết định kết quả mọi đòn, thế giới chỉ có một, lịch sử giữ vĩnh viễn.

Năm nguyên tắc dẫn đường:

1. **Một bộ luật duy nhất.** Client và server chạy cùng code trong `packages/shared/src`. Không viết lại luật hai lần.
2. **Tách mô phỏng khỏi hiển thị trước, dựng mạng sau.** Sau mỗi bước tách, game offline phải chạy y như cũ. Đó là bằng chứng không làm hỏng gì.
3. **Làm nhỏ, đo, rồi mới mở rộng.** Một shard, một vùng (Hub), vài chục bot, đo tick, rồi mới thêm shard.
4. **Tham số chưa chốt là cấu hình, không viết cứng.** Mật độ bản đồ, số người mỗi vùng, tick rate đều để trong config.
5. **Công nghệ nhàm chán.** Node + TypeScript, Postgres, WebSocket, Docker. Chỉ đổi khi có số đo chứng minh cần.

Thuật ngữ: trong code hiện tại, **zone** là vùng luật (an toàn, PvP giao hữu, PvP tự do, bến chuyển khu) trong `zones.ts`. Tiến trình server chạy một vùng thế giới gọi là **shard** trong tài liệu này, để không nhầm.

## 2. Cổng 0: chốt luật trước khi dựng (việc của bạn)

Server sẽ đóng băng các luật này vào giao thức và dữ liệu lưu, nên sửa sau sẽ tốn công hơn nhiều. Danh sách để đối chiếu:

- Công thức sát thương và DEF (`computeDamage`, `damageReduction`): DEF trừ theo số, có xuyên giáp, không có sàn (DEF hiệu dụng lớn hơn sát thương trước giáp thì đòn bị chặn hết và server phát sự kiện đòn bị chặn), sát thương theo thời gian bỏ qua DEF, theo GDD mới.
- Bậc ma pháp 1–10 thay cho `tier` 1–5, kèm đường cong sát thương, ma năng và thời gian niệm theo bậc.
- Kiểu kích hoạt niệm chú (giữ để niệm, thả để phóng, ma năng chỉ trừ khi phóng) trong `SpellActivation`.
- Số ô chiêu (5 hay 7) đưa vào config.
- Hồi ma năng theo bối cảnh (PvP không hồi).
- Tách `SpellDef` thành phần luật (server cần) và phần trình diễn (màu, mô tả), để sau này nạp luật từ `game_data.json`.

**Xong khi:** hằng số trong `shared` khớp GDD, `npm run qa:spells` và `qa:data` đều qua, và có test đơn vị cho công thức sát thương.

## 3. Kiến trúc đích (tóm tắt)

```
Client ──► Gateway/Auth ──► Shard Directory
               │
    ┌──────────┼──────────┐
 Shard A     Shard B     ...      tick cố định, mô phỏng chi tiết
    │           │
    └─────┬─────┘
          ▼
    World Service      worldTime, mô phỏng khu vực và chiến lược,
          │            Event Director, NPC quan trọng khi không có ai ở gần
          ▼
  Postgres (trạng thái + nhật ký sự kiện)  ·  Redis (khi cần)
```

Giai đoạn đầu mọi thứ chạy trong một tiến trình. Chỉ tách ra tiến trình riêng khi tới giai đoạn cần.

## 4. Các giai đoạn

Kích cỡ: S dưới 2 tuần, M 3–5 tuần, L 4–8 tuần. Ước lượng thô cho một người làm, chưa tính phần GDD còn ngỏ.

### Giai đoạn 1 — Tách mô phỏng khỏi hiển thị (L)

Đây là giai đoạn lớn nhất và cũng là giai đoạn có giá trị nhất, vì nó quyết định mọi thứ phía sau.

1. Dựng `apps/server/src/`, chọn runner TypeScript cho Node, xử lý alias `@shared` và cách nạp `game_data.json`. Viết script `headless-smoke` chạy `walkPhysics` 1.000 bước để xác nhận `shared` chạy được ngoài trình duyệt.
2. Chuyển `TownBrain` (trong `NpcLife.ts`) sang `shared`. Thay kiểu `Npc` bằng một giao diện nhỏ. Đây là việc rẻ nhất.
3. Viết `InputFrame` và `PlayerSim`. `PlayerSim` giữ toàn bộ trạng thái chơi của `PlayerController` (máu, thể lực, né, choáng, combo, knockback, chết và hồi sinh, `SpellCaster`), chạy bước thời gian cố định, trả về `SimEvent`. Cờ `spawned` thay cho `visible`.
4. Tạo giao diện `Damageable` dùng chung cho người chơi, NPC và quái. Thay `DamageSource` bằng `attackerId`. Thêm đường người chơi đánh người chơi.
5. Tách `MonsterSim` khỏi `MonsterView`. Sinh quái theo điểm spawn (`spawns.json`), aggro nhiều người chơi, loot và EXP đi qua sự kiện để server tung.
6. Tách `SpellSim` (đạn, đốt cháy, phun lửa) dùng `stepProjectile` và `findHits` có sẵn. Hạt hiệu ứng trở thành lớp hiển thị chạy theo sự kiện.
7. `PlayerController`, `MonsterManager`, `SpellSystem` còn lại chỉ đọc trạng thái và phát hiệu ứng từ `SimEvent`.

**Xong khi:** game offline chơi giống trước. Có test phát lại: cùng chuỗi `InputFrame` và seed, chạy hai lần cho hash trạng thái giống nhau. CI kiểm tra phần mô phỏng không import three hay DOM.

**Rủi ro:** `MonsterManager` (44 KB) và `SpellSystem` đang dính chặt với hiển thị. Làm từng hệ thống một, commit nhỏ.

### Giai đoạn 2 — Server tối thiểu, một shard (M)

- Vòng lặp tick cố định (bắt đầu 30 Hz), WebSocket (`wss`), vào và rời, snapshot gửi theo interest management (lưới thưa, kích thước ô trong config).
- Giao thức: JSON trước, chuyển sang nhị phân khi đã ổn định.
- Client có chế độ online: dự đoán và đối chiếu chuyển động của chính mình, nội suy các thực thể khác. Sát thương lên người khác chỉ hiện khi server xác nhận.
- Quái chạy ở server. Client chỉ hiển thị.
- Bot CLI bằng Node để đo tải.

**Xong khi:** hai trình duyệt thấy nhau và đánh quái chung. 50 bot chạy ổn định 30 phút. Tick p99 dưới một nửa ngân sách. Có số đo băng thông trên mỗi người chơi.

### Cổng quyết định ngôn ngữ (cuối giai đoạn 2)

Giữ TypeScript cho đến khi số đo từ bot cho thấy cần đổi. Chốt trước số người mục tiêu mỗi shard của bản đầu, rồi đo ở 10, 50, 100 và 200 bot sau khi đã tối ưu (không cấp phát trong vòng tick, tái dùng đối tượng, mỗi shard một tiến trình). Các ngưỡng dưới đây là đề xuất, chỉnh theo số đo thật.

- Tick p99 vượt một nửa ngân sách (khoảng 16 ms ở 30 Hz).
- Dừng do thu gom rác xảy ra thường xuyên và dài hơn dung sai né (khoảng 100–150 ms).
- Không đạt số người mục tiêu mỗi shard.
- Bộ nhớ mỗi thực thể làm vượt giới hạn máy.

Đạt cả bốn: giữ TypeScript. Trượt một hoặc nhiều: port từng module lá (công thức sát thương, va chạm, `walkPhysics`) sang Rust, biên dịch ra WASM, chạy trong bộ test phát lại và so hash trạng thái với bản TypeScript. Khi hash khớp mới thay cả hai phía. Dùng một thư viện toán chung cho hàm lượng giác và hàm mũ để native và WASM ra cùng kết quả.

**Xong khi:** có bảng số đo (tick p50 và p99, thời gian dừng thu gom rác, bộ nhớ, byte mỗi giây mỗi người) ở bốn mức bot, và một quyết định ghi rõ giữ TypeScript hay port, kèm lý do.

### Giai đoạn 3 — Dữ liệu bền và tài khoản (M)

- Postgres: tài khoản, nhân vật (cấp, kinh nghiệm, ô chiêu, vị trí), vật phẩm (mỗi món một ID duy nhất, ghi rõ nằm ở túi, kho hay rơi trên đất), nhật ký sự kiện chỉ ghi thêm.
- Ghi định kỳ cho trạng thái chiến đấu. Ghi ngay cho thay đổi không đảo ngược được: chết và rơi đồ, nhặt đồ, giao dịch, loot.
- Đăng nhập đơn giản, kết nối lại, sao lưu tự động.

**Xong khi:** khởi động lại server không mất gì. Test hai client nhặt cùng một món cùng lúc không tạo bản sao. Đã khôi phục thử từ bản sao lưu ít nhất một lần.

### Giai đoạn 4 — Chiến đấu nhiều người và PvP (M)

- Luật PvP từ `zones.ts` (`none`, `consensual`, `free`) áp dụng ở server, kèm luồng xác nhận PvP giao hữu.
- Kill credit và đóng góp theo `attackerId`.
- Dung sai né: server tính lùi thời điểm bắt đầu i-frame tối đa khoảng 100–150 ms theo dấu thời gian của input.
- Kiểm hợp lệ input: hồi chiêu, ma năng, tốc độ di chuyển, giới hạn tần suất lệnh.
- Nhóm và chat cơ bản. Truy nã khi GDD chốt.

**Xong khi:** PvP giữa hai người với độ trễ giả lập 80–150 ms vẫn có cảm giác né và ngắt niệm chấp nhận được. Script gian lận đơn giản (tăng tốc, bỏ hồi chiêu) bị từ chối.

### Giai đoạn 5 — World Service và NPC trí tuệ (L)

- Mô hình dữ liệu NPC, sự kiện, cờ hậu quả (phần GDD đang để ngỏ). Mỗi NPC quan trọng có trường chủ sở hữu và số phiên bản: shard sở hữu khi có người ở gần, World Service sở hữu khi không có ai.
- Ba cấp mô phỏng, Event Director, nhật ký sự kiện. `worldTime` do server cấp.
- Bộ não NPC dùng luật và điểm ưu tiên, có seed, ghi lý do quyết định vào nhật ký.
- Lát cắt thử nghiệm: đoàn xe công chúa, với hạn chót sự kiện và báo cáo đóng góp từ shard về World Service.

**Xong khi:** lát cắt chạy trọn vẹn với hai người chơi tranh một sự kiện. Kết cục chỉ ghi một lần dù báo cáo bị gửi lặp. Khởi động lại giữa sự kiện vẫn tiếp tục đúng.

### Giai đoạn 6 — Nhiều shard và chuyển khu (M–L)

Chỉ làm khi bản đồ đã chốt và đã có số đo ở giai đoạn 2 và 4.

- Bảng ánh xạ vùng → shard nằm trong dữ liệu. Bến phà Đông (`zone_east_harbor_transfer`) là điểm chuyển khu đầu tiên.
- Chuyển khu hai pha, kèm trường chủ sở hữu và số phiên bản trên bản ghi nhân vật.
- Shard Directory. Layer cho khu đông nếu đo cho thấy cần.
- Tinh chỉnh lưới interest management theo mật độ thật của bản đồ.

**Xong khi:** bot chuyển qua lại 1.000 lần mà không mất hay nhân đôi đồ, không có người xuất hiện ở hai nơi.

### Giai đoạn 7 — Vận hành và beta kín (M, chạy song song từ giai đoạn 2)

CI/CD, môi trường staging, giám sát (tick time, số người, bộ nhớ, lỗi), log và cảnh báo, kế hoạch rollback, kiểm thử tải, mời tester.

Tổng cộng khoảng 6–9 tháng nếu làm một mình. Giai đoạn 1 và 5 là hai đoạn dễ trượt nhất.

## 5. Quyết định kỹ thuật ban đầu

| Hạng mục | Đề xuất ban đầu | Xem lại khi |
| --- | --- | --- |
| Tick mô phỏng | 30 Hz | Tick quá tải, hoặc chiến đấu cần chính xác hơn |
| Gửi snapshot | 10–20 Hz kèm nội suy | Băng thông hoặc độ mượt không đạt |
| Giao thức mạng | WebSocket (`wss`) | Giật do nghẽn đầu hàng đợi; cân nhắc WebTransport |
| Mã hóa | JSON, sau đó nhị phân | Giai đoạn 2 ổn định |
| Cơ sở dữ liệu | Postgres | Dữ liệu lịch sử quá lớn, chuyển phần cũ sang kho lạnh |
| Runtime | Node + TypeScript | Profile chỉ ra vòng nóng cần Go hoặc Rust |
| Triển khai | Docker Compose | Cần nhiều shard trên nhiều máy: Kubernetes hoặc Agones |
| Mô hình ngôn ngữ cho NPC | Chỉ cho lời thoại, bất đồng bộ, ngoài vòng tick | Làm sau cùng |

## 6. Nơi đặt server

**Không dùng serverless cho shard.** Shard là tiến trình có trạng thái, chạy vòng lặp liên tục và giữ kết nối WebSocket lâu, nên cần máy chủ ảo (VPS) hoặc máy chủ riêng. Ngược lại, tài nguyên tĩnh nên nằm trên CDN hoặc object storage: bản build client và dữ liệu địa hình `apps/client/public/data/terrain` (144 tile `.gz`) không nên đi qua server game.

**Chọn vị trí.** Bạn ở Hà Nội, nên tiêu chí chính là người chơi ở đâu.

|  | Đặt trong nước | Đặt ở Singapore hoặc Hong Kong |
| --- | --- | --- |
| Độ trễ từ Việt Nam | Thường thấp nhất | Thường cao hơn, đo thực tế mới biết |
| Hệ sinh thái | Ít dịch vụ quản lý hơn; chống DDoS tùy nhà cung cấp | Nhiều lựa chọn, dễ đổi cỡ máy, có cơ sở dữ liệu quản lý |
| Rủi ro | Định tuyến chéo giữa các nhà mạng trong nước đôi khi kém | Sự cố cáp quang biển ảnh hưởng chung |
| Hợp khi | Người chơi chủ yếu ở Việt Nam | Có người chơi quốc tế, hoặc ưu tiên dễ vận hành |

Đừng quyết bằng cảm giác. Thuê thử một VPS mỗi nơi trong một tháng, hoặc dùng `ping` và `mtr` từ máy của vài tester trên các mạng khác nhau (Viettel, VNPT, FPT, mạng di động). Chiến đấu có dung sai né khoảng 100–150 ms, nên độ trễ khứ hồi dưới khoảng 60 ms là vùng thoải mái, nhưng hãy xác nhận bằng chính con số của bạn.

**Cỡ máy.** Mỗi shard Node chạy một luồng chính, nên cần xung nhịp lõi cao và số lõi (mỗi shard một lõi, thêm một lõi cho Postgres và hệ điều hành). Bắt đầu với 4 vCPU và 8 GB RAM, đo rồi mới tăng. Không cần GPU. Kiểm tra chính sách băng thông của nhà cung cấp, vì có nơi tính phí theo lưu lượng đi ra.

**Hosting miễn phí (kiểm tra ngày 21/12/2026).** Không có gói miễn phí nào vừa chạy được shard thời gian thực vừa gần Việt Nam. Dùng miễn phí cho phần phụ, và trả tiền cho một VPS nhỏ khi playtest cần đo độ trễ thật.

- **Oracle Cloud Always Free:** hạn mức ARM A1 giảm từ 4 OCPU/24 GB xuống 2 OCPU/12 GB từ 15/6/2026 ([InfoQ](https://infoq.com/news/2026/07/oracle-cloud-free-tier-limits/)); một số trang tài liệu của Oracle vẫn ghi mức cũ nên cần đối chiếu khi đăng ký. Vùng gốc không đổi được sau khi chọn, máy ARM phụ thuộc dung lượng còn trống, và cần thẻ thanh toán hợp lệ. Hai máy AMD đi kèm (1/8 OCPU, 1 GB RAM) quá yếu cho shard.
- **Google Cloud e2-micro:** chỉ có ở ba vùng Mỹ, kèm 1 GB truyền dữ liệu ra mỗi tháng ([tài liệu Google](https://cloud.google.com/free/docs/compute-getting-started)). Độ trễ từ Việt Nam quá cao cho chiến đấu thời gian thực.
- **Render:** web service miễn phí có 512 MB và tự ngủ sau 15 phút không có truy cập. Không hợp với game.
- **Fly.io:** các nguồn mâu thuẫn. Nguồn mới nhất (cuối tháng 11/2026) nói gói miễn phí 5 USD mỗi tháng đã quay lại; xem trang giá chính thức trước khi dựa vào nó.
- **Cloudflare:** Durable Objects có trên gói Workers Free, hợp cho chat và sảnh chờ, nhưng không hợp cho vòng tick 30 Hz kèm dữ liệu địa hình. Dùng Cloudflare (Pages hoặc R2) cho bản build client và tile địa hình, sau khi kiểm tra giới hạn băng thông hiện hành.

Đừng để dữ liệu nhân vật duy nhất trên một máy miễn phí không có sao lưu: gói miễn phí có thể bị cắt hoặc máy bị thu hồi.

**Theo giai đoạn.**

- Giai đoạn 1: chạy trên máy của bạn.
- Giai đoạn 2–4: một VPS cho playtest, chạy Docker Compose gồm server và Postgres.
- Giai đoạn 5 trở đi: tách Postgres ra máy riêng hoặc dùng cơ sở dữ liệu quản lý khi đã có dữ liệu thật.
- Giai đoạn 6: thêm máy khi đo cho thấy một máy không đủ.

**Bảo mật và vận hành.** `wss` là bắt buộc vì client phục vụ qua https. Đặt một lớp proxy hoặc bảo vệ DDoS phía trước HTTP và WebSocket. Tường lửa chỉ mở cổng cần thiết. Đăng nhập SSH bằng khóa. Sao lưu Postgres hằng ngày sang nơi lưu trữ khác nhà cung cấp. Giám sát tick time và gửi cảnh báo.

Mình không nêu giá vì giá thay đổi theo thời điểm. Hãy đối chiếu bảng giá hiện hành của từng nhà cung cấp trước khi chọn.

## 7. Ngân sách hiệu năng và cách đo

- Tick 30 Hz nghĩa là 33 ms mỗi tick. Mục tiêu p99 dưới một nửa (khoảng 16 ms) ở tải thiết kế, để còn dư.
- Bot bằng Node phát `InputFrame` theo kịch bản: đi bộ, đánh quái, và tụ tập đông ở thành phố (trường hợp xấu nhất).
- Chỉ số cần ghi: tick time p50 và p99, byte mỗi giây mỗi người, bộ nhớ, số thực thể, độ trễ ghi cơ sở dữ liệu.
- Đặt `MAX_PLAYERS_PER_ZONE` (hiện là 100, ghi chú trong code là chưa quyết) theo số đo, không theo đoán.
- Lưu hồ sơ đo sau mỗi giai đoạn, giống cách bạn đã làm với `docs/PERF_BASELINE.md` cho đồ họa.

## 8. Rủi ro chính

1. **Tách `MonsterManager` và `SpellSystem` làm đổi hành vi.** Giảm bằng test phát lại và làm từng hệ thống một.
2. **Khu đông quá tải** khi giới hạn người mỗi vùng chưa chốt. Giảm bằng ngân sách tick, giới hạn mềm và layer.
3. **Nhân đôi hoặc mất đồ.** Giảm bằng giao dịch cơ sở dữ liệu, ID duy nhất cho mỗi món và nguyên tắc một nơi ghi duy nhất.
4. **Độ trễ làm né và ngắt niệm khó chịu.** Giảm bằng dung sai có giới hạn và thử với độ trễ giả lập.
5. **GDD còn nhiều mục ngỏ** (kinh tế, guild, nghề nghiệp). Server chỉ xây phần đã chốt, thêm sau.
6. **Làm một mình.** Giữ giai đoạn nhỏ, mỗi giai đoạn có tiêu chí xong rõ ràng.
7. **Gian lận.** Server quyết định kết quả và kiểm hợp lệ input. Chống gian lận nâng cao để sau.
8. **Lịch sử vĩnh viễn làm dữ liệu phình.** Phân vùng bảng nhật ký và chuyển phần cũ sang kho rẻ hơn.

## 9. Việc nên làm trong hai tuần tới

1. Sửa GDD và code theo Cổng 0 (việc của bạn).
2. Dựng `apps/server/src` và chạy `headless-smoke` để xác nhận `shared` chạy được ở Node.
3. Chuyển `TownBrain` sang `shared`.
4. Viết `InputFrame` và khung `PlayerSim`, chưa nối mạng.
5. Song song: nhờ vài tester đo ping tới hai VPS thử để chọn nơi đặt server.
