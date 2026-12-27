# Vận hành server

Mọi thứ chạy trên một máy bằng Docker Compose (`apps/server/deploy/docker-compose.yml`): Postgres, hai shard (`hub-1`, `east-1`), Caddy (chứng chỉ TLS, tệp client, định tuyến), sao lưu tự động, và Prometheus khi bật profile `monitoring`.

```
Trình duyệt ──https/wss──► Caddy ──► hub-1  (địa bàn hub)  ──┐
                             └─────► east-1 (địa bàn east) ──┴─► Postgres ◄── backup
```

## 1. Chạy trên máy cá nhân

| Lệnh | Để làm gì |
| --- | --- |
| `npm run dev:shards` rồi `npm run dev` | Cả hai shard và client. Mở `http://localhost:5173/?server=localhost:8080`. Dữ liệu nằm trong `.data/shards` |
| `npm run server` | Một shard giữ cả thế giới, dữ liệu trong `.data/dev` |
| `npm run qa:db`, `qa:online`, `qa:world-events`, `qa:quests`, `qa:shards` | Kiểm tra. Đặt `TEST_DATABASE_URL` để chạy trên Postgres thật; cơ sở dữ liệu đó **bị xóa sạch**, tên phải chứa `test` |
| `npm run qa:load -- --out docs/baseline/<tên>.json` | Đo tải 10 đến 200 bot. Không có `--out` thì ghi đè số đo cũ |

Tham số địa chỉ của client: `?server=<địa chỉ>` chọn máy chủ, thêm `&name=<tên>` để vào thẳng dạng khách, `?offline` để chơi một mình trên bản build có sẵn máy chủ.

### Mở từ máy cá nhân cho bạn bè chơi thử

Dành cho nhóm nhỏ, khi chưa có VPS. Game chạy bằng Docker trên máy bạn, còn [Cloudflare quick tunnel](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/) cho một đường dẫn `https://...trycloudflare.com`. Không cần tên miền, tài khoản Cloudflare hay mở cổng modem.

Chuẩn bị một lần, từ thư mục gốc của repo (Docker Desktop đang chạy):

1. Tải `cloudflared-windows-amd64.exe` từ [trang phát hành của Cloudflare](https://github.com/cloudflare/cloudflared/releases), lưu thành `.data/cloudflared/cloudflared.exe`.
2. Dựng image: `docker build -f apps/server/Dockerfile --target web -t hubcity-web .` rồi `docker build -f apps/server/Dockerfile --target server -t hubcity-server .`. Làm lại hai lệnh này mỗi khi code đổi.

| Lệnh | Để làm gì |
| --- | --- |
| `powershell -ExecutionPolicy Bypass -File apps/server/deploy/home.ps1` | Bật game và mở đường dẫn. Nhấn Enter thì đóng đường dẫn và tắt game |
| thêm `-Local` | Chỉ chạy trên máy này, ở `http://localhost:8088` |
| thêm `-Stop` | Đóng đường dẫn và tắt game, dùng khi lỡ đóng cửa sổ |

- Đường dẫn đổi sau mỗi lần mở. Tài khoản và tiến độ nằm trong ổ dữ liệu Docker `hubcity_postgres-data`, vẫn còn.
- Script tự tạo `apps/server/deploy/.env` với mật khẩu ngẫu nhiên ở lần đầu. **Giữ tệp này**: mật khẩu cơ sở dữ liệu nằm trong đó. Trang quản trị ở `http://localhost:8081/admin`, mã là `ADMIN_TOKEN`.
- Quick tunnel không có cam kết hoạt động liên tục, chỉ dùng để thử.

## 2. Dựng máy chủ lần đầu

Cần một VPS Linux 4 vCPU, 8 GB RAM có Docker, và một tên miền trỏ về máy đó. Mở cổng 80 và 443.

1. Chép thư mục `apps/server/deploy/` của repo vào `/opt/hubcity/deploy`.
2. `cp .env.example .env`, điền `DOMAIN`, `POSTGRES_PASSWORD`, `METRICS_TOKEN` (`openssl rand -hex 32`), rồi `chmod 600 .env`.
3. Lấy image, theo một trong hai cách:
   - GitHub Actions, workflow **Deploy**, chọn `staging`. Workflow cần các secret ghi ở đầu `.github/workflows/deploy.yml`. Máy chủ phải đăng nhập được `ghcr.io` nếu gói để riêng tư, và `IMAGE_PREFIX` trong `.env` phải là `ghcr.io/<chủ repo>/`.
   - Hoặc chép cả repo lên máy, vào `apps/server/deploy` của repo đó rồi chạy `docker compose --env-file /opt/hubcity/deploy/.env build`.
4. `docker compose up -d`, sau đó `docker compose ps`: mọi dịch vụ phải `healthy` hoặc `running`.
5. Mở `https://<DOMAIN>`, tạo tài khoản, đi phà sang Cảng Bờ Đông rồi quay lại.

Nên có máy staging riêng, cùng cách dựng, tên miền khác.

## 3. Cập nhật và quay lui

`./update.sh <tag>` sao lưu trước, thay từng shard một, và tự quay về tag cũ nếu shard mới không khỏe. Người đang chơi thấy "Mất kết nối, đang vào lại..." và tự vào lại trong vòng một phút.

Quay lui bằng tay: `./update.sh <tag cũ>`. Tag đang chạy nằm ở `IMAGE_TAG` trong `.env`.

Migration chỉ đi tới. Vì vậy mỗi migration phải để bản code liền trước vẫn chạy được: thêm cột có giá trị mặc định thì được; đổi tên hoặc xóa cột phải tách làm hai lần phát hành.

Không chạy hai tiến trình cùng `SHARD_ID`. Tiến trình khởi động sau sẽ thắng, tiến trình trước tự dừng.

## 4. Sao lưu và khôi phục

Dịch vụ `backup` ghi một bản mỗi 6 giờ vào `deploy/backups/` và giữ 14 ngày. **Các bản này nằm cùng máy với dữ liệu.** Hãy chép chúng sang nơi khác hằng ngày (`rclone`, `rsync`), nếu không thì hỏng ổ đĩa là mất cả hai.

```sh
# Sao lưu ngay
docker compose run --rm --entrypoint sh backup /backup.sh once

# Bước 1: mở bản sao lưu thành cơ sở dữ liệu mới, bên cạnh dữ liệu đang chạy
docker compose run --rm --entrypoint sh backup /backup.sh restore /backups/hubcity-<thời điểm>.dump hubcity_restored

# Bước 2: kiểm tra số liệu
docker compose exec postgres psql -U hubcity hubcity_restored -c 'select count(*) from characters'

# Bước 3: đổi sang dữ liệu khôi phục
docker compose stop hub-1 east-1 backup
docker compose exec postgres psql -U hubcity postgres \
  -c 'alter database hubcity rename to hubcity_broken' -c 'alter database hubcity_restored rename to hubcity'
docker compose up -d
```

Giữ `hubcity_broken` cho tới khi chắc chắn mọi thứ ổn. Mỗi tháng làm lại bước 1 và 2 một lần.

## 5. Giám sát

`docker compose --profile monitoring up -d`, rồi từ máy của bạn `ssh -L 9090:127.0.0.1:9090 <máy chủ>` và mở `http://localhost:9090/alerts`.

Cảnh báo mới chỉ hiện trên trang đó. Muốn nhận qua Telegram, Discord hay email thì thêm Alertmanager với tài khoản của bạn.

| Cảnh báo | Xem gì trước |
| --- | --- |
| `ShardDown`, `ShardRestarted` | `docker compose logs --tail 200 <shard>`, tìm `"level":"error"` |
| `TickSlow` | `game_players`, `game_monsters`. Đông thật thì hạ `MAX_PLAYERS` hoặc thêm lớp (mục 6) |
| `ShardNearlyFull` | Thêm lớp (mục 6) |
| `DatabaseBehind` | `docker compose logs postgres`, dung lượng đĩa `df -h` |
| `DatabaseWritesLost` | Tìm `item operation failed` hoặc `transfer failed` trong log. Dòng log có `opId` và `characterId` để đối chiếu với bảng `event_log` |
| `MemoryHigh` | Khởi động lại shard lúc vắng, ghi lại số người và thời gian đã chạy |

Log là JSON từng dòng. Điểm kiểm tra: `/healthz` (vòng lặp còn chạy), `/readyz` (cả cơ sở dữ liệu), `/metrics`. Chúng chỉ mở trong mạng nội bộ của Compose.

### Trang quản trị

Đặt `ADMIN_TOKEN` trong `.env` (`openssl rand -hex 32`), chạy lại `docker compose up -d`, rồi từ máy của bạn `ssh -L 8081:127.0.0.1:8081 <máy chủ>` và mở `http://localhost:8081/admin`. Trang này không mở ra ngoài mạng: đừng thêm đường tới nó trong `Caddyfile`.

Trang cho biết quest nào được sinh ra và vì sao, tỷ lệ làm xong, dòng vàng, và những gì máy chủ đã tự chỉnh. Có bốn thao tác, đều được ghi lại trong `quest_tuning_log`:

- **Khóa** một mục: máy chủ không tự đổi mục đó nữa.
- **Về mặc định** một mục. Máy chủ vẫn có thể học lại từ kết quả mới, muốn giữ thì khóa thêm.
- **Quay về** một bản cũ: mọi mục không khóa trở lại đúng giá trị lúc đó.
- **Tạm dừng** việc tự học. Các mức đã chỉnh vẫn được dùng.

Thay đổi có hiệu lực ngay ở shard mở trang, các shard khác trong vòng một phút. Phần thưởng không nằm trong những thứ được tự chỉnh.

### Lời thoại và chuỗi quest do Gemini viết

Máy chủ có thể nhờ Gemini viết thêm lời thoại cho quest và nghĩ chuỗi quest mới. Không có khóa thì mọi thứ vẫn chạy với các câu có sẵn.

1. Tạo khóa ở [Google AI Studio](https://aistudio.google.com/apikey). Tự điền vào tệp, không gửi khóa qua chat hay commit.
2. Trên máy cá nhân, tạo tệp `.env` ở thư mục gốc của repo với dòng `GEMINI_API_KEY=...`, `npm run server` và `npm run dev:shards` tự đọc. Trên máy chủ, điền vào `deploy/.env` rồi `docker compose up -d`.
3. Mở trang quản trị. Mục **Chuỗi quest chờ duyệt** có nút Duyệt, Từ chối và Rút lại; mục **Lời thoại** cho biết đã chi bao nhiêu, lỗi gần nhất, và cho bỏ từng câu.

- Người chơi không bao giờ phải chờ: máy chủ viết sẵn ở nền, cho những tình huống hay gặp nhất trước.
- Luật chọn mục tiêu và phần thưởng. Câu nào có con số, phần thưởng, hướng đi hay tên riêng lạ đều bị loại. Lời thoại đạt luật thì được dùng ngay, chuỗi quest thì phải chờ duyệt.
- `WRITER_MONTHLY_USD` là mức chi tối đa mỗi tháng (giờ UTC) cho mọi shard cộng lại, tính theo bảng giá trong `apps/server/src/llm.ts`. Hãy đặt thêm hạn mức ở phía Google, vì giá có thể đổi.
- Không có tên hay dữ liệu người chơi nào được gửi đi, chỉ có tin tức của thế giới, quái, vật phẩm và số liệu gộp. Ở gói miễn phí, Google có thể dùng nội dung gửi lên để cải thiện sản phẩm.

## 6. Thêm shard

- **Thêm lớp cho khu đông:** chép dịch vụ `hub-1` thành `hub-2` (đổi `SHARD_ID`, `PUBLIC_URL`), thêm `handle /shard/hub-2` vào `Caddyfile`, thêm vào `prometheus.yml` và `update.sh`. Người mới vào lớp đông nhất còn dưới `SOFT_CAP`, rồi mới tràn sang lớp khác.
- **Thêm địa bàn:** thêm vùng và bến phà trong `data/shard_map.json`, rồi thêm dịch vụ với `TERRITORY` mới. File này nằm trong cả client lẫn server nên phải phát hành cùng lúc.

Nhóm, trò chuyện kênh khu, giao hữu và giao dịch chỉ có trong một shard. Túi rơi chỉ hiện ở lớp nơi nó rơi ra, cho tới khi lớp khác của cùng địa bàn khởi động lại; dù hai lớp cùng thấy, vẫn chỉ một người nhặt được.

## 7. Biến môi trường của shard

| Biến | Mặc định | Ý nghĩa |
| --- | --- | --- |
| `DATABASE_URL` | dev: `pglite:.data/dev`; production: bắt buộc | `postgres://...`, `pglite:<thư mục>`, hoặc rỗng để chạy không lưu (chỉ khách) |
| `DB_POOL_SIZE` | `10` | Số kết nối Postgres mỗi shard |
| `HOST`, `PORT` | `127.0.0.1`, `7777` | Nơi lắng nghe. Image đặt sẵn `0.0.0.0` và `8080` |
| `SHARD_ID` | `hub` | Tên duy nhất |
| `TERRITORY` | `*` | `hub`, `east`, hoặc `*` là cả thế giới |
| `PUBLIC_URL` | địa chỉ lắng nghe | Địa chỉ `wss://` client dùng để vào shard này |
| `MAX_PLAYERS` | `32` | Trần số người. Compose đặt 100 |
| `SOFT_CAP` | 70% trần | Quá mức này thì người mới sang lớp khác |
| `ALLOWED_ORIGINS` | rỗng | Các trang web được kết nối, cách nhau bằng dấu phẩy. App Tauri và localhost luôn được phép |
| `TRUST_PROXY` | `0` | `1` khi đứng sau Caddy, để đọc IP thật |
| `MAX_CONNECTIONS_PER_IP` | `20` | Tăng nếu nhiều người chơi chung một mạng (quán net) |
| `ALLOW_GUESTS` | dev `1`, production `0` | Cho chơi không cần tài khoản |
| `METRICS_TOKEN` | rỗng | Mã để đọc `/metrics` từ máy khác |
| `ADMIN_TOKEN` | rỗng | Mã mở trang quản trị `/admin`, ít nhất 24 ký tự. Rỗng là không có trang này |
| `LEARN_SECONDS` | `900` | Bao lâu máy chủ xem lại kết quả quest để tự chỉnh; `0` là tắt |
| `GEMINI_API_KEY` | rỗng | Khóa để Gemini viết lời thoại và chuỗi quest. Rỗng là không viết thêm |
| `WRITER_MONTHLY_USD` | `5` | Mức chi tối đa mỗi tháng cho Gemini |
| `WRITER_LINES_MODEL`, `WRITER_TALES_MODEL` | `gemini-3.5-flash-lite`, `gemini-4-hydrogen` | Mô hình viết lời thoại và nghĩ chuỗi quest. Chỉ nhận mô hình có trong bảng giá |
| `TALE_SECONDS` | `86400` | Bao lâu nghĩ một chuỗi quest mới; `0` là tắt |
| `PVP` | `1` | `0` tắt mọi PvP |
| `WORLD_EVENTS` | `1` | `0` tắt đoàn xe, cướp đường, trại cướp và các việc đi kèm |
| `WORLD_EVENT_GAP_SECONDS` | `600` | Khoảng nghỉ giữa hai sự kiện (đoàn xe hoặc trại cướp) |
| `ENCOUNTER_GAP_SECONDS` | `240` | Sau một việc bất ngờ, người chơi được yên trong bao lâu |
| `ENCOUNTER_CHANCE` | `1` | Hệ số cho khả năng gặp việc bất ngờ; `0` là tắt |
| `TICK_HZ`, `SNAPSHOT_HZ` | `30`, `15` | Nhịp mô phỏng và gửi trạng thái |
| `WORLD_SEED`, `PLAYER_LEVEL`, `SPAWN_X`, `SPAWN_Z`, `SPAWN_OUTDOOR` | | Chỉ để thử nghiệm |
| `LOG_SILENT` | `0` | `1` tắt log |

## 8. Việc hằng ngày trong beta

1. Xem trang cảnh báo và `docker compose ps`.
2. Xem `ls -lh deploy/backups` có bản mới và đã chép sang nơi khác.
3. Tìm lỗi mới: `docker compose logs --since 24h hub-1 east-1 | grep '"level":"error"'`.
