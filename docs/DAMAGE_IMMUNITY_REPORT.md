# Báo cáo miễn nhiễm sát thương (Flat DEF vs dữ liệu hiện tại)

- **Ngày chạy:** 2026-12-21
- **Nguồn dữ liệu:** `data/game_data.json` (du_lieu_game_gamelinhtinh_hoan_thien.xlsx)
- **Công thức:** GDD Ch.4 (`DAMAGE_MODEL = 'flatDef'`, `applyDefToMonsters = true`, không có sàn sát thương).
- **Giả định người chơi:** ATK & DEF nền theo `statsAtLevel(level)` ở đúng cấp của quái, **không có cây thuộc tính hay trang bị** (`critChance = 0`, `armorPenetration = 0`). Đánh thường dùng 3 đòn `BASIC_COMBO` (×1.0 / ×1.1 / ×1.9), gồm hệ số khắc/kháng vật lý và `reduction` loài.
- **Phạm vi:** 84/85 loài quái (Bậc 1–8) đánh giá tại cả `levelMin` và `levelMax`. Loài bỏ qua (ngoài bậc 1–8, chưa sinh trong game): `hundun` (Hỗn Độn, Bậc 9).

## Tóm tắt nhanh

| Chỉ tiêu | Tại `levelMin` | Tại `levelMax` | Tại ít nhất 1 trong 2 mốc |
|---|---:|---:|---:|
| Quái mà **cả 3 đòn** đánh thường gây 0 (không đánh nổi) | 0/84 | 0/84 | 0/84 |
| Quái có **ít nhất 1 đòn** trong chuỗi đánh thường gây 0 | 0/84 | 2/84 | 2/84 |
| Quái có **đòn trung bình (1.0× ATK) gây 0** lên người chơi cùng cấp | 14/84 | 18/84 | 18/84 |

## Phân bố theo cấp bậc quái

> Cột "0 cả 3 (≥1 đòn)" hiển thị: số loài bị 0 sát thương trên cả 3 đòn đánh thường, và trong ngoặc là số loài có ít nhất 1 đòn bị 0. Cột số đòn hạ quái hiển thị `min / trung vị / max` trong các loài hạ được.

| Bậc | Số loài | 0 cả 3 (≥1 đòn) @Min | 0 cả 3 (≥1 đòn) @Max | Đòn hạ quái @Min (min/med/max) | Đòn hạ quái @Max (min/med/max) | Quái gây 0 lên người chơi (Min / Max) |
|---|---:|---:|---:|---:|---:|---:|
| Bậc 1 (Sơ cấp) | 18 | 0 (0) | 0 (0) | 3 / 5 / 16 | 3 / 4 / 14 | 14 / 17 |
| Bậc 2 (Trung cấp) | 16 | 0 (0) | 0 (0) | 10 / 13 / 30 | 9 / 12 / 24 | 0 / 1 |
| Bậc 3 (Cao cấp) | 9 | 0 (0) | 0 (0) | 24 / 37 / 150 | 24 / 37 / 144 | 0 / 0 |
| Bậc 4 (Thượng cấp) | 12 | 0 (0) | 0 (0) | 51 / 78 / 186 | 63 / 101 / 237 | 0 / 0 |
| Bậc 5 (Tinh thông) | 12 | 0 (0) | 0 (0) | 155 / 225.5 / 792 | 240 / 349.5 / 1,530 | 0 / 0 |
| Bậc 6 (Đại sư) | 8 | 0 (0) | 0 (2) | 515 / 655.5 / 5,022 | 1,014 / 1,289.5 / 16,416 | 0 / 0 |
| Bậc 7 (Sử thi) | 6 | 0 (0) | 0 (0) | 1,745 / 1,835 / 2,061 | 5,096 / 5,360.5 / 6,021 | 0 / 0 |
| Bậc 8 (Huyền thoại) | 3 | 0 (0) | 0 (0) | 6,253 / 6,774 / 8,468 | 28,656 / 31,044 / 38,805 | 0 / 0 |

## Chi tiết các loài có đòn 0 sát thương (20/84 loài)

| Loài | Bậc | Đánh thường @Min (đòn 1/2/3 & tổng đòn hạ) | Đánh thường @Max (đòn 1/2/3 & tổng đòn hạ) | Đòn quái lên người chơi (Min · Max) |
|---|---:|---|---|---|
| Chất nhờn (`slime`) | 1 | Lv.1: 11.8/13.5/26.9 (6 đòn) | Lv.3: 16.0/18.1/34.9 (6 đòn) | Lv.1: 0 · Lv.3: 0 |
| Tiểu quỷ (`imp`) | 1 | Lv.2: 22.0/24.7/46.3 (3 đòn) | Lv.4: 28.0/31.3/57.7 (3 đòn) | Lv.2: 0 · Lv.4: 0 |
| Kobold (`kobold`) | 1 | Lv.2: 20.9/23.5/44.0 (4 đòn) | Lv.4: 26.6/29.7/54.8 (4 đòn) | Lv.2: 0 · Lv.4: 0 |
| Bộ xương (`skeleton`) | 1 | Lv.2: 19.8/22.2/41.7 (5 đòn) | Lv.4: 25.2/28.2/51.9 (4 đòn) | Lv.2: 0 · Lv.4: 0 |
| Chuột khổng lồ (`giant_rat`) | 1 | Lv.1: 19.0/21.4/40.6 (3 đòn) | Lv.3: 25.0/28.0/52.0 (3 đòn) | Lv.1: 0 · Lv.3: 0 |
| Thây ma (`zombie`) | 1 | Lv.3: 25.0/28.0/52.0 (5 đòn) | Lv.5: 31.0/34.6/63.4 (5 đòn) | Lv.3: 0 · Lv.5: 0 |
| Bọ khổng lồ (`giant_insect`) | 1 | Lv.2: 17.6/19.8/37.0 (6 đòn) | Lv.4: 22.4/25.0/46.2 (5 đòn) | Lv.2: 0 · Lv.4: 0 |
| Tiểu linh (`minor_spirit`) | 1 | Lv.1: 7.0/8.2/17.8 (7 đòn) | Lv.3: 10.0/11.5/23.5 (6 đòn) | Lv.1: 0 · Lv.3: 0 |
| Mandragora (`mandragora`) | 1 | Lv.1: 19.0/21.4/40.6 (4 đòn) | Lv.3: 25.0/28.0/52.0 (3 đòn) | Lv.1: 0 · Lv.3: 0 |
| Sói quỷ (`dire_wolf`) | 1 | Lv.2: 22.0/24.7/46.3 (4 đòn) | Lv.4: 28.0/31.3/57.7 (3 đòn) | Lv.2: 1.0 · Lv.4: 0 |
| Gấu đá (`giant_bear`) | 1 | Lv.3: 20.0/22.4/41.6 (8 đòn) | Lv.5: 24.8/27.7/50.7 (7 đòn) | Lv.3: 1.0 · Lv.5: 0 |
| Sói quỷ (bầy đêm) (`dire_wolf_2`) | 1 | Lv.2: 22.0/24.7/46.3 (4 đòn) | Lv.4: 28.0/31.3/57.7 (3 đòn) | Lv.2: 1.0 · Lv.4: 0 |
| Lợn rừng khổng lồ (`giant_boar`) | 1 | Lv.3: 22.5/25.2/46.8 (6 đòn) | Lv.5: 27.9/31.1/57.1 (5 đòn) | Lv.3: 0 · Lv.5: 0 |
| Thần dê (`satyr`) | 1 | Lv.2: 22.0/24.7/46.3 (4 đòn) | Lv.4: 28.0/31.3/57.7 (4 đòn) | Lv.2: 0 · Lv.4: 0 |
| Gargoyle non (`gargoyle`) | 1 | Lv.2: 5.1/5.9/12.4 (16 đòn) | Lv.4: 6.9/7.9/15.8 (14 đòn) | Lv.2: 0 · Lv.4: 0 |
| Nhện khổng lồ (`giant_spider`) | 1 | Lv.2: 20.9/23.5/44.0 (5 đòn) | Lv.4: 26.6/29.7/54.8 (4 đòn) | Lv.2: 0 · Lv.4: 0 |
| Ong sát thủ (`killer_bee`) | 1 | Lv.1: 19.0/21.4/40.6 (3 đòn) | Lv.3: 25.0/28.0/52.0 (3 đòn) | Lv.1: 0 · Lv.3: 0 |
| Lửng chó tinh (`lesser_tanuki`) | 2 | Lv.6: 25.0/28.9/60.1 (12 đòn) | Lv.11: 40.0/45.7/91.3 (9 đòn) | Lv.6: 1.0 · Lv.11: 0 |
| Titan (`titan`) | 6 | Lv.104: 59.7/83.1/270.0 (2,036 đòn) | Lv.125: 0/24.4/275.3 (6,336 đòn) | Lv.104: 958.0 · Lv.125: 2165.0 |
| Cự tượng (`colossus`) | 6 | Lv.104: 8.6/21.1/120.8 (5,022 đòn) | Lv.125: 0/0/104.1 (16,416 đòn) | Lv.104: 710.0 · Lv.125: 1657.0 |

> Lưu ý: Báo cáo này chỉ dùng để đo độ lệch giữa công thức trừ DEF theo số mới và bảng số liệu cũ trước khi cân bằng lại; script luôn thoát mã 0.
