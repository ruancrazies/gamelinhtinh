# Giai đoạn 10 — Xuất thế giới sang UE5 / Unity

```bash
npm run export:unreal     # ghi vào export/unreal/
npm run export:unity      # ghi vào export/unity/
npm run qa:export         # đọc ngược file đã xuất, so với game
```

Thêm `-- --size 2033` (UE5: 8129, 4065, 2033) hoặc `-- --tile 257` (Unity: 513, 257) để xuất nhanh bản nhỏ. Thư mục `export/` không nằm trong git và **bị xóa rồi ghi lại mỗi lần xuất**: đừng để file của bạn trong đó.

**Chưa nhập thử vào engine.** Máy phát triển không cài UE5 hay Unity. Dữ liệu đã được `qa:export` kiểm tra, nhưng hai script nhập (`import_structures.py`, `HubCityImporter.cs`) chưa chạy lần nào.

## Trong thư mục xuất có gì

| File | Nội dung |
| --- | --- |
| `heightmap_8129.png` (UE5) | Độ cao 16-bit của cả thế giới 46,08 km, 5,67 m mỗi điểm |
| `weights/R<vùng>_8129.png` (UE5) | Trọng số 8-bit của từng vùng, mỗi vùng một Landscape Layer; cộng lại đúng 255 |
| `tiles/height_x_z.raw` (Unity) | 12 × 12 tile, 513 × 513, 16-bit little-endian; `x` đi về đông, `z` đi về bắc |
| `tiles/regions_x_z.raw` (Unity) | 512 × 512 điểm, 6 byte mỗi điểm: 3 chỉ số vùng rồi 3 trọng số |
| `world.json` | Địa điểm, thị trấn, nhà, tường thành, đường, cầu, sông, spawn, dịch chuyển, collider, ánh sáng, sương mù, vật liệu mặt đất |
| `models/structures/*.glb` | 24 công trình, gồm cung điện đáy biển và các hang; mỗi cái một mesh, màu nằm ở vertex color |
| `models/creatures`, `landmarks`, `characters` | Quái, Nghịch Thiên thành, nhân vật: bản sao file của game |
| `preview.png` | Bản đồ vẽ lại từ chính dữ liệu đã xuất, để so với `npm run qa:worldmap` |

Mọi tọa độ trong `world.json` **đã đổi sang trục và đơn vị của engine**:

| | Game | UE5 | Unity |
| --- | --- | --- | --- |
| Đơn vị | mét | centimét | mét |
| Đông / Lên / Bắc | +X / +Y / −Z | +X / +Z / −Y | +X / +Y / +Z |

## Nhập vào UE5

1. Tạo level Open World (World Partition), xóa Landscape có sẵn.
2. Landscape Mode → Import from File → chọn `heightmap_8129.png`. Section Size `127×127`, Sections Per Component `2×2`, Number of Components `32×32`.
3. Điền Location và Scale theo `terrain.landscapeLocation` và `terrain.landscapeScale` trong `world.json`. Giá trị Scale Z là `281,25`.
4. Tạo vật liệu landscape có layer tên `R1`, `R2`… rồi nhập file cùng tên trong `weights/`.
5. Tools → Execute Python Script → `import_structures.py` để đặt 24 công trình.

## Nhập vào Unity

1. Cài gói `com.unity.cloud.gltfast`.
2. Chép `HubCityImporter.cs` vào `Assets/Editor/`.
3. Menu **Hub City → Import world**, chọn thư mục `export/unity`.

Script tạo 144 terrain, mỗi vùng một layer màu phẳng, mặt biển và các công trình.

## Cần để ý

- **Kiểm tra hướng trước tiên:** cổng cung điện đáy biển phải nhìn về phía đông. Nếu bị ngược thì bộ nhập glTF của bạn lật trục khác dự tính; sửa góc cộng thêm trong script nhập.
- **Góc của collider** (`colliders[].yaw`) đã đổi riêng, vì trong game hộp va chạm xoay ngược chiều với mô hình.
- **Chưa xuất:** cây cỏ và đá rải (game sinh tại chỗ, bên engine nên dùng PCG hoặc công cụ rải cây), nhà thị trấn dạng mesh (có vị trí, kích thước, kiểu mái và màu trong `towns[].houses`), texture mặt đất, shader và luật chơi.
- **Texture mặt đất:** `groundMaterials` ghi màu trung bình và kích thước lặp của 18 vật liệu; `regions[].ground` ghi vùng nào dùng vật liệu nào.
