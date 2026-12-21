# Báo cáo miễn nhiễm sát thương (Flat DEF vs dữ liệu hiện tại)

- **Ngày chạy:** 2026-12-21
- **Nguồn dữ liệu:** `data/game_data.json` (du_lieu_game_gamelinhtinh_hoan_thien.xlsx)
- **Công thức:** GDD Ch.4 (`DAMAGE_MODEL = 'flatDef'`, `applyDefToMonsters = true`, không có sàn sát thương).
- **Hệ số tăng sức mạnh quái tạm:** Bật (`TEMP_MONSTER_ATK_MULT` tạm theo bậc 1–8: B1 ×4.25, B2 ×4, B3 ×4.5, B4 ×5.25, B5 ×7, B6 ×6.5, B7 ×6, B8 ×6.25).
- **Giả định người chơi:** ATK & DEF nền theo `statsAtLevel(level)` ở đúng cấp của quái, **không có cây thuộc tính hay trang bị** (`critChance = 0`, `armorPenetration = 0`). Đánh thường dùng 3 đòn `BASIC_COMBO` (×1.0 / ×1.1 / ×1.9), gồm hệ số khắc/kháng vật lý và `reduction` loài.
- **Phạm vi:** 84/85 loài quái (Bậc 1–8) đánh giá tại cả `levelMin` và `levelMax`. Loài bỏ qua (ngoài bậc 1–8, chưa sinh trong game): `hundun` (Hỗn Độn, Bậc 9).

## Tóm tắt nhanh

| Chỉ tiêu | Tại `levelMin` | Tại `levelMax` | Tại ít nhất 1 trong 2 mốc |
|---|---:|---:|---:|
| Quái mà **cả 3 đòn** đánh thường gây 0 (không đánh nổi) | 0/84 | 0/84 | 0/84 |
| Quái có **ít nhất 1 đòn** trong chuỗi đánh thường gây 0 | 0/84 | 2/84 | 2/84 |
| Quái có **đòn trung bình (1.0× ATK) gây 0** lên người chơi cùng cấp | 0/84 | 0/84 | 0/84 |

## Phân bố theo cấp bậc quái

> Cột "0 cả 3 (≥1 đòn)" hiển thị: số loài bị 0 sát thương trên cả 3 đòn đánh thường, và trong ngoặc là số loài có ít nhất 1 đòn bị 0. Cột số đòn hạ quái hiển thị `min / trung vị / max` trong các loài hạ được.

| Bậc | Số loài | 0 cả 3 (≥1 đòn) @Min | 0 cả 3 (≥1 đòn) @Max | Đòn hạ quái @Min (min/med/max) | Đòn hạ quái @Max (min/med/max) | Quái gây 0 lên người chơi (Min / Max) |
|---|---:|---:|---:|---:|---:|---:|
| Bậc 1 (Sơ cấp) | 18 | 0 (0) | 0 (0) | 3 / 5 / 16 | 3 / 4 / 14 | 0 / 0 |
| Bậc 2 (Trung cấp) | 16 | 0 (0) | 0 (0) | 10 / 13 / 30 | 9 / 12 / 24 | 0 / 0 |
| Bậc 3 (Cao cấp) | 9 | 0 (0) | 0 (0) | 24 / 37 / 150 | 24 / 37 / 144 | 0 / 0 |
| Bậc 4 (Thượng cấp) | 12 | 0 (0) | 0 (0) | 51 / 78 / 186 | 63 / 101 / 237 | 0 / 0 |
| Bậc 5 (Tinh thông) | 12 | 0 (0) | 0 (0) | 155 / 225.5 / 792 | 240 / 349.5 / 1,530 | 0 / 0 |
| Bậc 6 (Đại sư) | 8 | 0 (0) | 0 (2) | 515 / 655.5 / 5,022 | 1,014 / 1,289.5 / 16,416 | 0 / 0 |
| Bậc 7 (Sử thi) | 6 | 0 (0) | 0 (0) | 1,745 / 1,835 / 2,061 | 5,096 / 5,360.5 / 6,021 | 0 / 0 |
| Bậc 8 (Huyền thoại) | 3 | 0 (0) | 0 (0) | 6,253 / 6,774 / 8,468 | 28,656 / 31,044 / 38,805 | 0 / 0 |

## Chi tiết các loài có đòn 0 sát thương (2/84 loài)

| Loài | Bậc | Đánh thường @Min (đòn 1/2/3 & tổng đòn hạ) | Đánh thường @Max (đòn 1/2/3 & tổng đòn hạ) | Đòn quái lên người chơi (Min · Max) |
|---|---:|---|---|---|
| Titan (`titan`) | 6 | Lv.104: 59.7/83.1/270.0 (2,036 đòn) | Lv.125: 0/24.4/275.3 (6,336 đòn) | Lv.104: 7778.0 · Lv.125: 16146.0 |
| Cự tượng (`colossus`) | 6 | Lv.104: 8.6/21.1/120.8 (5,022 đòn) | Lv.125: 0/0/104.1 (16,416 đòn) | Lv.104: 6166.0 · Lv.125: 12841.0 |

> Lưu ý: Báo cáo này chỉ dùng để đo độ lệch giữa công thức trừ DEF theo số mới và bảng số liệu cũ trước khi cân bằng lại; script luôn thoát mã 0.
