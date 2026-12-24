# Monster damage curve report

- Read-only calculation from `data/game_data.json`; no workbook or JSON is written.
- Representative species: among species fully inside each tier monster-level range, choose the one whose level-range midpoint is closest to the tier-range midpoint; ties keep data order. Monster level is the rounded species midpoint.
- Sword count repeats the current three-hit combo and includes species reduction/physical resistance. Monster attacks use scaled ATK and player DEF reduction.
- Target list: **40, 30, 22, 16, 12, 10, 8, 6 attacks** for tiers 1–8. Defaults are starting values only and are adjustable with `--targets`.
- These estimates do not count dodge, healing, or monster groups.

| Bậc | Player Lv | Quái tham chiếu | HP quái | Nhát kiếm | Đòn quái hiện tại | Tỷ lệ đòn quái/nhát kiếm | Mục tiêu | Sát thương chuẩn đề xuất | Hệ số hiện tại | Đòn sau đề xuất |
|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 Sơ cấp | 88 | Thây ma (zombie) Lv.85 | 2.969 | 4 | 30 | 7.500× | 40 | 27 | 0.77× | 39 |
| 2 Trung cấp | 200 | Centaur chiến binh lưu vong (centaur_chien_binh) Lv.200 | 17.281 | 6 | 25 | 4.167× | 30 | 4.073 | 0.80× | 30 |
| 3 Cao cấp | 295 | Xà vương (basilisk) Lv.293 | 62.228 | 12 | 22 | 1.833× | 22 | 12.856 | 0.99× | 22 |
| 4 Thượng cấp | 420 | Đại hải xà (great_sea_serpent) Lv.418 | 165.546 | 17 | 17 | 1.000× | 16 | 35.673 | 1.02× | 16 |
| 5 Tinh thông | 540 | Hydra trưởng thành (hydra_truong_thanh) Lv.538 | 488.222 | 30 | 14 | 0.467× | 12 | 86.075 | 1.16× | 12 |
| 6 Đại sư | 635 | Titan (titan) Lv.640 | 820.093 | 99 | 10 | 0.101× | 10 | 117.434 | 0.94× | 10 |
| 7 Sử thi | 745 | Typhon (typhon) Lv.755 | 1.964.836 | 87 | 9 | 0.103× | 8 | 214.315 | 1.06× | 8 |
| 8 Huyền thoại | 875 | Hỗn mang nguyên thủy (primordial_chaos) Lv.875 | 12.205.928 | 476 | 7 | 0.015× | 6 | 424.388 | 1.03× | 6 |

**Không có cảnh báo: Sát thương chuẩn đề xuất tăng dần qua cả 8 bậc.**

Sát thương đề xuất là giá trị nguyên nhỏ nhất theo công thức hiện hành để số đòn quái không vượt mục tiêu; phép tính làm tròn ATK loài như runtime.
