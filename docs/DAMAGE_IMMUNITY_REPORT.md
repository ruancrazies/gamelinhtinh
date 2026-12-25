# Báo cáo miễn nhiễm sát thương (Flat DEF)

- **Ngày chạy:** 2026-12-24
- **Nguồn dữ liệu:** `data/game_data.json`
- **Công thức:** GDD Ch.4 (`DAMAGE_MODEL = 'flatDef'`, `applyDefToMonsters = true`, không có sàn sát thương).
- **Giả định người chơi:** ATK & DEF nền theo `statsAtLevel(level)` ở đúng cấp của quái, **không có cây thuộc tính hay trang bị** (`critChance = 0`, `armorPenetration = 0`). Đánh thường dùng 3 đòn `BASIC_COMBO` (×1.0 / ×1.1 / ×1.9), gồm hệ số khắc/kháng vật lý và `reduction` loài.
- **Phạm vi:** 89/89 loài quái (Bậc 1–9) đánh giá tại cả `levelMin` và `levelMax`. Loài bỏ qua (ngoài bậc 1–9, chưa sinh trong game): không có.

## Tóm tắt nhanh

| Chỉ tiêu | Tại `levelMin` | Tại `levelMax` | Tại ít nhất 1 trong 2 mốc |
|---|---:|---:|---:|
| Quái mà **cả 3 đòn** đánh thường gây 0 (không đánh nổi) | 0/89 | 0/89 | 0/89 |
| Quái có **ít nhất 1 đòn** trong chuỗi đánh thường gây 0 | 0/89 | 0/89 | 0/89 |
| Quái có **đòn trung bình (1.0× ATK) gây 0** lên người chơi cùng cấp | 0/89 | 0/89 | 0/89 |

## Phân bố theo cấp bậc quái

> Cột "0 cả 3 (≥1 đòn)" hiển thị: số loài bị 0 sát thương trên cả 3 đòn đánh thường, và trong ngoặc là số loài có ít nhất 1 đòn bị 0. Cột số đòn hạ quái hiển thị `min / trung vị / max` trong các loài hạ được.

| Bậc | Số loài | 0 cả 3 (≥1 đòn) @Min | 0 cả 3 (≥1 đòn) @Max | Đòn hạ quái @Min (min/med/max) | Đòn hạ quái @Max (min/med/max) | Quái gây 0 lên người chơi (Min / Max) |
|---|---:|---:|---:|---:|---:|---:|
| Bậc 1 (Sơ cấp) | 21 | 0 (0) | 0 (0) | 3 / 4 / 237 | 3 / 4 / 238 | 0 / 0 |
| Bậc 2 (Trung cấp) | 16 | 0 (0) | 0 (0) | 5 / 8 / 15 | 5 / 8 / 15 | 0 / 0 |
| Bậc 3 (Cao cấp) | 9 | 0 (0) | 0 (0) | 9 / 15 / 51 | 9 / 15 / 51 | 0 / 0 |
| Bậc 4 (Thượng cấp) | 12 | 0 (0) | 0 (0) | 13 / 24.5 / 36 | 13 / 24.5 / 36 | 0 / 0 |
| Bậc 5 (Tinh thông) | 12 | 0 (0) | 0 (0) | 31 / 44.5 / 138 | 31 / 44.5 / 138 | 0 / 0 |
| Bậc 6 (Đại sư) | 8 | 0 (0) | 0 (0) | 57 / 72 / 405 | 57 / 72 / 405 | 0 / 0 |
| Bậc 7 (Sử thi) | 6 | 0 (0) | 0 (0) | 111 / 117.5 / 132 | 111 / 117.5 / 132 | 0 / 0 |
| Bậc 8 (Huyền thoại) | 4 | 0 (0) | 0 (0) | 613 / 666 / 866 | 613 / 666 / 866 | 0 / 0 |
| Bậc 9 (Thần thoại) | 1 | 0 (0) | 0 (0) | 1,895 / 1,895 / 1,895 | 1,895 / 1,895 / 1,895 | 0 / 0 |

## Chi tiết các loài có đòn 0 sát thương (0/89 loài)

Không có loài nào có đòn 0 sát thương ở cả hai chiều.

> Lưu ý: Báo cáo này chỉ dùng để đo độ lệch giữa công thức trừ DEF theo số và chỉ số quái; script luôn thoát mã 0.
