# Farm EXP simulation

- Nguồn dữ liệu: `du_lieu_game_gamelinhtinh_hoan_thien.xlsx` và `data/game_data.json`.
- Tốc độ farm: **4 kill/phút — GIẢ ĐỊNH** (đổi bằng `--kills-per-min`).
- Cửa sổ farm: loài có khoảng level giao với [L−3, L+3]; chọn level cao nhất của loài không vượt L+3.
- Chỉ dùng loài bậc 1–8 vì các bậc 9–10 hiện không được spawn trong game. EXP gồm tăng trưởng +8% mỗi level từ level thấp nhất của loài; hệ số chênh level hiện là 1.0.
- So sánh sheet lấy giá trị số đã lưu trong ô Excel; ô trống hoặc công thức không có cached value được hiển thị là —.

## Farm tối ưu tại các mốc

| Player Lv | Loài farm tối ưu | Monster Lv | EXP/kill | Kill lên level kế | Sheet “Số quái cùng cấp” (chênh lệch) |
|---:|---|---:|---:|---:|---:|
| 1 | Chất nhờn (slime) | 3 | 21 | 5 | 6; -1 (0.89×) |
| 2 | Chất nhờn (slime) | 3 | 21 | 15 | — |
| 3 | Oan hồn nhỏ (lesser_wraith) | 6 | 85 | 8 | 34; -26 (0.23×) |
| 4 | Oan hồn nhỏ (lesser_wraith) | 7 | 92 | 11 | — |
| 5 | Oan hồn nhỏ (lesser_wraith) | 8 | 99 | 15 | 79; -64 (0.19×) |
| 6 | Oan hồn nhỏ (lesser_wraith) | 9 | 105 | 19 | — |
| 7 | Oan hồn nhỏ (lesser_wraith) | 10 | 112 | 23 | — |
| 8 | Oan hồn nhỏ (lesser_wraith) | 11 | 119 | 26 | — |
| 9 | Oan hồn nhỏ (lesser_wraith) | 11 | 119 | 32 | — |
| 10 | Quỷ ăn xác (ghoul) | 13 | 119 | 38 | 53; -15 (0.72×) |
| 11 | Quỷ ăn xác (ghoul) | 13 | 119 | 44 | — |
| 12 | Quỷ ăn xác (ghoul) | 13 | 119 | 51 | — |
| 13 | Gà quỷ (cockatrice) | 16 | 380 | 19 | — |
| 14 | Gà quỷ (cockatrice) | 17 | 410 | 19 | — |
| 15 | Gà quỷ (cockatrice) | 18 | 441 | 20 | 103; -83 (0.19×) |
| 16 | Gà quỷ (cockatrice) | 19 | 471 | 21 | — |
| 17 | Gà quỷ (cockatrice) | 20 | 502 | 22 | — |
| 18 | Gà quỷ (cockatrice) | 21 | 532 | 23 | — |
| 19 | Gà quỷ (cockatrice) | 22 | 562 | 23 | — |
| 20 | Gà quỷ (cockatrice) | 23 | 593 | 24 | 37; -13 (0.65×) |
| 21 | Gà quỷ (cockatrice) | 24 | 623 | 25 | — |
| 22 | Gà quỷ (cockatrice) | 24 | 623 | 27 | — |
| 23 | Gà quỷ (cockatrice) | 24 | 623 | 29 | — |
| 24 | Gargoyle trưởng thành (gargoyle_2) | 27 | 623 | 31 | — |
| 25 | Gargoyle trưởng thành (gargoyle_2) | 27 | 623 | 33 | — |
| 26 | Gargoyle trưởng thành (gargoyle_2) | 27 | 623 | 35 | — |
| 27 | Gargoyle trưởng thành (gargoyle_2) | 27 | 623 | 37 | — |
| 28 | Gargoyle trưởng thành (gargoyle_2) | 27 | 623 | 40 | — |
| 29 | Gargoyle trưởng thành (gargoyle_2) | 27 | 623 | 42 | — |
| 30 | Gargoyle trưởng thành (gargoyle_2) | 27 | 623 | 44 | 72; -28 (0.61×) |
| 31 | — | — | — | — | — |
| 32 | — | — | — | — | — |
| 33 | Kraken non (lesser_kraken) | 36 | 1600 | 21 | — |
| 34 | Kraken non (lesser_kraken) | 37 | 1728 | 20 | — |
| 35 | Kraken non (lesser_kraken) | 38 | 1856 | 20 | — |
| 36 | Kraken non (lesser_kraken) | 39 | 1984 | 19 | — |
| 37 | Kraken non (lesser_kraken) | 40 | 2112 | 19 | — |
| 38 | Kraken non (lesser_kraken) | 41 | 2240 | 19 | — |
| 39 | Kraken non (lesser_kraken) | 42 | 2368 | 18 | — |
| 40 | Kraken non (lesser_kraken) | 43 | 2496 | 18 | 28; -9 (0.65×) |
| 41 | Kraken non (lesser_kraken) | 44 | 2624 | 18 | — |
| 42 | Kraken non (lesser_kraken) | 45 | 2752 | 18 | — |
| 43 | Kraken non (lesser_kraken) | 46 | 2880 | 18 | — |
| 44 | Kraken non (lesser_kraken) | 47 | 3008 | 18 | — |
| 45 | Kraken non (lesser_kraken) | 48 | 3136 | 18 | — |
| 46 | Kraken non (lesser_kraken) | 49 | 3264 | 17 | — |
| 47 | Kraken non (lesser_kraken) | 50 | 3392 | 17 | — |
| 48 | Kraken non (lesser_kraken) | 50 | 3392 | 18 | — |
| 49 | Kraken non (lesser_kraken) | 50 | 3392 | 19 | — |
| 50 | Kraken non (lesser_kraken) | 50 | 3392 | 19 | — |
| 51 | Kraken non (lesser_kraken) | 50 | 3392 | 20 | — |
| 52 | Kraken non (lesser_kraken) | 50 | 3392 | 20 | — |
| 53 | Kraken non (lesser_kraken) | 50 | 3392 | 21 | — |
| 54 | Kraken (kraken) | 55 | 3264 | 23 | — |
| 55 | Kraken (kraken) | 55 | 3264 | 23 | 47; -23 (0.49×) |
| 56 | Kraken (kraken) | 55 | 3264 | 24 | — |
| 57 | Kraken (kraken) | 55 | 3264 | 25 | — |
| 58 | Kraken (kraken) | 55 | 3264 | 25 | — |
| 59 | Cổ linh (ancient_spirit) | 62 | 6500 | 13 | — |
| 60 | Cổ linh (ancient_spirit) | 63 | 7020 | 13 | — |
| 70 | Cổ linh (ancient_spirit) | 73 | 12220 | 10 | 17; -7 (0.59×) |
| 85 | Thụ nhân cổ (ancient_treant) | 85 | 14820 | 11 | 24; -12 (0.47×) |
| 105 | Titan (titan) | 108 | 33000 | 7 | 9; -2 (0.80×) |
| 125 | Titan (titan) | 125 | 67000 | 5 | 12; -6 (0.43×) |
| 155 | Nidhoggr (nidhoggr) | 158 | 133000 | 4 | 4; 0 (0.93×) |
| 185 | Nidhoggr (nidhoggr) | 185 | 338200 | 2 | 6; -4 (0.34×) |
| 220 | Tiamat (tiamat) | 223 | 462000 | 2 | 2; 0 (0.95×) |
| 260 | Tiamat (tiamat) | 260 | 1498000 | 1 | 3; -2 (0.36×) |
| 300 | — | — | — | — | 1; — |
| 400 | — | — | — | — | 1; — |
| 500 | — | — | — | — | 2; — |

## Khoảng trống và tốc độ lên cấp

- Không có loài farm phủ cửa sổ ở các level trong phạm vi 1–500: **31–32, 89–100, 129–149, 189–215, 264–500**.
- Tường grind (>150 kill/level): **không có**.
- Lên cấp quá nhanh (<3 kill/level): **169–188, 217–263**.

### Loài lệch khoảng level của bậc

| Loài | Bậc | Khoảng loài | Khoảng bậc |
|---|---:|---:|---:|
| Hỗn Độn (hundun) | Bậc 9 | 219–260 | 261–380 |

## Kill cộng dồn và thời gian

| Mốc | Kill cộng dồn | Phút ở tốc độ giả định | Giờ |
|---|---:|---:|---:|
| Lv.10 | 154 | 38.5 | 0.64 |
| Lv.30 | 757 | 189.3 | 3.15 |
| Lv.55 | không đạt được: thiếu quái tối ưu ở Lv.31 | — | — |
| Lv.105 | không đạt được: thiếu quái tối ưu ở Lv.31 | — | — |

Cộng dồn tính mỗi level L cần lên L+1, farm loài tối ưu của level đó; không tính hồi sinh, di chuyển, thời gian tìm quái hay loot.
