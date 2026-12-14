# GDD – Game thế giới mở nhiều người chơi

Dec 1, 2026 · @axc

## Mục lục

1. Chương 1: Cơ chế sức mạnh
2. Chương 2: Xã hội và thế giới chung
3. Chương 3: Nhân vật
4. Chương 4: Chiến đấu

---

## Chương 1: Cơ chế sức mạnh

### Tổng quan

Đây là nền sức mạnh chung của một game thế giới mở nhiều người chơi, nơi mọi người cùng sống trong một thế giới, chiến đấu với nhau hoặc cùng nhau, và tự tạo ra chiêu thức mới. Chương này định nghĩa cách sức mạnh vận hành để các hệ thống sau (chiến đấu, xã hội, kinh tế) dựa vào.

**Phạm vi giai đoạn đầu.** Hệ thống người chơi tự tạo chiêu (Điểm Kết Tinh, ghép chiêu, đặt tên chiêu) để làm sau. Hiện tại ưu tiên xử lý các chiêu thức có sẵn trong hệ thống. Các mục thuộc giai đoạn sau được đánh dấu rõ bên dưới.

Ba nguyên tắc dẫn dắt thiết kế:

1. **Một nguồn năng lượng duy nhất.** Mọi kỹ năng là cách định hình ma lực, không phải những sức mạnh tách rời.
2. **Tự do sáng tạo trong ngân sách.** Người chơi tự tạo chiêu, nhưng tổng độ mạnh bị giới hạn bởi một quỹ điểm, nên hệ thống tự cân bằng.
3. **Mạnh thì có giá, và luôn có cách phản công.** Không chiêu nào vô địch, để PvP công bằng và co-op có chỗ cho phối hợp.

### Ma lực, ma năng và máu

Mỗi người chơi có hai thanh tài nguyên: máu để chịu đòn và ma năng để thi triển chiêu. **Ma lực** là dòng năng lượng chung của thế giới, còn **ma năng** là phần ma lực mà một cá nhân chứa và điều khiển được.

| Tài nguyên | Vai trò | Nguồn nạp |
| --- | --- | --- |
| Máu | Sức chịu đòn, hết là gục | Vật phẩm hồi máu và kỹ năng hồi máu của Trợ thủ. Ngoài trận hồi theo thời gian, trong trận không hồi tự nhiên (xem Chương 4) |
| Ma năng | Tiêu hao khi dùng chiêu tốn ma năng | Chủ yếu là ma năng của bản thân; một số kỹ năng đặc biệt tích tụ ma lực từ môi trường |

Cách hồi ma năng phụ thuộc bối cảnh (xem mục "Hồi ma năng theo bối cảnh"). Một số kỹ năng đặc biệt giúp hồi ma năng, và một số vật phẩm tiêu hao tăng ma năng tạm thời hoặc vĩnh viễn. Một số kỹ năng không tiêu hao ma năng, xem mục riêng bên dưới. Về ma lực môi trường, đề xuất là vùng ma lực dày thì tích tụ nhanh và mạnh hơn, vùng cằn cỗi thì ngược lại, để gắn việc khám phá với chiến thuật (chưa chốt).

### Thiên phú

Mỗi người chơi có **một thiên phú chính** (hệ chuyên), và có thể học hệ khác nhưng với hiệu quả thấp hơn. Cách này giữ bản sắc riêng cho từng người và tạo lý do để hợp tác.

- **Nhận thiên phú**: lúc tạo nhân vật, người chơi chọn một hệ có sẵn hoặc để hệ thống chọn ngẫu nhiên. Thiên phú đã nhận thì không đổi lại được.
- **Thiên phú chính**: hệ sở trường duy nhất, là một trong năm nguyên tố Hỏa, Thủy, Lôi, Phong, Thổ, dùng được đầy đủ bộ kỹ năng của hệ đó.
- **Học hệ khác**: chỉ học được kỹ năng đến cấp kỹ năng 3 và không học được đầy đủ bộ kỹ năng của hệ đó.
- **Tương tác giữa các hệ**: không dùng bảng cố định. Tương tác nảy sinh từ cách chiêu thức và môi trường va chạm nhau, gồm khắc chế hiển nhiên theo lẽ tự nhiên (như Thủy khắc Hỏa) và kết hợp ngẫu nhiên (như Phong làm tăng uy lực của Hỏa). Xem Chương 3, mục Hệ.
- **Tác dụng**: không ai làm được mọi thứ, nên người chơi cần bổ trợ lẫn nhau trong nhóm.

### Cấu trúc một chiêu thức

Mỗi chiêu, kể cả chiêu người chơi tự tạo sau này, được ghép từ ba lớp, mỗi lớp chọn từ các thành phần có sẵn. Giai đoạn đầu, cấu trúc này dùng để thiết kế các chiêu có sẵn.

| Lớp | Ý nghĩa | Ví dụ |
| --- | --- | --- |
| Dạng thức | Hình dạng và cách ma lực được phóng ra | Tia, cầu, vùng, khiên, dịch chuyển, triệu hồi |
| Tính chất | Bản chất của ma lực | Nguyên tố (Hỏa, Thủy, Lôi, Phong, Thổ) hoặc không thuộc hệ nào (năng lượng thuần, không gian) |
| Cách kích hoạt | Điều kiện hoặc thao tác để dùng chiêu | Thi triển tức thời, niệm chú, giữ nút, phản ứng khi bị đánh |

Ngoài ba lớp này còn có các bổ trợ (tăng sát thương, tầm xa, diện tích...), mỗi bổ trợ cũng tính giá.

Người chơi có quyền tự đặt tên cho chiêu mình tạo (giai đoạn sau, khi có chiêu tự tạo).

Dịch chuyển và năng lượng thuần không phải là hệ. Chúng là kỹ năng chung, không thuộc thiên phú nào.

### Điểm Kết Tinh (giai đoạn sau)

Mục này chỉ áp dụng khi người chơi được tự tạo chiêu. Mỗi người chơi có một quỹ Điểm Kết Tinh tăng theo cấp và thành tựu, và mọi chiêu tự tạo phải nằm trong quỹ này. Ý tưởng mượn từ cách Yggdrasil dùng một ngân sách cố định cho mọi thứ tùy biến, để hệ thống tự cân bằng mà không cần duyệt từng chiêu.

```latex
\text{Giá chiêu} = G_{\text{dạng thức}} + G_{\text{tính chất}} + G_{\text{kích hoạt}} + \sum G_{\text{bổ trợ}}
```

- Chiêu có tổng giá vượt quỹ thì không lưu được.
- Quỹ tăng theo cấp và thành tựu.
- Vật phẩm tiêu hao có thể tăng ma năng, tạm thời hoặc vĩnh viễn. Đây là nguồn tăng thanh ma năng, tách khỏi quỹ điểm. Mức tăng vĩnh viễn có trần tối đa (giá trị chưa xác định).
- Hệ ngoài thiên phú bị chặn bằng giới hạn cấp kỹ năng và bộ kỹ năng không đầy đủ (xem mục Thiên phú), không bằng hệ số giá.
- Giá của từng thành phần chưa được xác định, sẽ cân bằng khi có prototype.

### Phân tầng chiêu thức

Chiêu được xếp vào 5 tầng tự động theo tổng giá, và tầng càng cao thì cái giá càng rõ. Số tầng là tạm thời và có thể đổi sau. Giai đoạn đầu, tầng của chiêu có sẵn do nhà thiết kế gán trực tiếp **(tạm)**.

| Tầng | Vai trò | Cái giá |
| --- | --- | --- |
| 1. Cơ bản | Chiêu dùng liên tục | Ma năng ít, hồi nhanh |
| 2. Trung | Chiêu chủ lực | Ma năng vừa, hồi chiêu rõ rệt |
| 3. Cao | Chiêu quyết định trận đấu | Niệm lâu, dễ bị ngắt, hồi dài, ma năng nhiều |
| 4. Tuyệt | Chiêu hiếm, tạo bước ngoặt | Điều kiện khắt khe, hồi rất dài |
| 5. Tối thượng | Sự kiện đặc biệt, thường cần nhiều người phối hợp | Điều kiện kích hoạt phức tạp, điểm yếu rõ rệt |

Quy tắc cốt lõi: chiêu mạnh luôn có cách phản công. Nhờ vậy không có chiêu nào đè bẹp PvP, và co-op có chỗ cho phối hợp (người này kéo dài thời gian niệm, người kia bảo vệ).

### Kỹ năng không tốn ma năng

Một nhóm kỹ năng riêng không tiêu hao ma năng, để người chơi luôn có chiêu dùng khi cạn ma năng và chiến đấu không bị đứng im. Mỗi kỹ năng mang một hoặc nhiều giới hạn dưới đây để tránh lạm dụng.

- **Tốn tài nguyên khác**: ví dụ thể lực, độ bền vũ khí hoặc một phần máu.
- **Hiệu lực yếu hơn**: sức mạnh thấp hơn rõ rệt so với chiêu tốn ma năng cùng tầng, nên chỉ dùng làm nền, không quyết định trận đấu.
- **Điều kiện kích hoạt**: chỉ dùng được khi thỏa tình huống, như vừa né xong, vừa trúng đòn hoặc đúng nhịp combo, thưởng cho kỹ năng thao tác của người chơi.

Khi tự tạo, nhóm này vẫn tính giá Điểm Kết Tinh nhưng rẻ hơn vì hiệu lực thấp hơn.

### Hồi ma năng theo bối cảnh

Ma năng không hồi theo một quy tắc duy nhất mà đổi theo hoàn cảnh.

| Bối cảnh | Cách hồi ma năng |
| --- | --- |
| Thế giới bên ngoài | Hồi theo thời gian |
| PvP | Không hồi cho đến khi trận chiến kết thúc |
| Kỹ năng đặc biệt | Giúp hồi ma năng (và tích tụ ma lực từ môi trường) |

Hệ quả: trong PvP, ma năng là tài nguyên hữu hạn của cả trận, nên người chơi phải tính toán từng chiêu, và kỹ năng không tốn ma năng trở thành lối thoát khi cạn.

### Cái chết, túi đồ và kho đồ

Cái chết không làm mất cấp hay tài nguyên, nhưng khi ra thế giới bên ngoài, người chơi phải mang đồ theo, và nếu chết thì đồ đang mang sẽ rơi.

| Nơi chứa | Công dụng | Khi chết |
| --- | --- | --- |
| Túi đồ | Đồ mang theo để khám phá | Rơi ra |
| Kho đồ | Nơi cất đồ an toàn | Không bị ảnh hưởng |

- Đồ rơi ra thế giới và bất kỳ ai cũng nhặt được, kể cả chủ cũ. Rơi đồ xảy ra khi chết vì quái, môi trường hoặc PvP tự do ngoài vùng an toàn. Thua trong PvP giao hữu không phải là chết và không rơi đồ (xem Chương 4, mục PvP).
- Một số món đồ đặc biệt không thể rơi.

Hệ quả: mang gì đi là một quyết định chiến thuật, và mỗi chuyến khám phá đều có rủi ro đi kèm phần thưởng.

### Câu hỏi còn ngỏ (Chương 1)

Các câu hỏi trước đó đã được trả lời và ghi vào các mục ở trên. Những điểm mới phát sinh cần chốt:

- [ ] Danh sách chiêu có sẵn: số lượng, phân theo hệ, vai trò và tầng (ưu tiên làm trước).
- [ ] Những món đồ nào không thể rơi, và dựa trên tiêu chí gì? (để sau khi xây dựng hệ thống vũ khí, kỹ năng, hệ và các loại vật phẩm)
- [ ] Giới hạn cấp kỹ năng 3 khi học hệ khác: bộ kỹ năng bị thiếu gồm những phần nào? (để sau)
- [ ] Trần ma năng tăng vĩnh viễn từ vật phẩm là bao nhiêu?
- [ ] Cách hệ thống xử lý tương tác giữa chiêu thức, hệ và môi trường (không dùng bảng cố định).

---

## Chương 2: Xã hội và thế giới chung

### Tổng quan

Thế giới vận hành như một xã hội: người chơi vừa chiến đấu, vừa làm việc, vừa phiêu lưu cùng nhau. Ai cũng có chỗ đứng, dù thiên về đánh nhau hay thiên về nghề. Chương này nối tiếp Chương 1 (cơ chế sức mạnh) và mô tả cách tổ chức thế giới chung và nghề nghiệp. Các phần phiêu lưu nhóm, guild và kinh tế chưa thiết kế, xem mục câu hỏi còn ngỏ.

### Thế giới chia khu có giới hạn người

Thế giới là một thế giới chung chia thành nhiều khu, mỗi khu có giới hạn số người chơi. Người chơi di chuyển giữa các khu và vẫn có cảm giác cùng sống trong một thế giới.

Cách này dễ xây dựng hơn một thế giới liền mạch có hàng nghìn người, và phù hợp để làm prototype ở quy mô nhỏ trước. Số người tối đa mỗi khu và cách chuyển khu chưa chốt.

Mỗi khu thường gắn với xã hội của một chủng tộc, có thể là quốc gia, đế quốc, du mục hoặc bộ tộc. Ví dụ tinh linh sống trong rừng với vương quốc do nữ hoàng đứng đầu, người cá có vương quốc dưới biển, orc lập các bộ tộc. Chi tiết từng chủng tộc nằm ở Chương 3.

### Nghề nghiệp

Người chơi làm việc theo bốn hướng chính, có thể làm nhiều hướng cùng lúc.

| Trụ cột | Người chơi làm gì |
| --- | --- |
| Sản xuất và chế tạo | Khai thác tài nguyên, rèn đồ, nấu ăn, bào chế; tạo vật phẩm cho người khác dùng |
| Buôn bán và thương mại | Chợ, cửa hàng người chơi, vận chuyển hàng giữa các khu |
| Nhiệm vụ và dịch vụ | Nhận việc thuê (bảo vệ, dẫn đường, dọn quái) từ người chơi khác hoặc từ thế giới |
| Xây dựng và quản lý | Xây nhà, làng, thành trì; quản lý cộng đồng và guild |

**Quan hệ với sức mạnh.** Nghề nghiệp độc lập với chiến đấu và có cấp nghề riêng. Thiên phú chỉ cho lợi thế nhỏ, ví dụ hệ lửa rèn nhanh hơn một chút. Nhờ vậy người thiên về nghề không bị ép phải chiến đấu, và người thiên về chiến đấu vẫn cần đến xã hội để có đồ.

### Câu hỏi còn ngỏ (Chương 2)

Chưa thiết kế và cần làm tiếp:

- [ ] Số người tối đa mỗi khu, cách chuyển giữa các khu và cách người chơi tìm nhau
- [ ] Phiêu lưu cùng nhau: cơ chế nhóm, số người, chia phần thưởng
- [ ] Chiến đấu nhiều người: co-op và PvP trong khu
- [ ] Guild và cộng đồng: tổ chức, lãnh thổ, căn cứ
- [ ] Kinh tế: tiền tệ, chợ, thuế, cách tránh lạm phát
- [ ] Cấp nghề: cách lên cấp và giới hạn

---

## Chương 3: Nhân vật

### Tổng quan

Khi tạo nhân vật, người chơi chọn ba yếu tố độc lập: **hệ**, **vai trò** và **chủng tộc**. Chọn riêng từng cái nên số tổ hợp rất nhiều và không bị giới hạn, tùy sáng tạo của người chơi. Vì vậy cần một khung chỉ số chung để không tổ hợp nào quá lệch (chưa thiết kế). Vai trò có thể đổi sau khi tạo nhân vật, còn chủng tộc thì cố định.

| Trục | Cho nhân vật cái gì |
| --- | --- |
| Hệ | Sức mạnh: loại năng lực chính |
| Vai trò | Lối chơi: kỹ năng đặc trưng, vũ khí, chỉ số nền |
| Chủng tộc | Nền tảng: đặc tính bẩm sinh, chỉ số, xuất thân, quan hệ xã hội |

### Hệ

Hệ chính là thiên phú đã thiết kế ở Chương 1 (nhóm nguyên tố). Người chơi chọn một hệ có sẵn hoặc để hệ thống chọn ngẫu nhiên, và không đổi lại được. Mỗi người chỉ có một hệ chính. Học hệ khác bị giới hạn ở cấp kỹ năng 3 và không học đầy đủ bộ kỹ năng. Tương tác giữa các hệ không dùng bảng cố định (xem bên dưới).

**Các hệ hiện có:** Hỏa, Thủy, Lôi, Phong, Thổ (năm hệ nguyên tố). Dịch chuyển và năng lượng thuần là kỹ năng chung, không thuộc hệ nào.

**Tương tác giữa các hệ:** không có vòng tương sinh tương khắc bắt buộc. Có những khắc chế hiển nhiên theo lẽ tự nhiên, như Thủy khắc Hỏa, và những kết hợp ngẫu nhiên, như Phong làm tăng uy lực của Hỏa. Tương tác nảy sinh từ cách chiêu thức và môi trường va chạm nhau, không từ một bảng cố định.

### Vai trò

Vai trò (ví dụ sát thủ, pháp sư) quyết định lối chơi của nhân vật qua ba thứ:

| Vai trò quyết định | Mô tả |
| --- | --- |
| Kỹ năng đặc trưng | Mỗi vai trò có bộ kỹ năng riêng, không phụ thuộc hệ |
| Vũ khí và trang bị | Loại vũ khí và trang bị dùng được |
| Chỉ số nền | Máu, ma năng, tốc độ và các chỉ số khác |

Vai trò không ấn định một vai trò cố định trong nhóm (như đỡ đòn hay hồi phục). Phối hợp nhóm sẽ đến từ chiêu thức và cách người chơi kết hợp, hợp với hệ thống tự tạo chiêu ở Chương 1.

**Các vai trò hiện có:** Đấu sĩ, Kiếm sĩ, Sát thủ, Pháp sư, Trợ thủ, Xạ thủ.

**Đổi vai trò:** người chơi có thể đổi vai trò sau khi tạo nhân vật. Chi phí của việc đổi chưa thiết kế.

### Chủng tộc

Chủng tộc cho nhân vật bốn thứ:

| Chủng tộc mang lại | Mô tả |
| --- | --- |
| Đặc tính bẩm sinh | Nội tại luôn có của chủng tộc |
| Chỉ số nền | Chênh lệch giữa các chủng tộc |
| Nguồn gốc và vùng xuất phát | Gắn với vùng trong thế giới |
| Quan hệ xã hội | Quan hệ giữa các chủng tộc, làm bối cảnh cho guild và xã hội |

Chỉ số nền đến từ cả vai trò và chủng tộc, nên cần một khung chung để hai nguồn cộng lại không tạo tổ hợp vượt trội (chưa thiết kế).

**Các chủng tộc hiện có:** 19 chủng tộc, chia làm 4 nhóm (xem mục "Danh sách chủng tộc" bên dưới). Người chơi chọn được 18 chủng tộc; Rồng (Long tộc) không thể chọn khi bắt đầu.

**Xã hội và vùng sống.** Mỗi chủng tộc sống ở những khu vực phù hợp với đặc tính của họ, và lập ra xã hội theo nhiều hình thức: quốc gia, đế quốc, du mục hoặc bộ tộc. Ví dụ:

- Tinh linh (elf): sống trong rừng, theo chế độ quân chủ, đứng đầu là nữ hoàng.
- Người cá: vương quốc dưới biển.
- Orc: các bộ tộc.

**Chủng tộc cố định:** không đổi được sau khi tạo nhân vật.

**Cách gọi tên:** tên tiếng Anh là tên chính, tên tiếng Việt (Tinh linh, Người cá, Người lùn, Nhân mã...) chỉ là phiên âm hoặc dịch nghĩa, dùng song song.

**Bốn nhóm chủng tộc.** Chia nhóm để thiết kế đặc tính và chỉ số theo khuôn chung cho cả nhóm, rồi chỉ tinh chỉnh riêng từng chủng tộc.

| Nhóm | Tiêu chí |
| --- | --- |
| Hình nhân | Dáng người hoàn chỉnh, khác nhau chủ yếu ở nét mặt, vóc dáng, văn hóa |
| Bán nhân | Một phần cơ thể mang đặc điểm loài khác (cá, rắn, ngựa, chim, thú...) |
| Dị hình | Hình dạng hoặc kích thước vượt khỏi khuôn người thường |
| Long tộc | Rồng có trí tuệ, ngôn ngữ và truyền thừa, sức mạnh sánh ngang thần linh. Không thể chọn khi bắt đầu |

*Phân nhóm dưới đây là đề xuất, cần người thiết kế xác nhận.*

**Danh sách chủng tộc** (mô tả ngắn để làm nền cho thiết kế chi tiết sau):

**Nhóm Hình nhân**

| Chủng tộc | Mô tả | Cơ cấu xã hội |
| --- | --- | --- |
| Nhân loại | Chủng tộc trẻ tuổi nhất, khả năng thích nghi cao, đa dạng về văn hóa và có mong muốn mở rộng vương quốc |  |
| Elf (Tinh linh) | Cao ráo, thanh thoát, tai nhọn, sống lâu và gắn kết với phép thuật/thiên nhiên |  |
| Hắc tinh linh | Nhánh Dark Elf độc ác, kiêu ngạo, chuyên đi cướp bóc và sử dụng nô lệ. |  |
| Dwarf (Người lùn) | Thấp, vạm vỡ, râu dài, giỏi đúc binh khí và khai mỏ, sống dưới lòng núi |  |
| Goblin | Nhỏ bé, da xanh, tinh rạnh, sống thành đàn, giỏi chế tạo cạm bẫy và vũ khí thô sơ |  |

**Nhóm Bán nhân**

| Chủng tộc | Mô tả | Cơ cấu xã hội |
| --- | --- | --- |
| Siren | Người cá quyến rũ và nguy hiểm, nổi tiếng với tiếng hát ma mị |  |
| Merfolk (Người cá) | Nửa người nửa cá, ôn hòa hơn Siren, sống trong vương quốc dưới đại dương |  |
| Naga | Nửa người nửa rắn, thường có phép nước hoặc độc |  |
| Harpy | Nửa người nửa chim, có cánh và móng sắc |  |
| Lizardfolk / Dragonborn | Mang vảy bò sát hoặc rồng, có thể thở lửa hoặc độc |  |
| Thú nhân (Catfolk, Kitsune, Wolf-kin, Centaur, Minotaur) | Mang đặc tính loài vật như mèo, cáo chín đuôi, sói. Centaur (Nhân mã: nửa người nửa ngựa, phi nhanh, bắn cung giỏi) và Minotaur (đầu trâu thân người, chiến binh hạng nặng) là tộc con của Thú nhân |  |

**Nhóm Dị hình**

| Chủng tộc | Mô tả | Cơ cấu xã hội |
| --- | --- | --- |
| Orc | To lớn, da xanh lá hoặc xám, hung hãn, sức mạnh thể chất vượt trội, sống theo bộ tộc |  |
| Ogre | To hơn Orc, trí thông minh thấp, sức phá hoại cực lớn |  |
| Giant (Khổng lồ) | Kích thước như tòa nhà |  |
| Troll | To lớn, da thô ráp, tự hồi phục cực nhanh, hóa đá dưới nắng |  |
| Oni | To lớn, có sừng, cầm chùy gai, sức mạnh tàn phá |  |
| Demon | (chờ bổ sung mô tả) |  |
| Yeti / Ymir (Người tuyết) | Cao lớn, sống ở vùng băng giá cực bắc, kháng lạnh tuyệt đối, thân hòa Thủy (băng) và Phong. Hai nhánh: Yeti lông dày, thạo leo núi tuyết; Ymir hiếm, thân thể như băng, được coi là trưởng lão | Bộ lạc du mục |

**Nhóm Long tộc**

| Chủng tộc | Mô tả | Cơ cấu xã hội |
| --- | --- | --- |
| Dragon (Rồng) | Ma lực khổng lồ, thân thể gần như bất khả xâm phạm, có thể hóa hình. Gần như tuyệt chủng sau Đại chiến sáng thế, chỉ còn vài cá thể. Không thể chọn khi bắt đầu. Wyvern, địa long là quái vật, không phải Long tộc | Đơn độc hoặc gia đình nhỏ |

### Câu hỏi còn ngỏ (Chương 3)

- [ ] Kỹ năng đặc trưng, vũ khí và chỉ số nền của từng vai trò
- [ ] Đặc tính, chỉ số nền, vùng xuất phát và quan hệ của từng chủng tộc
- [ ] Khung chỉ số nền chung để cân bằng tổ hợp vai trò và chủng tộc
- [ ] Đổi vai trò có tốn gì không (chi phí, thời gian chờ, mất cấp)
- [x] Phân nhóm chủng tộc: hình nhân, bán nhân, dị hình, long tộc (cần xác nhận phân loại từng chủng tộc, và thiết kế khuôn đặc tính, chỉ số chung cho mỗi nhóm)
- [x] Cách gọi tên: tên tiếng Anh là chính, tiếng Việt chỉ là phiên âm
- [ ] Mô tả chủng tộc Demon

---

## Chương 4: Chiến đấu

### Tổng quan

Chiến đấu là hành động thời gian thực, góc nhìn thứ ba, gần với Wuthering Waves về nhịp độ, có thêm cách điều khiển trực tiếp kiểu Free Fire và Action Taimanin (di chuyển WASD, thao tác bằng chuột và phím chiêu). Chương này định nghĩa cách một người chơi ra đòn, né, niệm chiêu và chịu đòn, dựa trên cơ chế sức mạnh ở Chương 1.

Các giá trị đánh dấu **(tạm)** chỉ để chạy prototype và sẽ chỉnh khi thử.

### Điều khiển

| Phím | Chức năng |
| --- | --- |
| W A S D | Di chuyển |
| Phím cách | Nhảy |
| Chuột phải | Đánh thường, nối thành chuỗi đòn |
| Chuột trái | Né |
| Q E R T F (bấm) | Tung chiêu tức thời (5 ô chiêu) |
| Q E R T F (giữ) | Niệm chiêu có cách kích hoạt niệm chú, thả ra để phóng (xem mục "Niệm chú và ngắt niệm") |
| 1 2 | Đổi vũ khí (mang tối đa 2 vũ khí) |
| 3 4 | Dùng vật phẩm (như thuốc hồi máu) |

### Đòn đánh thường

- Đánh thường là chuỗi đòn nối nhau, không tốn ma năng, hình dạng tùy vũ khí đang cầm (Đấu sĩ dùng găng hoặc nắm đấm, Kiếm sĩ dùng kiếm, chi tiết ở chương vũ khí sau).
- Đòn đánh thường gây khựng nhẹ lên đối thủ (xem mục "Phản ứng khi trúng đòn").
- Đổi vũ khí bằng phím 1 2 cũng đổi chuỗi đòn đánh thường.

### Né và thể lực

- Né tốn **thể lực**. Thể lực cũng bị trừ khi lướt hoặc chạy nhanh, và hồi nhanh khi không dùng.
- Né giúp tránh đòn đang đến. Hiện chỉ có né, **không có hiệu ứng thêm** sau khi né (không thưởng, không mở kỹ năng đặc biệt). Khoảng thời gian không nhận sát thương khi né sẽ chỉnh khi thử **(tạm)**.
- Khi hết thể lực thì không né được.

### Niệm chú và ngắt niệm

- Chiêu có cách kích hoạt **niệm chú**: giữ phím chiêu (Q E R T F) để niệm, đủ thời gian niệm rồi thả ra để phóng. Chiêu **tức thời** thì phóng ngay khi bấm.
- Niệm chú bị **ngắt** khi người niệm bị **trúng đòn** hoặc bị **choáng**. Chiêu bị ngắt không phóng ra.
- **Ma năng chỉ tốn sau khi chiêu được tung ra.** Chiêu bị ngắt hoặc bị hủy giữa chừng thì không mất ma năng.
- Khi đang niệm, người niệm chịu **ràng buộc**: giảm tốc độ di chuyển hoặc bắt buộc đứng yên, tùy chiêu. Mức ràng buộc cụ thể sẽ chỉnh khi thử **(tạm)**.
- Đây là cái giá thật của chiêu tầng cao ở Chương 1: niệm lâu thì dễ bị ngắt, và là chỗ để đồng đội bảo vệ hoặc đối thủ phản công. Cái giá khi bị ngắt là mất thời gian và nhịp độ, không mất ma năng. Ràng buộc khi niệm cũng khiến việc niệm thử liên tục không phải là miễn phí.

### Phản ứng khi trúng đòn

Mức phản ứng tăng dần theo sức mạnh của đòn trúng. Hướng thiết kế là càng giống thực tế càng tốt (đòn nặng đẩy lùi theo hướng đánh, người nhẹ bay xa hơn người nặng).

| Mức | Khi nào xảy ra | Kết quả |
| --- | --- | --- |
| Khựng | Đòn cơ bản | Dừng ngắn, ngắt niệm |
| Choáng | Đòn gây choáng hoặc bị bắt chiêu đặc biệt | Mất điều khiển trong thời gian ngắn, ngắt niệm |
| Đánh bay | Đòn mạnh hơn (chiêu tầng cao, đòn nặng) | Văng ra xa, nằm xuống, mất điều khiển rồi mới đứng dậy |

Thời gian và khoảng cách cụ thể sẽ chỉnh khi có prototype **(tạm)**.

### Ô chiêu và vật phẩm

- **Ô chiêu** là các ô gắn sẵn trên phím Q E R T F. Mỗi ô chứa một chiêu để dùng trong trận, nên một người mang tối đa **5 chiêu** vào trận **(tạm)**.
- Người chơi có thể học nhiều chiêu hơn thế, cất trong một danh sách chiêu, rồi chọn 5 chiêu để gắn vào ô. Giai đoạn đầu đây là các chiêu có sẵn; về sau thêm chiêu tự tạo, giới hạn bởi quỹ Điểm Kết Tinh (xem Chương 1).
- Khi có chiêu tự tạo, ô chiêu tách khỏi quỹ điểm: quỹ giới hạn mức mạnh của chiêu được tạo, ô chiêu giới hạn số chiêu mang đi.
- Đổi chiêu trên ô chiêu chỉ làm được ngoài trận. Đang đánh PvP thì khóa.
- Phím 1 2 dùng để đổi giữa hai vũ khí đang mang, phím 3 4 dùng cho vật phẩm (như thuốc hồi máu).

### Thông tin về đối thủ

Hướng thiết kế là gần thế giới thực nhất (như Sword Art Online, Shangri-La Frontier hay Yggdrasil): người chơi không biết chắc sức mạnh của đối thủ.

- Hiển thị **cấp độ** của người chơi khác, nhưng không hiển thị chỉ số chi tiết hay danh sách chiêu. Cấp độ chỉ là gợi ý: sức mạnh thật còn tùy trang bị, hệ, chiêu và cách chiến đấu, nên người chơi vẫn phải đoán qua trang bị, chủng tộc, cách chiến đấu và những chiêu họ tung ra.
- Chiêu thức vẫn có hình ảnh và âm thanh tự nhiên theo dạng thức và tính chất của nó, như một hiện tượng thật trong thế giới.
- Ngoài cấp độ, các thông tin khác hiển thị trên giao diện (tên, thanh máu của đối thủ...) chưa chốt.

### Sát thương

Công thức sơ bộ **(tạm)**:

```latex
\text{Sát thương} = \text{Sát thương gốc} \times (1 + \sum \text{Bổ trợ}) \times \text{Hệ số hệ} \times (1 - \text{Giảm sát thương})
```

- **Sát thương gốc** đến từ chiêu (hoặc đòn đánh thường) và chỉ số của nhân vật.
- **Hệ số hệ** áp dụng khi hệ của chiêu khắc chế hoặc cộng hưởng với mục tiêu hoặc môi trường (xem Chương 3, mục Hệ).
- **Giảm sát thương** đến từ giáp và trang bị.

### Máu và hồi máu

- Máu hồi bằng **vật phẩm** (như thuốc), dùng qua phím 3 4.
- Vai trò **Trợ thủ** có kỹ năng đặc trưng hồi máu cho bản thân và đồng đội.
- Không có hồi máu tự nhiên trong trận **(tạm)**. Ngoài trận thì hồi theo thời gian.

### PvP

| Loại | Mô tả |
| --- | --- |
| Tay đôi | Hai người đấu với nhau |
| Theo đội | Hai đội đấu với nhau |

Nơi diễn ra phụ thuộc khu vực:

| Khu vực | Quy tắc |
| --- | --- |
| Trong thành phố (khu an toàn) | Cấm PvP, hoặc chỉ cho phép PvP giao hữu |
| Ngoài thành phố | Có cả PvP giao hữu (cần xác nhận) và PvP tự do (không cần được đồng ý) |

Có hai chế độ PvP:

| Chế độ | Điều kiện | Khi máu về 0 |
| --- | --- | --- |
| Giao hữu | Cần bấm xác nhận PvP từ hai bên | Chỉ tính là thua. Không chết, không về điểm hồi sinh, không rơi đồ |
| Tự do | Ngoài vùng an toàn, không cần xác nhận | Chết và rơi đồ như thường (xem Chương 1, mục Cái chết) |

- Trong PvP, ma năng không hồi cho đến khi trận kết thúc (xem Chương 1).
- PvP giao hữu không có hậu quả sau trận **(tạm)**.
- Ngoài vùng an toàn, người chơi tự do tấn công, chém giết và cướp bóc lẫn nhau, và đồ rơi ra có thể bị nhặt. Ai lạm dụng quá mức thì có thể bị **truy nã**. Tiêu chí và hậu quả của truy nã chưa chốt.

### Kết quả đòn đánh và mạng

Với game nhiều người chơi, kết quả mỗi đòn (trúng hay trượt, sát thương, ngắt niệm) do **server quyết định**, máy người chơi chỉ gửi thao tác và hiển thị lại. Cách này chống gian lận và giữ PvP công bằng. Chi tiết kỹ thuật nằm trong bản đặc tả prototype.

### Câu hỏi còn ngỏ (Chương 4)

- [ ] Cách hủy chiêu đang niệm (phím hủy hoặc thao tác nào), và có cần đủ ma năng mới bắt đầu niệm không?
- [ ] Sau này có thêm phản đòn (parry) hoặc hiệu ứng khi né không? Hiện tạm chỉ có né, nên ví dụ "vừa né xong" ở kỹ năng không tốn ma năng (Chương 1) chưa áp dụng.
- [ ] Giữ chuột phải hiện chưa có chức năng riêng (có thể dành cho đòn nặng sau này).
- [ ] Công thức sát thương chính thức, công thức tính giáp, hệ số hệ.
- [ ] Giao hữu: máu và ma năng có được hồi lại sau trận không?
- [ ] PvP tự do: "trận kết thúc" (để ma năng bắt đầu hồi lại) được tính thế nào khi không có điểm bắt đầu và kết thúc rõ ràng?
- [ ] Thời gian khựng, choáng, đánh bay, và cách tính khoảng cách đánh bay theo vóc dáng chủng tộc.
- [ ] Chi tiết vũ khí: Đấu sĩ và Kiếm sĩ dùng loại vũ khí nào, chuỗi đòn ra sao.
- [ ] Truy nã: tính theo tiêu chí nào (số lần giết, số đồ cướp...), hậu quả ra sao và cách gỡ truy nã.
- [ ] Ngoài cấp độ, thông tin nào khác hiển thị về đối thủ (tên, thanh máu...)?
