# Giai đoạn 6 — Hạ tầng "địa điểm mesh" và va chạm đa tầng

Heightfield của thế giới chỉ cho một mặt đất 2.5D: mỗi điểm `(x, z)` có đúng một độ cao. Nghịch Thiên thành (Giai đoạn 7) và Cung điện đáy biển (Giai đoạn 8) cần thứ heightfield không có: mặt đi bộ chồng lên nhau, khoảng trống bên dưới, vách và trần. Giai đoạn này dựng phần hạ tầng đó và thử bằng một bệ đá lơ lửng. Đồ họa của thế giới hiện có, mực nước và dữ liệu địa hình không đổi.

## Tiêu chí (viết trước khi sửa và đo, 2026-12-17)

| Hạng mục | Mục tiêu |
| :--- | :--- |
| Nghiệm thu của kế hoạch | Có mesh thử trôi lơ lửng; đi lên được và đứng yên trên nó; server (headless) tính đúng chiều cao theo tầng; `qa:world` có ca kiểm thử đa tầng |
| Dùng chung client/server | Toàn bộ truy vấn tầng và bước vật lý theo trục dọc nằm trong `packages/shared/src`, không import Three.js. Client và QA headless gọi cùng một hàm |
| Đứng yên | Đứng trên bệ `10 s` ở `60 Hz`: lệch độ cao `≤ 1 mm`, không rơi, không rung |
| Hai tầng cùng `(x, z)` | Người dưới đất và người trên bệ ở cùng `(x, z)` nhận hai độ cao khác nhau, đúng từng mặt (`≤ 1 cm` so với mặt thiết kế) |
| Vách và trần | Không đi xuyên thân bệ ở tầm ngang người; nhảy dưới phần thấp của bệ thì đụng trần; đi dưới phần cao của bệ thì lọt qua |
| Mép bệ | Bước khỏi mép thì rơi và đáp đúng mặt đất |
| Thế giới không có địa điểm mesh | Không có địa điểm nào đăng ký thì mọi truy vấn trả đúng `getWalkableSurfaceHeight` cũ (lệch `0`), chi phí thêm chỉ là một phép kiểm tra |
| Độ chính xác độ sâu | Ở khoảng cách mesh LOD còn hiện, sai số bộ đệm độ sâu `24-bit` nhỏ hơn khoảng cách giữa hai mặt gần nhau nhất của LOD đó. Ngoài tầm đó chỉ còn impostor một mặt, nên không có Z-fighting đến `6.5 km` |
| Độ chính xác `float32` | Sai số làm tròn vị trí đỉnh ở toạ độ lớn nhất của thế giới và ở độ cao `1100 m` `≤ 2 mm` |
| Impostor xa | Nhìn được từ mọi hướng, kể cả nhìn từ dưới lên (đảo bay). Được chiếu sáng theo mặt trời và bầu trời hiện tại, có sương khí quyển như mesh thật |
| Quy trình asset | Một lệnh `npm run build:landmarks` dựng LOD, nén, sinh dữ liệu mặt đi bộ và kiểm tra giấy phép trong `CREDITS.md`. Thiếu dòng giấy phép thì dừng |
| Hồi quy | Không bật `?ml=test` thì ảnh và thời gian GPU không đổi |

## Kết quả (2026-12-18)

| Hạng mục | Kết quả | Đạt? |
| :--- | :--- | :---: |
| Mesh thử lơ lửng | Bệ đá `~30 × 20 m`, mặt trên cao `8 m`, đáy hình nón ngược thấp nhất `2.1 m` trên mặt đất, dốc `24°` dài `~19 m`, 4 cột đá, đá trôi trang trí. Bật bằng `?ml=test`; người chơi xuất hiện ở chân dốc | ĐẠT |
| Đi lên và đứng yên (headless) | Từ mặt đất lên giữa bệ, đứng `10 s`: lệch `0.000 mm`, `0` khung hình lơ lửng | ĐẠT |
| Đi lên trong client | Nhấn giữ `W` trong trình duyệt: độ cao `4.80 → 12.80 m`, đứng yên trên bệ | ĐẠT |
| Hai tầng cùng `(x, z)` | 5/5 điểm: người dưới đất đúng độ cao mặt đất (lệch `0`), người trên bệ đúng mặt bệ | ĐẠT |
| Lưới mặt đi bộ so với mesh LOD0 thật | Lòng mặt phẳng: `1499` điểm, lệch tối đa `4.6 mm`. Đường nối bệ–dốc: `17.3 mm` (giới hạn lý thuyết của lưới `0.5 m` là `81 mm`) | ĐẠT |
| Vách và trần | Nhảy dưới đáy nón: đầu dừng ở `2.12 m` (nhảy tự do lên tới `2.93 m`). Đi ngang vào thân dốc: bị chặn ở `z = −1.95` (mép `−1.80`). Đi dưới bệ: lọt qua, lệch mặt đất `0 mm` | ĐẠT |
| Mép bệ | Bước khỏi mép: rơi và đáp đúng mặt đất (lệch `0 mm`) | ĐẠT |
| Collider theo tầng | Cột đá chặn người trên bệ (dừng `1.11 m` từ trục), người dưới đất đi xuyên qua dưới cột | ĐẠT |
| Không có địa điểm mesh | `4000` điểm: `supportHeight` = `getWalkableSurfaceHeight` (lệch `0`), không vách, không trần | ĐẠT |
| Tất định | Hai lượt mô phỏng cho cùng toạ độ từng bit | ĐẠT |
| Độ sâu `24-bit` | `near = 0.6`: bước độ sâu `0.234 m` ở `1534 m` (xa nhất còn mesh), nhỏ hơn khe nhỏ nhất của LOD2 (`0.90 m`). Xa hơn chỉ còn impostor một mặt (bước độ sâu ở `6.5 km` là `4.2 m`, nên mesh nhiều mặt sẽ nhấp nháy nếu vẽ ở đó) | ĐẠT |
| `float32` | Nửa ulp ở toạ độ lớn nhất `27648 m`: `0.98 mm`; ở `y = 1100 m`: `0.061 mm` | ĐẠT |
| Impostor | Ở `300 m` impostor và LOD2 khớp hình dáng, màu, kích thước; chuyển LOD và gỡ LOD khi ra xa hoạt động (`LOD0 → LOD1 → LOD2 → impostor` ở `180 / 600 / 1500 m`) | ĐẠT |
| Quy trình asset | `npm run build:landmarks`: LOD0 `6576` tam giác `96.7 KB`, LOD1 `1938` / `32.7 KB`, LOD2 `530` / `11.6 KB` (lượng tử hoá ≈ 2× nhỏ hơn `float32`). Thiếu dòng trong `CREDITS.md` thì dừng | ĐẠT |
| Hiệu năng (T500, `1920×1080`, `npm run qa:perf -- --landmark` và `--landmark --no-ml`, trung vị 3 lượt) | 90 m (LOD0): Medium `11.14` / không bệ `11.25 ms`, High `15.65` / `15.37 ms` (`+0.28`). 2 km (impostor): Medium `12.65` / `12.62`, High `17.04` / `17.00 ms`. Draw call `+15–20` ở gần, `+10` ở xa | ĐẠT |
| Hồi quy | Không có `?ml=` thì streamer không tải gì, mọi truy vấn độ cao như cũ; `qa:world`, `qa:spells`, `qa:data`, `npm run build` đạt | ĐẠT |

### Cách hoạt động
- **`packages/shared/src/meshLandmarks.ts`:** mỗi địa điểm có các tầng lưới cục bộ, ba kênh `walkTop` / `solidBottom` / `solidTop` (`uint16`). `supportHeight` chọn mặt cao nhất không quá `STEP_UP = 0.75 m` trên chân, không thấp hơn mặt đất. `blocks` coi thân địa điểm là vách, `ceiling` coi đáy là trần. Không import Three.js.
- **`packages/shared/src/walkPhysics.ts`:** `stepVertical` (trọng lực, đáp đất, rơi khỏi mép, đụng trần) và `moveHorizontal` / `canStep` (dốc, vách). `PlayerController` và QA headless gọi cùng các hàm này.
- **`packages/shared/src/meshLandmarkCatalog.ts`:** vị trí, xoay, khoảng cách LOD, tầm impostor. Mục bật sẵn trong game thật đánh dấu `enabledByDefault`.
- **`apps/client/scripts/buildMeshLandmarks.ts`:** đọc GLB từ Blender ở `assets-src/landmarks/<mã>.glb` (quy ước tên node `LOD0_*`, `WALK_*`, `COL_BOX_*`, `COL_CYL_*`, `DECOR`) hoặc sinh mesh thử. Ghi các file LOD đã lượng tử hoá (`KHR_mesh_quantization`, không cần package mới) và lưới mặt đi bộ, rồi kiểm tra ngân sách tam giác, LOD thô dần, khe mặt nhỏ nhất và giấy phép.
- **`apps/client/src/world/MeshLandmarkStreamer.ts`:** tải LOD thô nhất lúc khởi động và bake impostor từ nó, tải LOD mịn khi lại gần, gỡ khi ra xa. Có trễ `5 %` để không nhảy qua lại ở ranh giới.
- **`apps/client/src/world/LandmarkImposter.ts`:** impostor bát diện phủ cả hình cầu, `12 × 12` hướng, albedo + pháp tuyến. Được chiếu sáng như `MeshStandardMaterial` và có sương khí quyển qua `SceneMaterialPatcher`.
- QA: `packages/shared/scripts/qaMultiLayer.ts` (chạy trong `npm run qa:world`). Debug trong trình duyệt: `__HUB_CITY__.meshLandmarks.stats()`, `forceLevel(id, 0 | 1 | 2 | 'imposter' | null)`, `imposterAtlases(id)`.

## Combat đa tầng và định vị chiêu (2026-12-18)

Trước đây mọi phép thử trúng đòn đều là 2D, nên quái dưới đất vẫn đánh trúng người đứng trên bệ cao `8 m`, còn đạn chỉ bay ngang ở độ cao cố định. Giờ:

- **Định vị khi tung chiêu (`packages/shared/src/aiming.ts`, `solveAim`):** đạn khóa vào mục tiêu nằm trong nón `±22°` theo hướng ngang và tới `65°` lên hoặc xuống so với hướng nhìn. Phải có đường nhìn thẳng, không bị địa hình, thân bệ hay collider che. Chọn mục tiêu theo độ lệch ngang trước, rồi độ lệch dọc, rồi khoảng cách. Đạn bay theo vector 3D tới ngực mục tiêu, nên đứng trên cao bắn xuống được. Không khóa được ai thì bắn theo hướng nhìn: hạ camera xuống là bắn chúc xuống (`lookPitchFromCamera`). Có vòng ngắm hiện trên mục tiêu đang khóa.
- **Cận chiến và vùng (`isHit`, `verticalGap`):** chỉ trúng khi thân hai bên chồng nhau theo chiều dọc, cho phép lệch thêm `0.8 m` (`MELEE_VERTICAL_REACH`). Áp dụng cho kiếm của người chơi, đòn cận chiến, lao tới và phun của quái, đòn của lính NPC. Vùng đặt trên mặt đất không trúng người đứng trên bệ.
- **Đạn và nổ lan 3D:** đạn của người chơi và của quái đều bay theo hướng 3D. Va chạm tính với thân hình trụ đứng (`distanceToBody`), nổ lan đo theo khoảng cách 3D. Địa hình và thân bệ chặn đạn (`isWorldSolid`). Nón Phun Lửa nghiêng theo hướng nhìn.
- **Kiểm thử:** `qaMultiLayer` mục 12 (cận chiến theo tầng, khóa mục tiêu bên dưới `−34.8°`, bắn trúng sau `13.6 m`, bệ chặn tầm nhìn và đạn bắn thẳng lên, vùng dưới đất trượt người trên bệ) và 3 ca mới trong `qa:spells` (19/19). Trong trình duyệt: từ mép bệ khoá được con quái dưới đất (`−38.8°`), đạn hạ độ cao `13.4 → 6.2 m` và trúng (HP `2232 → 2208`). Quái đánh từ dưới gầm bệ không trúng người chơi (HP giữ `1000`).

## Gộp với phần việc chưa commit ở `main` (2026-12-18)

Mình thử gộp trong một bản clone tạm, gồm tất cả thay đổi chưa commit của `main` (animation, tiến trình người chơi, Tauri) cộng với nhánh này. Không có xung đột. Type-check của bản gộp sạch, và `qa:spells`, `qaMultiLayer`, `qaLeveling` đều đạt. Lần thử đầu bắt được một lỗi gộp "lặng": đoạn animation của `main` bị chèn vào nhầm một hàm mới cùng đuôi `this.sync(); }`. Mình đã chuyển hàm đó (`snapToLayer`) sang chỗ khác. Ngoài ra `spawnAt` giữ nguyên chữ ký cũ, hằng số nòng súng chuyển vào `@shared/aiming`, và dòng `build:landmarks` đặt xa phần `main` sửa trong `package.json`.

### Còn tồn
- Quái và NPC chỉ đi trên mặt đất. Muốn có quái trên đảo bay (Giai đoạn 7) thì phải cho chúng dùng `supportHeight`. Quái đứng dưới gầm bệ vẫn đuổi theo và vung đòn vào khoảng không.
- Đạn bay thẳng, chưa đón đầu mục tiêu đang chạy và chưa tự bám theo.
- Mỗi tầng chỉ có một khoảng đặc `[solidBottom, solidTop]` tại mỗi điểm. Nội thất nhiều tầng phải tách thành nhiều tầng `WALK_<tên>_*` hoặc dùng collider hộp.
- Impostor không đổ bóng, không có emissive, độ sâu nằm ở mặt phẳng tâm. Chuyển LOD là cắt ngay, chưa có crossfade.
- Mỗi phần mesh là một draw call cho mỗi lượt vẽ. Asset thật của Giai đoạn 7 nên gộp theo vật liệu.
- Bản đồ, mini-map và điểm dịch chuyển chưa biết đến địa điểm mesh (thuộc Giai đoạn 7).
