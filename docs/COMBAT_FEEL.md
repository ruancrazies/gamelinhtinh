# Combat Feel (Cảm giác trúng đòn)

Lớp trình chiếu phía client tạo cảm giác va chạm khi chiến đấu: **hit-stop**, **rung camera**, **chớp sáng mục tiêu**, **tia lửa va chạm**, và **chớp đỏ viền màn hình** khi người chơi bị đánh. Toàn bộ nằm trong một cửa vào duy nhất `CombatFeel` (`apps/client/src/game/CombatFeel.ts`), không can thiệp `packages/shared/src`, không đổi luật hay cân bằng gameplay.

---

## 1. Bảng cấu hình `COMBAT_FEEL`

Nguồn sự thật: [`apps/client/src/game/combatFeelConfig.ts`](../apps/client/src/game/combatFeelConfig.ts). Toàn bộ giá trị dưới đây là **(tạm)** để chỉnh khi chơi thử.

| `kind` | Ngữ cảnh | Hit-stop (ms) | Rung camera (0..1) | Chớp mục tiêu (ms) | Tia lửa (số hạt) | Tuổi hạt (s) | Ghi chú |
| --- | --- | ---: | ---: | ---: | :---: | :---: | --- |
| `light` | Đòn đánh thường (đòn 1–2) | 45 | 0.04 | 70 | 6–8 | 0.15–0.21 | Trắng–vàng nhạt (`0xfff3c8`) |
| `finisher` | Đòn cuối chuỗi combo (`slash_3`) | 70 | 0.07 | 90 | 8–11 | 0.17–0.23 | Trắng–vàng nhạt, kích thước ×1.25 |
| `heavy` | Đòn gây `knockdown` (ngoài combo cuối) | 100 | 0.12 | 110 | 9–12 | 0.18–0.25 | Kích thước ×1.25 |
| `kill` | Đòn kết liễu mục tiêu | 120 | 0.10 | 120 | 10–12 | 0.19–0.25 | Chớp vàng ấm, kích thước ×1.25 |
| `spell_small` | Phép tia nhỏ / nhịp phun lửa | 30 | 0.03 | 70 | 6–8 | 0.15–0.20 | Theo màu hệ / `spell.color` |
| `spell_big` | Phép nổ diện rộng (Hỏa Cầu...) | 80 | 0.15 | 100 | 10–12 | 0.18–0.25 | Giảm theo khoảng cách tới người chơi (`falloffRadius = 22 m`, bậc 2) |
| `taken` | Người chơi bị đánh trúng | 60 | 0.14 | — | 6–8 | 0.15–0.22 | Chớp đỏ viền màn hình (`alpha = 0.34`, `0.26 s`) |

Các hằng bảo vệ:
- `HITSTOP_AFFECTS_GAMEPLAY_TIMERS = false`: hit-stop **chỉ** dừng hoạt ảnh người đánh / mục tiêu bị trúng và làm chậm `CombatFx` (`fxTimeScale = 0.08`). Không làm chậm `worldClock`, hồi chiêu, thể lực, hồi máu, DoT, hay bất kỳ bộ đếm gameplay nào.
- `MAX_HITSTOP_MS = 150`: trần cứng cho hit-stop; nhiều mục tiêu trúng cùng lúc không cộng dồn vô hạn (`Math.max` có trần, không cộng dồn).
- Rung camera dùng nhiễu đa tần số suy giảm theo hàm mũ (`decayRate = 13.5 /s`, `maxOffsetM = 0.42 m`, `maxRollRad = 0.024 rad`), biên độ trần `0.35`, tự về `0` sau ~0.35 s.
- Điểm gọi âm thanh: `onHitSound(kind)` (hiện là hàm rỗng, chưa gắn asset).

### Theo bậc chất lượng (`QualityManager`)

| Tier | Tia lửa | Chớp mục tiêu | Chớp đỏ viền | Hit-stop | Rung camera |
| --- | :---: | :---: | :---: | :---: | :---: |
| `low` | ×0.5 số hạt | Tắt | Tắt | Giữ nguyên | ×0.6 (nhẹ) |
| `medium` | ×1.0 | Bật | Bật | Giữ nguyên | ×1.0 |
| `high` | ×1.0 | Bật | Bật | Giữ nguyên | ×1.0 |

---

## 2. Cách tắt / điều chỉnh

- **Tham số URL**: thêm `?feel=0` để tắt toàn bộ lớp Combat Feel (dùng cho so sánh A/B và chụp ảnh QA).
- **Thanh HUD trên cùng (cạnh nút chọn Quality `LOW / MEDIUM / HIGH`)**: nút `FEEL: ON/OFF` và thanh trượt `Rung 0%–100%` (`shakeScale`).
- **Debug Panel (phím `H`)**: mục *Cảm giác trúng đòn (Combat Feel)* đồng bộ hai chiều với thanh HUD.
- **Khả năng tiếp cận (`prefers-reduced-motion: reduce`)**: tự động đặt `shakeScale = 0` ngay khi khởi tạo (người dùng vẫn có thể kéo thanh trượt thủ công nếu muốn).
- **Chế độ camera & QA**: rung camera **chỉ** áp dụng ở chế độ `play`; tự tắt ở `orbit`, `fly`, khi chuyển bookmark, và khi chụp QA (`?freeze=1` / `jumpToShot`).

---

## 3. Hiệu năng & Object Pool

Toàn bộ hiệu ứng trúng đòn đều dùng object pool cấp phát sẵn một lần lúc khởi tạo:
- `CombatFx`: 24 slash arcs (4 geometry mẫu dùng chung theo góc cung), 256 hạt tia lửa trên **1 `THREE.InstancedMesh` duy nhất** (1 draw call), 48 thẻ DOM số sát thương.
- `CombatFeel`: 48 slot chớp mục tiêu cố định (`emissive` trực tiếp trên material riêng của từng `MonsterBody` / `Humanoid`, không clone material), 1 thẻ DOM viền đỏ cố định.
- `SpellSystem`: 12 cầu chớp nổ dựng sẵn.

Đo thực tế (Medium tier, 1280×720, 20 quái đứng trước mặt bị đánh liên tục mỗi 3 khung hình trong 90 khung, `window.__HUB_CITY__.combat`):
- **Trước (`?feel=0`)**: trung bình **14.38 ms/khung** (`p50 = 14.4 ms`, `p95 = 16.4 ms`), CPU dispatch FX = `0.040 ms/khung`.
- **Sau (`?feel=1`, bão hòa 256 hạt + 24 slash + 20 chớp)**: trung bình **15.38 ms/khung** (`p50 = 15.2 ms`, `p95 = 17.7 ms`, chênh **+1.00 ms/khung** ở tải cực đại), CPU dispatch = `0.104 ms/khung` (+0.064 ms/khung).
- **Số cấp phát mới mỗi đòn (`runtimeAllocations`)**: **0**.

Ảnh so sánh trước/sau lưu tại [`docs/combat_feel_shots/`](./combat_feel_shots/):
- Đòn thường: `01_light_before.png` vs `02_light_after.png`
- Đòn cuối combo (`slash_3`): `03_finisher_before.png` vs `04_finisher_after.png`
- Phép nổ lớn (`Hỏa Cầu`): `05_spell_big_before.png` vs `06_spell_big_after.png`

---

## 4. Điểm hạn chế đã biết

1. **Lệch nhẹ giữa hoạt ảnh đóng băng và bộ đếm gameplay khi hit-stop dài**: Vì `HITSTOP_AFFECTS_GAMEPLAY_TIMERS = false`, trong lúc nhân vật và mục tiêu đứng khựng 70–120 ms (`finisher`, `heavy`, `kill`), `attackTime` và `comboTimer` vẫn chạy theo thời gian thực. Sau khi hết hit-stop, tư thế vung kiếm sẽ nhảy tiếp sang khung ứng với `attackTime` hiện tại (mất khoảng 10–18% đoạn thu kiếm của `slash_3`, và ở đòn `kill` 120 ms quái bắt đầu ngã hơi đột ngột ngay khi tan băng). Đây là đánh đổi có chủ ý để không làm lệch đồng hồ gameplay; nếu cần mượt hơn về sau có thể kéo giãn tốc độ phát phần recovery riêng ở lớp trình chiếu thay vì bật cờ dừng timer gameplay.
2. **Đòn `slash_3` dùng `finisher` thay vì `heavy`**: Trong `BASIC_COMBO`, đòn thứ 3 vừa là đòn cuối chuỗi vừa có `reaction = 'knockdown'`. Hiện `PlayerController` ưu tiên phân loại đòn cuối combo thành `finisher` (70 ms) và dành `heavy` (100 ms) cho các đòn nặng/knockdown riêng trong tương lai (như đòn giữ chuột bọc ma pháp ở GDD Chương 4).
3. **Vật liệu nhân vật/quái chia sẻ về sau**: Hiện mỗi `MonsterBody` và `Humanoid` sở hữu mảng `MeshStandardMaterial` riêng nên chỉnh `emissive` không làm nhấp nháy quái cùng loài. Nếu sau này tối ưu sang chia sẻ material chung cho nhiều quái cùng loại (hoặc `InstancedMesh` cho quái), cần chuyển `setHitFlash` sang per-instance uniform/attribute hoặc `instanceColor`.
4. **Chưa có âm thanh va chạm**: Mới có điểm gọi `onHitSound(kind)`, cảm giác đánh sẽ đầy đặn hơn rõ rệt khi ghép thêm âm thanh sắc nét đồng bộ với khung hit-stop.

## Hiệu ứng phép (`SpellVfx.ts`)

- `SpellVfx` giữ toàn bộ pool: 1300 hạt billboard (lửa, khói, tia, quầng sáng) trong 1 draw call, vết trên mặt đất (sóng xung kích, vết cháy, vòng niệm chú) trong 1 draw call, mỗi quả cầu lửa thêm 1 draw call.
- `SpellSystem` quyết định phép nào hiện gì. Chỉ là hình ảnh, không đụng luật chiến đấu.
- Nhiễu của hạt lấy từ texture nướng sẵn. Đừng tính nhiễu trong shader hạt: hạt chồng nhau nhiều nên từng tốn khoảng 16 ms mỗi khung khi có 3 vụ nổ lớn liên tục.
- Cả hệ phép dùng chung một `PointLight` (thêm đèn sẽ làm shader phải biên dịch lại). Độ sáng giảm vào ban ngày qua `lightScale`.
- Mức Low giảm nửa số hạt qua `density`.
- Online: đạn của mọi người vẽ từ snapshot, vụ nổ vẽ từ sự kiện `spellImpact`. Vòng niệm chú, Phun Lửa và Đốm Lửa của người chơi khác chưa hiện, vì snapshot chưa gửi trạng thái đó.

### Phép trong sheet "Các loại ma pháp"

- Luật ở `packages/shared/src/spellCatalog.ts`, tên và mô tả ở `spellTexts.ts`. Thêm phép mới thì sửa cả hai, rồi chạy `npm run qa:spell-catalog`.
- Hình ở `SpellScenery.ts`: bảng màu theo hệ, vùng trên mặt đất, tường, khiên, quái triệu hồi. Server gửi sự kiện `spellFx`, offline và online vẽ chung một đường.
- Trên nền sáng ban ngày, hạt phát sáng gần như vô hình. Tuyết, gió và sấm phải kèm hạt `Smoke` (che nền) thì mới thấy.
- Phím B mở Sách phép. Bộ phép lưu trong trình duyệt; online thì server kiểm tra lại và từ chối khi đang giao tranh.
- Chưa có: `cong_khong_gian`, `khoi_tu_hoi_sinh`, `phap_tran_than_ky`, `bi_thuat_cuong_hoa`.
- Biến hình: luật là `shift` trong `spellCatalog.ts`, trạng thái là các khóa `form*` trong `playerEffects.ts`, hình ở `FormBody.ts` (dùng lại model quái). Cự thú chỉ to về hình: va chạm vẫn theo cỡ người để không kẹt cửa.
