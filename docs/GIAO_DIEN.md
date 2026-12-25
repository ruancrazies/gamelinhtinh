# Giao diện người chơi

Tài liệu này mô tả màn hình, phím bấm và cách thêm một phần giao diện mới. Mã nằm trong `apps/client/src/ui/`.

| Màn hình chính | Đánh trùm |
| --- | --- |
| ![Màn hình chính](ui_shots/man_hinh_chinh.jpg) | ![Đánh trùm](ui_shots/danh_trum.jpg) |

| Túi đồ | Sách phép |
| --- | --- |
| ![Túi đồ](ui_shots/tui_do.jpg) | ![Sách phép](ui_shots/sach_phep.jpg) |

| Bản đồ | Cài đặt |
| --- | --- |
| ![Bản đồ](ui_shots/ban_do.jpg) | ![Cài đặt](ui_shots/cai_dat.jpg) |

| Nhóm | Giao dịch |
| --- | --- |
| ![Nhóm](ui_shots/nhom.jpg) | ![Giao dịch](ui_shots/giao_dich.jpg) |

## 1. Kiểu dáng

- **Màu:** nền mực xanh đen, viền đồng cũ, màu nhấn là xanh của pha lê ở quảng trường Hub City. Hình thoi của viên pha lê lặp lại ở ô cấp độ, dấu chọn trong menu và vạch dưới tên vùng.
- **Chữ:** Alegreya cho tiêu đề, Alegreya Sans cho phần còn lại (giấy phép OFL-1.1, đóng gói kèm game nên không cần mạng). Cả hai có đủ dấu tiếng Việt.
- **Cỡ:** mọi kích thước dùng `rem`. Cỡ gốc đi theo chiều cao cửa sổ nhân với mục "Cỡ giao diện" trong Cài đặt.
- **Biểu tượng:** vẽ bằng SVG trong `icons.ts`. Màu nền ô phép theo nguyên tố, màu viền món đồ theo độ hiếm.

## 2. Màn hình khi chơi

| Vị trí | Nội dung |
| --- | --- |
| Giữa, phía dưới | Máu, ma năng, cấp, 5 ô phép (hồi chiêu đếm giây), kinh nghiệm; thể lực và hơi thở chỉ hiện khi đang hao |
| Trên các ô phép | Thanh niệm chú, lời nhắc phím cho người mới, lời nhắc bơi (9 giây đầu mỗi lần xuống nước) |
| Trên cùng, giữa | Thanh máu trùm; tên vùng khi vừa sang vùng mới (ẩn khi đang đánh trùm hoặc có thông báo ở đó). Chơi mạng thì thêm máu đối thủ giao hữu, lời mời, tin thế giới, thông báo |
| Trên, bên trái | Máu của người cùng nhóm |
| Trên, bên phải | Bản đồ nhỏ, vùng, quốc gia, tọa độ |
| Dưới, bên phải | Nút sách phép, túi đồ, bản đồ, nhóm (chơi mạng), menu |
| Dưới, bên trái | Trò chuyện và tin tức khi chơi mạng |

## 3. Phím

| Phím | Việc |
| --- | --- |
| `W A S D`, `Shift`, `Space` | Đi, chạy, nhảy (dưới nước: `Space` lên, `C` lặn) |
| Chuột trái hoặc `J` / chuột phải hoặc `K` | Đánh / né |
| `Q E R T F` | Phép |
| `B`, `I`, `M` | Sách phép, túi đồ, bản đồ |
| `X` | Mở rương, tương tác |
| `Enter` | Trò chuyện khi chơi mạng |
| `G` | Cửa sổ nhóm khi chơi mạng: mời người ở gần, mời ra, rời nhóm |
| `Y` / `N` | Đồng ý / từ chối lời mời đang hiện |
| `Esc` | Nhả chuột và mở menu. Chơi một mình thì thế giới dừng lại; chơi mạng thì không |

Góc nhìn: rê chuột lên để ngước tới 63°, đủ thấy trọn trùm bay; camera tự áp sát để nhân vật vẫn trong hình. Phép bắn thẳng đi theo góc ngước. Camera cũng tránh đá lớn rải trên mặt đất (`BiomePropStreamer.rockDistance`), dù loại đá này không cản đường đi.

Bản đồ: lăn chuột để phóng, kéo để di chuyển, nhấp một vùng để xem thông tin. Dịch chuyển là một nút riêng, chỉ có khi chơi một mình.

Giao dịch: bấm vào đồ trong túi để đưa, bấm lại để rút. Ai đổi đồ thì cả hai phải đồng ý lại, và nút đồng ý của người kia khóa 1,5 giây để không bấm nhầm. Trong lúc giao dịch, các phím cửa sổ khác bị tắt; chỉ `Esc` hoặc nút Hủy mới hủy. Mỗi món được đưa nguyên chồng, chưa tách được.

Thách đấu giao hữu chỉ hiện khi server bật PvP (mặc định đang tắt) và chỉ dùng được ngoài thành.

## 4. Dành cho người phát triển

- `F3` hoặc `?dev=1`: hiện thanh công cụ (FPS, mức chất lượng, góc chuẩn). Bảng cấp độ `H` và khung dây `F2` chỉ dùng được khi thanh này đang mở.
- `?play=1`: bỏ qua màn hình chính, vào chơi luôn.
- `?hud=0`, `?shot=`, `?bm=`, `?freeze=`: không hiện màn hình chính, dùng cho chụp ảnh và đo tốc độ.
- Cài đặt lưu ở `localStorage` khóa `hubcity.settings`, lời nhắc đã xem ở `hubcity.tips`.

Khi thêm giao diện mới:

1. Dùng `el`, `button`, `key` trong `dom.ts` và các lớp có sẵn trong `ui.css`, không viết kiểu ngay trong TypeScript.
2. Chữ luôn đi qua `textContent`. Tên người chơi và nội dung trò chuyện không bao giờ được đưa vào HTML.
3. Gắn phần tử vào `appEl` để `?hud=0` ẩn được.

## 5. Đã kiểm tra

- Cửa sổ 1920×1080, 1600×900, 1366×768 ở cỡ "Rất lớn", 1024×700, 820×700 và 820×600.
- Màn hình chính, chơi, trùm, chết, lên cấp, mở rương, bơi, đăng nhập, trò chuyện, tạm dừng.
- Nhóm, thách đấu một đấu một và giao dịch: chạy với hai trình duyệt và hai người chơi giả lập trên server cục bộ. Thách đấu cả nhóm chưa được xem bằng mắt.
- Giao diện tốn khoảng 0,1 ms mỗi khung khi đứng yên (1920×1080, mức Vừa, card T500).

## 6. Chưa có

- Nút bấm cảm ứng cho điện thoại, tay cầm, đổi phím.
- Bản tiếng Anh.
