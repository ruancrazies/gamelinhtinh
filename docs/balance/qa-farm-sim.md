# Farm EXP simulation

- Nguồn dữ liệu: `data/game_data.json`.
- Tốc độ farm: **4 kill/phút — GIẢ ĐỊNH** (đổi bằng `--kills-per-min`).
- Cửa sổ farm: loài có khoảng level giao với [L−3, L+3]; chọn level cao nhất của loài không vượt L+3.
- Chỉ dùng loài bậc 1–9 vì bậc 10 chưa được spawn trong game. EXP của quái tăng theo EXP cần để lên cấp; hệ số chênh level hiện là 1.0.

## Farm tối ưu tại các mốc

| Player Lv | Loài farm tối ưu | Monster Lv | EXP/kill | Kill lên level kế |
|---:|---|---:|---:|---:|
| 1 | Chất nhờn (slime) | 4 | 98 | 2 |
| 2 | Chất nhờn (slime) | 5 | 142 | 3 |
| 3 | Chất nhờn (slime) | 6 | 192 | 4 |
| 4 | Chất nhờn (slime) | 7 | 248 | 4 |
| 5 | Chất nhờn (slime) | 8 | 309 | 5 |
| 6 | Chất nhờn (slime) | 9 | 375 | 6 |
| 7 | Chất nhờn (slime) | 10 | 447 | 6 |
| 8 | Chất nhờn (slime) | 11 | 523 | 6 |
| 9 | Chất nhờn (slime) | 12 | 603 | 7 |
| 10 | Chất nhờn (slime) | 13 | 689 | 7 |
| 11 | Chất nhờn (slime) | 14 | 778 | 7 |
| 12 | Chất nhờn (slime) | 15 | 872 | 7 |
| 13 | Tiểu quỷ (imp) | 16 | 970 | 8 |
| 14 | Tiểu quỷ (imp) | 17 | 1072 | 8 |
| 15 | Tiểu quỷ (imp) | 18 | 1178 | 8 |
| 16 | Tiểu quỷ (imp) | 19 | 1288 | 8 |
| 17 | Tiểu quỷ (imp) | 20 | 1402 | 8 |
| 18 | Tiểu quỷ (imp) | 21 | 1519 | 8 |
| 19 | Tiểu quỷ (imp) | 22 | 1641 | 8 |
| 20 | Tiểu quỷ (imp) | 23 | 1765 | 8 |
| 21 | Tiểu quỷ (imp) | 24 | 1894 | 9 |
| 22 | Tiểu quỷ (imp) | 25 | 2026 | 9 |
| 23 | Tiểu quỷ (imp) | 26 | 2161 | 9 |
| 24 | Tiểu quỷ (imp) | 27 | 2300 | 9 |
| 25 | Tiểu quỷ (imp) | 28 | 2442 | 9 |
| 26 | Tiểu quỷ (imp) | 29 | 2588 | 9 |
| 27 | Tiểu quỷ (imp) | 30 | 2737 | 9 |
| 28 | Tiểu quỷ (imp) | 31 | 2889 | 9 |
| 29 | Tiểu quỷ (imp) | 32 | 3044 | 9 |
| 30 | Tiểu quỷ (imp) | 33 | 3203 | 9 |
| 31 | Tiểu quỷ (imp) | 34 | 3365 | 9 |
| 32 | Tiểu quỷ (imp) | 35 | 3529 | 9 |
| 33 | Tiểu quỷ (imp) | 36 | 3697 | 9 |
| 34 | Tiểu quỷ (imp) | 37 | 3868 | 9 |
| 35 | Tiểu quỷ (imp) | 38 | 4042 | 9 |
| 36 | Tiểu quỷ (imp) | 39 | 4219 | 9 |
| 37 | Tiểu quỷ (imp) | 40 | 4399 | 9 |
| 38 | Kobold (kobold) | 41 | 4582 | 9 |
| 39 | Kobold (kobold) | 42 | 4768 | 9 |
| 40 | Kobold (kobold) | 43 | 4957 | 9 |
| 41 | Kobold (kobold) | 44 | 5149 | 9 |
| 42 | Kobold (kobold) | 45 | 5343 | 9 |
| 43 | Bộ xương (skeleton) | 46 | 5541 | 9 |
| 44 | Bộ xương (skeleton) | 47 | 5741 | 9 |
| 45 | Bộ xương (skeleton) | 48 | 5944 | 9 |
| 46 | Bộ xương (skeleton) | 49 | 6149 | 10 |
| 47 | Bộ xương (skeleton) | 50 | 6358 | 10 |
| 48 | Bộ xương (skeleton) | 51 | 6569 | 10 |
| 49 | Bộ xương (skeleton) | 52 | 6783 | 10 |
| 50 | Bộ xương (skeleton) | 53 | 6999 | 10 |
| 51 | Bộ xương (skeleton) | 54 | 7219 | 10 |
| 52 | Bộ xương (skeleton) | 55 | 7440 | 10 |
| 53 | Bộ xương (skeleton) | 56 | 7665 | 10 |
| 54 | Bộ xương (skeleton) | 57 | 7892 | 10 |
| 55 | Bộ xương (skeleton) | 58 | 8122 | 10 |
| 56 | Bộ xương (skeleton) | 59 | 8354 | 10 |
| 57 | Bộ xương (skeleton) | 60 | 8589 | 10 |
| 58 | Bộ xương (skeleton) | 61 | 8827 | 10 |
| 59 | Bộ xương (skeleton) | 62 | 9067 | 10 |
| 60 | Bộ xương (skeleton) | 63 | 9309 | 10 |
| 70 | Thây ma (zombie) | 73 | 11871 | 10 |
| 85 | Thây ma (zombie) | 88 | 16158 | 10 |
| 105 | Sói quỷ (bầy đêm) (dire_wolf_2) | 108 | 22654 | 10 |
| 125 | Rương bẫy (mimic) | 128 | 29984 | 10 |
| 155 | Rương bẫy (mimic) | 158 | 42441 | 10 |
| 185 | Quỷ ăn xác (ghoul) | 188 | 47173 | 12 |
| 220 | Ogre lưu vong (lesser_ogre) | 223 | 62522 | 12 |
| 260 | Manticore (manticore) | 263 | 70240 | 14 |
| 300 | Chimera (chimera) | 303 | 88723 | 14 |
| 400 | Kraken non (lesser_kraken) | 403 | 142600 | 14 |
| 500 | Đại bàng Roc (roc_khong_lo) | 503 | 205255 | 14 |
| 600 | Phượng hoàng tai ương (calamity_phoenix) | 603 | 322610 | 12 |
| 700 | Nidhoggr (nidhoggr) | 703 | 498630 | 10 |
| 800 | Tiamat (tiamat) | 803 | 1036381 | 6 |
| 900 | Hỗn mang nguyên thủy (primordial_chaos) | 903 | 1257835 | 6 |
| 999 | Hỗn Độn (hundun) | 1000 | 2231053 | 4 |

## Khoảng trống và tốc độ lên cấp

- Không có loài farm phủ cửa sổ ở các level trong phạm vi 1–1000: **không có**.
- Tường grind (>150 kill/level): **không có**.
- Lên cấp quá nhanh (<3 kill/level): **1**.

### Loài lệch khoảng level của bậc

Không có loài nào lệch khoảng level của bậc.

## Kill cộng dồn và thời gian

| Mốc | Kill cộng dồn | Phút ở tốc độ giả định | Giờ |
|---|---:|---:|---:|
| Lv.10 | 43 | 10.8 | 0.18 |
| Lv.30 | 209 | 52.3 | 0.87 |
| Lv.55 | 443 | 110.8 | 1.85 |
| Lv.105 | 943 | 235.8 | 3.93 |

Cộng dồn tính mỗi level L cần lên L+1, farm loài tối ưu của level đó; không tính hồi sinh, di chuyển, thời gian tìm quái hay loot.
