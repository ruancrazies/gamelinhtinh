# Monster damage curve report

- Read-only calculation from `data/game_data.json`; no workbook or JSON is written.
- Representative species: among species fully inside each tier monster-level range, choose the one whose level-range midpoint is closest to the tier-range midpoint; ties keep data order. Monster level is the rounded species midpoint.
- Sword count repeats the current three-hit combo and includes species reduction/physical resistance. Monster attacks use scaled ATK and player DEF reduction.
- Target list: **40, 30, 22, 16, 12, 10, 8, 6 attacks** for tiers 1–8. Defaults are starting values only and are adjustable with `--targets`.
- These estimates do not count dodge, healing, or monster groups.

| Bậc | Player Lv | Quái tham chiếu | HP quái | Nhát kiếm | Đòn quái hiện tại | Tỷ lệ đòn quái/nhát kiếm | Mục tiêu | Sát thương chuẩn đề xuất | Hệ số hiện tại | Đòn sau đề xuất |
|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 Sơ cấp | 3 | Tiểu quỷ (imp) Lv.3 | 89 | 3 | 132 | 44.000× | 40 | 35 | 3.50× | 40 |
| 2 Trung cấp | 11 | Quỷ ăn xác (ghoul) Lv.11 | 531 | 7 | 109 | 15.571× | 30 | 87 | 3.63× | 30 |
| 3 Cao cấp | 23 | Gargoyle trưởng thành (gargoyle_2) Lv.23 | 3.125 | 67 | 102 | 1.522× | 22 | 254 | 4.62× | 22 |
| 4 Thượng cấp | 43 | Kraken non (lesser_kraken) Lv.43 | 14.910 | 56 | 87 | 1.554× | 16 | 672 | 5.38× | 16 |
| 5 Tinh thông | 71 | Cổ linh (ancient_spirit) Lv.71 | 78.848 | 357 | 85 | 0.238× | 12 | 1.981 | 7.08× | 12 |
| 6 Đại sư | 106 | Titan (titan) Lv.115 | 464.800 | 1336 | 43 | 0.032× | 10 | 2.651 | 4.28× | 10 |
| 7 Sử thi | 156 | Nidhoggr (nidhoggr) Lv.169 | 2.802.800 | 2145 | 33 | 0.015× | 8 | 5.773 | 4.12× | 8 |
| 8 Huyền thoại | 223 | Tiamat (tiamat) Lv.240 | 17.356.800 | 8609 | 26 | 0.003× | 6 | 13.419 | 4.19× | 6 |

**Không có cảnh báo: Sát thương chuẩn đề xuất tăng dần qua cả 8 bậc.**

Sát thương đề xuất là giá trị nguyên nhỏ nhất theo công thức hiện hành để số đòn quái không vượt mục tiêu; phép tính làm tròn ATK loài như runtime.
