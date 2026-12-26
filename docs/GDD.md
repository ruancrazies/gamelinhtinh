# GDD – Game thế giới mở nhiều người chơi

Dec 1, 2026 · @axc · cập nhật 20/12/2026 (bậc ma pháp, kỹ năng, cách học chiêu)

## Mục lục

1. Chương 1: Cơ chế sức mạnh
2. Chương 2: Xã hội và thế giới chung
3. Chương 3: Nhân vật
4. Chương 4: Chiến đấu

---

## Chương 1: Cơ chế sức mạnh

### Tổng quan

Đây là nền sức mạnh chung của một game thế giới mở nhiều người chơi, nơi mọi người cùng sống trong một thế giới, chiến đấu với nhau hoặc cùng nhau, và tự tạo ra chiêu thức mới. Chương này định nghĩa cách sức mạnh vận hành để các hệ thống sau (chiến đấu, xã hội, kinh tế) dựa vào.

**Phạm vi giai đoạn đầu.** Hệ thống người chơi tự tạo chiêu (Điểm Kết Tinh, ghép chiêu, đặt tên chiêu) để làm sau. Hiện tại ưu tiên xử lý các chiêu thức có sẵn trong hệ thống. Các mục thuộc giai đoạn sau được đánh dấu rõ bên dưới. Chiêu gồm hai loại là **ma pháp** và **kỹ năng** (xem mục "Kỹ năng và ma pháp").

Ba nguyên tắc dẫn dắt thiết kế:

1. **Một nguồn năng lượng duy nhất cho ma pháp.** Mọi ma pháp là cách định hình ma lực, không phải những sức mạnh tách rời. Kỹ năng thì dựa vào thân thể, vũ khí và bản năng của người chơi.
2. **Tự do sáng tạo trong ngân sách.** Người chơi tự tạo chiêu, nhưng tổng độ mạnh bị giới hạn bởi một quỹ điểm, nên hệ thống tự cân bằng.
3. **Mạnh thì có đánh đổi, và không chiêu nào vô địch.** Sức mạnh đi kèm đánh đổi ngay trong cơ chế (ma năng, thời gian niệm, hồi chiêu, rủi ro bị ngắt, hoặc tự gánh máu). Hệ thống không quy định sẵn cách phản công cho từng chiêu: người chơi tự khám phá nhiều cách khắc chế, để PvP công bằng và co-op có chỗ cho phối hợp.

### Kỹ năng và ma pháp

**Chiêu** là tên chung cho mọi thứ người chơi gắn vào ô chiêu để dùng trong trận. Có hai loại chiêu khác nhau về bản chất:

| | Ma pháp | Kỹ năng |
| --- | --- | --- |
| Bản chất | Định hình ma lực thành hiện tượng (cầu lửa, khiên, dịch chuyển...) | Kỹ thuật dùng thân thể, vũ khí hoặc bản năng (liên hoàn kiếm, ẩn thân, bùng nổ sức mạnh) |
| Hệ | Thuộc một nguyên tố hoặc không thuộc hệ nào | Không phụ thuộc hệ |
| Độ mạnh | Người chơi chọn **bậc** khi thi triển (xem mục "Bậc ma pháp"), trừ ma pháp bậc cố định | Cố định theo từng kỹ năng; kỹ năng mạnh hơn đòi cấp cao hơn để học |
| Điều kiện và chi phí | Ma năng, thời gian niệm, hồi chiêu | Tự khai báo từng kỹ năng: loại vũ khí đang cầm (như song kiếm), hồi chiêu, thể lực, máu, hoặc ma năng nếu có |
| Cách học | Sách hoặc quest NPC (xem mục "Học ma pháp và kỹ năng") | Sách hoặc quest NPC |

- Người chơi dùng lẫn lộn cả hai trong chiến đấu. Vai trò cận chiến (Đấu sĩ, Kiếm sĩ, Sát thủ, Xạ thủ) nghiêng về kỹ năng nhưng vẫn dùng được ma pháp; Pháp sư và Trợ thủ nghiêng về ma pháp. Đây là thiên hướng chứ không phải ranh giới cứng.
- Sát thương của cả ma pháp lẫn kỹ năng đều ghi theo **% ATK**, nên so sánh và cân bằng được với nhau.
- Ma pháp và kỹ năng dùng chung các ô chiêu (xem Chương 4).

**Bọc ma pháp vào đòn đánh.** Người chơi có thể bọc ma pháp vào đòn đánh để tăng sát thương. **Đòn nặng (giữ chuột trái) chính là đòn bọc ma pháp** (xem Chương 4, mục "Đòn nặng"). Cách tính sát thương cộng thêm, chi phí, việc chọn bậc và cách cộng dồn chưa chốt, có thể để sau khi có mô phỏng môi trường.

### Ma lực, ma năng và máu

Mỗi người chơi có hai thanh tài nguyên: máu để chịu đòn và ma năng để thi triển chiêu. **Ma lực** là dòng năng lượng chung của thế giới, còn **ma năng** là phần ma lực mà một cá nhân chứa và điều khiển được.

| Tài nguyên | Vai trò | Nguồn nạp |
| --- | --- | --- |
| Máu | Sức chịu đòn, hết là gục | Vật phẩm hồi máu và kỹ năng hồi máu của Trợ thủ. Ngoài trận hồi theo thời gian, trong trận không hồi tự nhiên (xem Chương 4) |
| Ma năng | Tiêu hao khi dùng chiêu tốn ma năng | Chủ yếu là ma năng của bản thân; một số chiêu đặc biệt tích tụ ma lực từ môi trường |

Cách hồi ma năng phụ thuộc bối cảnh (xem mục "Hồi ma năng theo bối cảnh"). Một số chiêu đặc biệt giúp hồi ma năng, và một số vật phẩm tiêu hao tăng ma năng tạm thời hoặc vĩnh viễn. Một số chiêu không tiêu hao ma năng, xem mục riêng bên dưới. Về ma lực môi trường, đề xuất là vùng ma lực dày thì tích tụ nhanh và mạnh hơn, vùng cằn cỗi thì ngược lại, để gắn việc khám phá với chiến thuật (chưa chốt).

### Thiên phú

Mỗi người chơi có **một thiên phú chính** (hệ chuyên), và có thể học hệ khác nhưng với hiệu quả thấp hơn. Cách này giữ bản sắc riêng cho từng người và tạo lý do để hợp tác.

- **Nhận thiên phú**: lúc tạo nhân vật, người chơi chọn một hệ có sẵn hoặc để hệ thống chọn ngẫu nhiên. Thiên phú đã nhận thì không đổi lại được.
- **Thiên phú chính**: hệ sở trường duy nhất, là một trong năm nguyên tố Hỏa, Thủy, Lôi, Phong, Thổ, dùng được đầy đủ bộ ma pháp của hệ đó, đến bậc cao nhất mà cấp nhân vật và độ thành thạo cho phép.
- **Học hệ khác**: chỉ học và thi triển được ma pháp đến **bậc 3** và không học được đầy đủ bộ ma pháp của hệ đó **(tạm)**.
- **Tương tác giữa các hệ**: không dùng bảng cố định. Tương tác nảy sinh từ cách chiêu thức và môi trường va chạm nhau, gồm khắc chế hiển nhiên theo lẽ tự nhiên (như Thủy khắc Hỏa) và kết hợp ngẫu nhiên (như Phong làm tăng uy lực của Hỏa). Xem Chương 3, mục Hệ. Hướng triển khai là **mô phỏng môi trường thật** (để người chơi tự do và sáng tạo), làm ở giai đoạn sau.
- **Tác dụng**: không ai làm được mọi thứ, nên người chơi cần bổ trợ lẫn nhau trong nhóm.

### Cấu trúc một chiêu thức

Mỗi chiêu, kể cả chiêu người chơi tự tạo sau này, được ghép từ ba lớp, mỗi lớp chọn từ các thành phần có sẵn. Giai đoạn đầu, cấu trúc này dùng để thiết kế các ma pháp có sẵn (kỹ năng được định nghĩa riêng, xem mục "Kỹ năng").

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
- Hệ ngoài thiên phú bị chặn bằng giới hạn bậc tối đa và bộ ma pháp không đầy đủ (xem mục Thiên phú), không bằng hệ số giá.
- Bậc của chiêu tự tạo tính từ tổng giá (cách quy đổi chưa chốt).
- Giá của từng thành phần chưa được xác định, sẽ cân bằng khi có prototype.

### Bậc ma pháp

Mỗi ma pháp có sức mạnh tính bằng **bậc**, thang từ 1 (yếu nhất) đến 10 (mạnh nhất). Bậc là thang sức mạnh duy nhất của ma pháp, thay cho "5 tầng chiêu thức" trước đây.

- **Ma pháp có dải bậc:** thi triển được ở nhiều bậc, người chơi tự chỉnh độ mạnh khi tung. Ví dụ Hỏa Cầu thi triển được ở bậc 1, 2, 3, 4, 5.
- **Ma pháp bậc cố định:** chỉ thi triển ở một bậc, không chỉnh được độ mạnh.
- Bậc càng cao thì sức mạnh càng lớn, ma năng càng nhiều và niệm càng lâu **(tạm)**. Mỗi ma pháp được định nghĩa bằng một giá trị gốc cùng một đường cong theo bậc, không viết riêng từng bậc. **Đã chốt:** hệ số sát thương và ma năng tăng **tuyến tính theo bậc (`× bậc`)** cho ma pháp có dải bậc (khớp sheet Excel "Các loại ma pháp"; ma pháp bậc cố định giữ nguyên giá trị tổng, không nhân trùng).
- **Chọn bậc lúc tung:** trong lúc niệm, người chơi bấm phím chỉnh bậc và một ô nhỏ hiện lên để chọn bậc (xem Chương 4).
- **Điều kiện để tung một ma pháp ở một bậc.** Người chơi chỉ tung được khi thỏa cả ba:
  1. Đã học bậc đó (mỗi sách chỉ dạy một bậc, xem mục "Học ma pháp và kỹ năng").
  2. Cấp nhân vật cho phép: cấp nhân vật quyết định **bậc ma pháp tối đa có thể sử dụng** nói chung.
  3. Độ thành thạo của chính ma pháp đó cho phép: mỗi ma pháp có độ thành thạo riêng, giới hạn bậc tối đa thi triển được của ma pháp ấy.
- Hệ ngoài thiên phú bị giới hạn ở bậc 3 **(tạm)**.
- **Quy tắc cốt lõi:** không ma pháp nào vô địch, nhưng hệ thống **không** gán sẵn "cái giá" hay "cách phản công" cho từng ma pháp. Đánh đổi chung nằm ở ma năng, thời gian niệm, hồi chiêu và rủi ro bị ngắt; cách khắc chế do người chơi tự tìm ra. Nhờ vậy co-op vẫn có chỗ cho phối hợp (người này kéo dài thời gian niệm, người kia bảo vệ).

### Kỹ năng

Kỹ năng là kỹ thuật chiến đấu dùng thân thể, vũ khí hoặc bản năng, không phải phóng ma lực ra ngoài.

- Mỗi kỹ năng tự khai báo: cấp tối thiểu để học, loại vũ khí cần cầm (nếu có), tác dụng, thời gian duy trì, có thể bị ngắt hay không, và chi phí (hồi chiêu, thể lực, máu, hoặc ma năng nếu có). Sát thương ghi theo % ATK.
- Có kỹ năng yếu và kỹ năng mạnh. Kỹ năng càng mạnh thì đòi cấp càng cao để học.
- Hai kỹ năng dưới đây chỉ là **kỹ năng mẫu** để định hình, không phải bản cuối.

**Song Bá Kiếm Trảm** (áp dụng khi dùng song kiếm)
- Tung 20 đòn kiếm liên hoàn lên mục tiêu, đồng thời tăng 50% tốc độ ra đòn.
- Mỗi đòn gây sát thương bằng 65% ATK (tổng 1.300% ATK nếu trúng đủ 20 đòn).
- Có thể bị ngắt.

**Bản năng trỗi dậy**
- Giảm máu tối đa hiện tại xuống còn 1%. ATK tăng thêm bằng 100% lượng máu bị giảm. Tốc độ di chuyển tăng 200% và tốc độ tấn công tăng 200%, kéo dài 30 giây.
- Hết 30 giây, nhân vật **bất động 10 giây**. Trong lúc đó, phần ATK cộng thêm chuyển ngược lại thành máu.
- Nếu nhận sát thương trong 10 giây bất động, quá trình chuyển dừng ngay: máu không hồi thêm và ATK trở về mức ban đầu (chưa chốt: ATK giảm dần hay về ngay).
- Lượng ATK cộng thêm tỉ lệ với máu, nên đường cong máu và ATK theo cấp phải được cân bằng cùng nhau.

### Học ma pháp và kỹ năng

- Học bằng **sách** (vật phẩm sách kỹ năng) hoặc bằng **quest học với NPC**.
- Sách có thể rơi từ một số ít boss hoặc mua ở cửa hàng. Sách nào bán, sách nào chỉ rơi từ boss chưa phân chia.
- **Mỗi sách ma pháp chỉ dạy một bậc** của một ma pháp. Ví dụ có sách Hỏa Cầu bậc 1 và sách Hỏa Cầu bậc 2 riêng biệt. Mỗi sách kỹ năng dạy một kỹ năng.
- Điều kiện học: đủ cấp nhân vật; với ma pháp ngoài thiên phú thì chỉ học được đến bậc 3.
- Độ thành thạo của từng ma pháp tăng theo cách chưa chốt (hướng đề xuất: tăng khi dùng).

### Cây thuộc tính

Ngoài đường cong theo cấp, chủng tộc, vai trò và trang bị, sức mạnh còn đến từ **cây thuộc tính**, phần người chơi tự chọn.

- **Điểm thuộc tính:** cứ **N cấp** người chơi được cộng **1 điểm** để dồn vào các nút của cây. N nằm trong khoảng 3–10 (chưa chốt), cho tổng khoảng **100–300 điểm** khi đạt cấp tối đa (1000).
- **Mỗi vai trò có một cây riêng** (6 cây). Cây gồm nhiều **nút** nối thành **nhánh**. Mỗi nút nhận **một hoặc nhiều điểm**, với giới hạn riêng của từng nút.
- **Sức chứa lớn hơn số điểm:** tổng điểm tối đa của mọi nút trong một cây gấp **3–4 lần** tổng điểm người chơi có, để người chơi phải chọn và tính toán lối chơi, không thể có tất cả.
- **Chỉ số trong cây (11):** ATK, máu, ma năng, DEF, hồi chiêu, tốc độ thi triển (niệm), tỉ lệ chí mạng, sát thương chí mạng, tốc độ chạy, tốc độ đánh, xuyên giáp. Thể lực không nằm trong cây **(tạm)**.
- **Giá trị mỗi điểm** tính theo **% chỉ số cơ bản theo cấp** (không cộng cố định), để điểm ở cấp cao vẫn có giá trị **(tạm)**. Chỉ số có giới hạn tự nhiên (chí mạng, hồi chiêu, các loại tốc độ) có trần cộng từ cây **(tạm)**.
- **Khung nhánh (tạm):** mỗi cây có 3 nhánh theo lối chơi, khoảng 60 nút, và mở tầng sau khi tổng điểm đã cộng trong nhánh đủ ngưỡng. Mục tiêu là buộc người chơi chuyên một hướng thay vì rải đều.
- **Nút đặc biệt (mốc):** ở một số mốc, nút cho **kỹ năng hoặc hiệu ứng đặc biệt** thay vì chỉ số. Ví dụ chủ dự án nêu: cho phép ma pháp gây chí mạng; đòn đánh trúng mục tiêu làm mục tiêu bị chậm; bổ sung lượng hồi máu. Danh sách, số lượng và cách mở chưa chốt.
- **Đổi điểm (reset)** cần **vật phẩm**. Loại vật phẩm, độ hiếm và giá chưa chốt.
- Công thức chỉ số tổng **(tạm)**: chỉ số = đường cong theo cấp × hệ số chủng tộc × hệ số vai trò + cây thuộc tính + trang bị.

**Trọng tâm cây theo vai trò (bản nháp).** Số ● càng nhiều thì cây của vai trò đó cho càng nhiều sức chứa ở chỉ số này. Giả định cả sáu cây đều có đủ 11 chỉ số, chỉ khác sức chứa.

| Chỉ số | Đấu sĩ | Kiếm sĩ | Sát thủ | Pháp sư | Trợ thủ | Xạ thủ |
| --- | --- | --- | --- | --- | --- | --- |
| ATK | ●● | ●●● | ●● | ●●● | ● | ●●● |
| Máu | ●●● | ●● | ● | ● | ●● | ● |
| Ma năng | ● | ● | ● | ●●● | ●●● | ● |
| DEF | ●●● | ●● | ● | ● | ●● | ● |
| Hồi chiêu | ●● | ● | ●● | ●●● | ●●● | ● |
| Tốc độ niệm | ● | ● | ● | ●●● | ●●● | ● |
| Chí mạng | ● | ●● | ●●● | ●● | ● | ●●● |
| ST chí mạng | ● | ●● | ●●● | ●● | ● | ●● |
| Tốc chạy | ● | ●● | ●●● | ● | ●● | ●● |
| Tốc đánh | ● | ●●● | ●● | ● | ● | ●●● |
| Xuyên giáp | ● | ● | ●●● | ●● | ● | ●● |

### Chiêu không tốn ma năng

Một nhóm chiêu (ma pháp hoặc kỹ năng) không tiêu hao ma năng, để người chơi luôn có chiêu dùng khi cạn ma năng và chiến đấu không bị đứng im. Mỗi chiêu thuộc nhóm này mang một hoặc nhiều giới hạn dưới đây để tránh lạm dụng.

- **Tốn tài nguyên khác**: ví dụ thể lực, độ bền vũ khí hoặc một phần máu.
- **Hiệu lực yếu hơn**: sức mạnh thấp hơn rõ rệt so với chiêu tốn ma năng cùng bậc, nên chỉ dùng làm nền, không quyết định trận đấu.
- **Điều kiện kích hoạt**: chỉ dùng được khi thỏa tình huống, như vừa né xong, vừa trúng đòn hoặc đúng nhịp combo, thưởng cho kỹ năng thao tác của người chơi.

Khi tự tạo, nhóm này vẫn tính giá Điểm Kết Tinh nhưng rẻ hơn vì hiệu lực thấp hơn.

### Hồi ma năng theo bối cảnh

Ma năng không hồi theo một quy tắc duy nhất mà đổi theo hoàn cảnh.

| Bối cảnh | Cách hồi ma năng |
| --- | --- |
| Thế giới bên ngoài | Hồi theo thời gian |
| PvP | Không hồi cho đến khi trận chiến kết thúc |
| Chiêu đặc biệt | Giúp hồi ma năng (và tích tụ ma lực từ môi trường) |

Hệ quả: trong PvP, ma năng là tài nguyên hữu hạn của cả trận, nên người chơi phải tính toán từng chiêu, và chiêu không tốn ma năng trở thành lối thoát khi cạn.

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

- [ ] Danh sách chiêu có sẵn: số lượng, phân theo hệ, vai trò và bậc (ưu tiên làm trước).
- [ ] Những món đồ nào không thể rơi, và dựa trên tiêu chí gì? (để sau khi xây dựng hệ thống vũ khí, kỹ năng, hệ và các loại vật phẩm)
- [ ] Giới hạn bậc 3 khi học hệ khác: bộ ma pháp bị thiếu gồm những phần nào? (để sau)
- [ ] Học bậc cao của một ma pháp có cần đã học các bậc thấp hơn không?
- [ ] Bảng cấp nhân vật → bậc ma pháp tối đa, và cách tăng độ thành thạo → bậc thi triển tối đa của từng ma pháp.
- [ ] Đường cong sức mạnh, ma năng và thời gian niệm theo bậc.
- [ ] Kỹ năng có bị giới hạn theo vai trò không, hay ai đủ cấp và đúng loại vũ khí đều học được?
- [ ] Bọc ma pháp vào đòn đánh: cơ chế, chi phí, cách cộng dồn sát thương.
- [ ] Bản năng trỗi dậy: hết 30 giây thì máu tối đa trả lại thế nào, và ATK cộng thêm giảm dần hay về ngay khi bị đánh trúng.
- [ ] Sách nào bán ở cửa hàng, sách nào chỉ rơi từ boss.
- [ ] Cây thuộc tính: giá trị N (3–10 cấp mỗi điểm), giá trị mỗi điểm, trần từng chỉ số, số nút và ngưỡng mở tầng của mỗi cây.
- [ ] Nút đặc biệt trong cây: danh sách hiệu ứng, số lượng, có phải chọn một trong hai không, và chi phí điểm.
- [ ] Vật phẩm đổi điểm thuộc tính: độ hiếm, giá, có giới hạn số lần không.
- [ ] Cả sáu cây có đủ 11 chỉ số hay có chỉ số riêng từng vai trò; thể lực có vào cây không.
- [ ] Bảng "người chơi chuẩn" (đã gồm cây và trang bị) làm gốc để tính lại chỉ số toàn bộ quái.
- [ ] Trần ma năng tăng vĩnh viễn từ vật phẩm là bao nhiêu?
- [ ] Cách hệ thống xử lý tương tác giữa chiêu thức, hệ và môi trường (không dùng bảng cố định).

---

## Chương 2: Xã hội và thế giới chung

### Tổng quan

Thế giới vận hành như một xã hội: người chơi vừa chiến đấu, vừa làm việc, vừa phiêu lưu cùng nhau. Ai cũng có chỗ đứng, dù thiên về đánh nhau hay thiên về nghề. Chương này nối tiếp Chương 1 (cơ chế sức mạnh) và mô tả cách tổ chức thế giới chung và nghề nghiệp. Các phần phiêu lưu nhóm, guild và kinh tế chưa thiết kế, xem mục câu hỏi còn ngỏ.

### Thế giới chia khu

Thế giới là một thế giới chung chia thành nhiều khu. **Trước mắt không giới hạn số người chơi mỗi khu** **(tạm)**. Người chơi di chuyển giữa các khu và vẫn có cảm giác cùng sống trong một thế giới.

Cách chia khu dễ xây dựng hơn một thế giới liền mạch có hàng nghìn người, và phù hợp để làm prototype ở quy mô nhỏ trước. Không giới hạn người thì khu đông (thành phố lớn, nơi có sự kiện) có thể quá tải server và máy người chơi, nên giới hạn kỹ thuật có thể phải thêm vào sau khi đo thực tế. Cách chuyển khu xem mục giao thông (nếu đã có).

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

### Thế giới sống: NPC, sự kiện và hậu quả

Ngoài quest cố định (diệt quái, thu thập, quest học chiêu), thế giới có **sự kiện tự phát** do chính thế giới tạo ra. Người chơi có thể tình cờ gặp, chủ động đi tìm, hoặc bỏ qua, và kết quả ảnh hưởng thật đến tiến trình cốt truyện chung. Mục này mô tả hướng thiết kế. Việc xây dựng là giai đoạn sau, bắt đầu bằng một lát cắt nhỏ (xem cuối mục).

**Nguyên tắc**

- **Thế giới chỉ có một.** Một sự kiện chỉ xảy ra một lần. Ví dụ chỉ có một công chúa, và chỉ một người hoặc một nhóm cứu được cô. Các khu (xem trên) là các vùng của cùng một thế giới nên dùng chung trạng thái này.
- **Không có quest chính tuyến tính.** Cốt truyện được kể qua quest phe, quest vùng đất và sự kiện thế giới. Mỗi người chơi tự tạo câu chuyện cho mình.
- **Kết quả hoàn toàn ngẫu nhiên theo mô phỏng**, giống cách sự việc xảy ra ở thế giới thật. Không có kịch bản được định sẵn là người chơi phải thắng.
- **Cả thành công lẫn thất bại đều là kết cục thật.** NPC có thể chết thật, vùng có thể bị tàn phá. Thất bại không phải ngõ cụt: nó mở ra sự kiện tiếp theo.
- **Lịch sử thế giới được giữ vĩnh viễn.** Không reset theo mùa. Người mới vào server đọc được lịch sử và vẫn còn sự kiện chưa xảy ra để tham gia.

**NPC có "trí thông minh" riêng**

Chỉ NPC quan trọng (có tên và vai trò: công chúa, lãnh chúa, thương nhân lớn, trùm phe) mới có. Mỗi NPC gồm:

| Thành phần | Nội dung |
| --- | --- |
| Mục tiêu và nhu cầu | Điều NPC muốn: đi thăm đồng minh, bán hàng, giữ biên giới, trả thù |
| Lịch trình và lộ trình | Đi đâu, khi nào, đường nào, mang theo bao nhiêu hộ vệ |
| Quan hệ | Bạn, thù, nợ ân tình, và quan hệ với phe. Thay đổi theo sự kiện |
| Tính cách | Cách NPC cân nhắc: tin người, đa nghi, tham, trung thành |
| Trạng thái | Sống, bị thương, bị bắt, mất tích, chết |

NPC **tự quyết định khi tương tác với người chơi**, dựa trên quan hệ, tính cách và hoàn cảnh, không chỉ đọc lời thoại cố định. Ví dụ một NPC đa nghi có thể từ chối người lạ dù quan hệ tốt, hoặc nhận lời nhưng đòi thế chấp. Quyết định là kết quả của luật và điểm ưu tiên **(tạm)**: rẻ cho server, dễ gỡ lỗi, và vẫn là server quyết định. Mô hình ngôn ngữ nếu dùng về sau chỉ để làm lời thoại phong phú hơn, không quyết định hành động.

**Người dẫn truyện của thế giới**

Một bộ điều phối quét thế giới và tạo xung đột có nguyên nhân hợp lý: băng cướp đang đói, đoàn xe đi qua đoạn vắng, quan hệ hai nước xấu đi. Bộ điều phối cũng giữ nhịp, tránh quá nhiều biến cố cùng lúc. Sự kiện luôn có nguyên nhân mà người chơi có thể đoán qua tin đồn.

**Máy chủ rút kinh nghiệm từ quest**

Máy chủ xem lại kết quả quest trong 14 ngày gần nhất và tự chỉnh vài con số trong khung cố định **(tạm)**: số lượng phải làm (60–130%), thời hạn (100–200%), mức ưu tiên khi chọn việc, và khả năng gặp việc bất ngờ. Phần thưởng cho mỗi con quái hay món hàng không bao giờ tự tăng. Mỗi tài khoản một phiếu, cần ít nhất 8 tài khoản, mỗi lần một bước nhỏ và có lý do ghi lại. Sở thích riêng của từng người cũng được tính, nhưng khoảng 12% lượt chọn đi ngược lại để không bị lặp. Người quản trị xem, khóa từng mục hoặc quay về bản cũ được. Nội dung mới phải chờ người quản trị duyệt.

Mô hình ngôn ngữ (Gemini) viết thêm lời thoại và đề xuất chuỗi quest 2–4 bước từ những gì đang có thật trong thế giới. Luật quyết định mục tiêu và phần thưởng, mô hình chỉ viết lời. Chuỗi quest chỉ vào game khi người quản trị duyệt; mỗi nhân vật làm một chuỗi một lần, tại cùng một người giao việc. Mức chi tối đa 5 USD mỗi tháng **(tạm)**.

**Mô phỏng theo độ gần người chơi**

- **Gần người chơi:** chạy chi tiết, từng nhân vật di chuyển và đánh nhau thật.
- **Xa người chơi:** giải quyết bằng thống kê dựa trên lực lượng hai bên rồi ghi kết quả vào lịch sử. Đoàn xe bị tấn công mà không ai đến thì công chúa có thể thoát, bị bắt hoặc bị sát hại theo xác suất.

**Ví dụ: đoàn xe công chúa**

Công chúa đi công tác theo lộ trình đã định. Một băng cướp (hoặc thế lực đối địch) tấn công đoàn xe.

| Điều xảy ra | Kết cục |
| --- | --- |
| Có người đến kịp và đánh bại kẻ tấn công | Công chúa thoát. Người cứu nhận danh vọng với vương quốc, có thể được mời vào cung, mở chuỗi quest mới |
| Đến muộn hoặc chỉ cứu được một phần | Công chúa bị thương hoặc mất hộ vệ. Mở quest hậu quả |
| Không ai đến | Công chúa bị bắt (mở chuỗi quest giải cứu) hoặc bị sát hại |
| Người chơi nhận nhiệm vụ từ phe đối địch giết công chúa | Phe đối địch thắng thế, vương quốc rơi vào khủng hoảng. Người thực hiện bị truy nã bởi phe kia |

Nhiều người có thể cùng tham gia, và phần thưởng chia theo **đóng góp thật** (ai hạ kẻ tấn công, ai hộ tống), không phải ai đến cuối cùng.

**Người chơi biết sự kiện bằng cách nào**

Thông tin đến theo nhiều kênh, tùy loại thông tin:

- **Qua thế giới:** tin đồn ở quán, bảng của hội mạo hiểm giả, người sống sót kể lại, dấu vết trên đường.
- **Thông báo hệ thống:** cho người chơi ở gần hoặc người liên quan đến sự kiện, khi cần.
- Sự kiện có **cửa sổ thời gian** đủ dài để người chơi kịp đến.

**Hậu quả**

- **Cá nhân:** ghi vào hồ sơ người chơi dưới dạng "cờ" (ví dụ đã cứu công chúa). Cờ đổi cách NPC nói chuyện, mở hoặc khóa quest, ảnh hưởng danh vọng và danh hiệu.
- **Thế giới:** NPC chết thật không hồi lại. Vùng bị tàn phá giữ trạng thái đó cho đến khi có người phục dựng. Trạng thái chung đổi theo kết quả sự kiện và xu hướng tổng hợp của nhiều người **(tạm)**.

**Số phận của một vùng**

Khi một thế lực (ví dụ ma tộc) tấn công một thành phố, kết cục không cố định. Họ có thể:

- **Tiếp quản và xây dựng:** thành đổi chủ, dần mang kiến trúc, NPC và quy luật của phe mới.
- **Phá hủy rồi rút lui:** thành thành phế tích.
- **Bị đẩy lùi:** thành giữ nguyên, có thể tổn thất.

Một vùng bị phá hủy **không có chu kỳ hồi phục cố định**. Người chơi hoặc NPC có thể đến phục dựng, hoặc không ai đến và vùng đó mãi là phế tích. Việc phục dựng cần công sức và tài nguyên thật (nghề xây dựng, vật liệu, thời gian). Chi phí, điều kiện và tốc độ phục dựng chưa chốt. Quyết định của thế lực dựa trên mục tiêu, lực lượng và tính cách của họ, theo cùng cơ chế với NPC.

**Chết thật và an toàn**

- Trong **vùng an toàn** không ai giết nhau được, **trừ khi do quest hoặc sự kiện** cho phép (xem Chương 4, mục PvP).
- Ngoài vùng an toàn, người chơi có thể cố tình giết NPC quan trọng hoặc phá hoại. Thế giới có nhiều phe, nên một người có thể nhận nhiệm vụ của phe đối địch để giết công chúa. Hệ thống chấp nhận điều này và đối phó bằng **hậu quả**, không bằng luật cứng: bị truy nã, mất danh vọng với phe bị hại, và NPC quan trọng có hộ vệ mạnh hơn người chơi thường **(tạm)**.

**Rủi ro cần xử lý khi thiết kế**

- **Thế giới cạn NPC.** NPC quan trọng chết thật thì sau một thời gian sẽ thiếu nhân vật. Cần cách bổ sung (thế hệ mới sinh ra, người mới đến, vai trò được người khác đảm nhận) mà vẫn giữ nguyên tắc chết thật. Với người đi đường, có người thay hay chưa tùy **vai trò** và **tình hình**: thương nhân khoảng 1 ngày thật, sứ giả 3 ngày, hoàng tộc 7 ngày **(tạm)**. Đường còn nguy hiểm thì chưa ai dám đi; người chơi dẹp trại cướp thì thời gian chờ còn một nửa. Người mới có tên và tính cách riêng, biết chuyện người chơi từng cứu hay hại người trước nhưng coi nhẹ hơn chuyện của chính mình. Khi không còn ai đi đường, người đến lượt sớm nhất lên đường ngay. Cách bổ sung cho các NPC quan trọng khác chưa chốt.
- **Vùng bị tàn phá có thể không bao giờ hồi phục.** Không có chu kỳ hồi phục cố định (xem mục Số phận của một vùng bên dưới). Vì vậy bản đồ có thể xấu dần nếu người chơi và NPC không phục dựng, và đây là chủ ý của thiết kế. Cần theo dõi để không mất quá nhiều vùng quan trọng.
- **Sự kiện chỉ có một lần** dễ bị người chơi giành nhau. Cần phân định đóng góp và cho người đến sau vẫn có việc làm.
- **Chi phí server** khi mô phỏng nhiều NPC. Phải phân cấp: chỉ NPC quan trọng mới có bộ não, NPC nền chỉ chạy luật đơn giản.

**Lát cắt thử nghiệm đề xuất**

Một vùng, vài NPC quan trọng (công chúa, đội hộ vệ, một băng cướp) và một chuỗi sự kiện đoàn xe. Chạy thử để xem server xử lý, người chơi có hứng thú và có phá hoại thế nào, rồi mới nhân rộng.

### Giao thông và dịch chuyển

Giao thông nối các khu của thế giới chung và là sân khấu cho sự kiện (đoàn xe, cướp đường). Có bốn lớp.

| Lớp | Nội dung |
| --- | --- |
| Đi bộ và thú cưỡi | Cách cơ bản, có thể gặp sự kiện dọc đường. Thú cưỡi tăng tốc chạy |
| Đường và trạm | Đường lớn nối các thành, có trạm nghỉ. Đường có thể bị cướp chiếm hoặc cắt đứt khi thành bị phá |
| Phương tiện tuyến | Xe ngựa, thuyền, thuyền bay theo tuyến, có giá và lịch. Tuyến có thể bị gián đoạn khi gặp sự kiện |
| Dịch chuyển tức thời | Xem bên dưới |

**Dịch chuyển tức thời**

- Cần **cuộn dịch chuyển** (vật phẩm tiêu hao).
- Chỉ dịch chuyển được đến điểm **đã tự đặt chân đến**.
- Điểm dịch chuyển do ai xây thì người đó (hoặc phe đó) kiểm soát. Bị phá nếu nơi đặt nó bị phá, và phục dựng khi nơi đó được phục dựng **(tạm)**.
- Giá cuộn, độ hiếm, thời gian hồi chưa chốt.

**Người chơi cũng xây được đường và trạm** (trụ cột "Xây dựng và quản lý"). Chi phí, quyền sở hữu, thu phí qua đường, bảo vệ bằng lính và hậu quả khi đường bị cướp chưa chốt.

### Sở hữu và thuê

Người chơi có thể **sở hữu hoặc thuê** nhà, phương tiện, và thuê cả NPC.

- **Nhà:** mua hoặc thuê. Vị trí nằm trong thế giới thật, nên có thể bị ảnh hưởng khi vùng đó bị tàn phá **(tạm)**.
- **Phương tiện:** mua hoặc thuê (xe, thuyền) để đi lại hoặc buôn bán.
- **Thuê NPC:** thuê làm hộ vệ, người lái xe, thợ, người trông cửa hàng. NPC thuê vẫn là NPC có mục tiêu và tính cách riêng (xem mục Thế giới sống), nên có thể từ chối, bỏ việc hoặc phản bội theo hoàn cảnh **(tạm)**.
- Tiền thuê, giá mua, thuế, mất hay giữ tài sản khi vùng bị phá chưa chốt. Gắn với phần kinh tế còn ngỏ.

### Vận hành thế giới

Thế giới do **server nắm quyền quyết định** và chạy liên tục, kể cả khi không có người chơi nào ở gần hay đang online. Đề xuất vận hành theo bốn lớp sau **(tạm)**.

**1. Đồng hồ thế giới**
Một đồng hồ chung (`worldTime`) chạy liên tục theo thời gian thật. Mọi thứ phụ thuộc thời gian đọc từ đồng hồ này: ngày đêm, mùa, thời tiết, lịch trình NPC, tuyến phương tiện. Những thứ có quỹ đạo có thể tính thẳng từ đồng hồ (như đảo Nghịch Thiên đang tính theo thời gian thế giới) nên không tốn tài nguyên mô phỏng.

**2. Ba cấp mô phỏng, theo độ gần người chơi**

| Cấp | Phạm vi | Cách chạy | Tần suất |
| --- | --- | --- | --- |
| Chi tiết | Quanh người chơi | Từng nhân vật di chuyển, đánh nhau, nói chuyện thật | Mỗi khung hình chủ động (vài chục lần mỗi giây) |
| Khu vực | Cả vùng không có người chơi | NPC quan trọng đi theo lộ trình thô, xung đột giải bằng thống kê | Vài giây đến vài phút |
| Chiến lược | Phe, vương quốc, kinh tế, chiến tranh | Mục tiêu phe, nguồn lực, quan hệ giữa phe, quyết định tiếp quản hay phá hủy | Theo giờ hoặc theo ngày |

Khi có người chơi đến gần, vùng đó chuyển từ cấp khu vực lên cấp chi tiết, từ trạng thái đã lưu. Khi họ đi, trạng thái lại được lưu và hạ cấp.

**3. Bộ điều phối sự kiện**
Chạy ở cấp chiến lược. Nó đọc trạng thái phe và vùng, sinh ra xung đột hợp lý (xem mục Thế giới sống), giữ nhịp và tránh quá nhiều biến cố cùng lúc. Nhờ ba cấp, bộ điều phối quyết định, còn cấp chi tiết chỉ thể hiện.

**4. Lưu trạng thái và lịch sử**
- **Trạng thái hiện tại** của thế giới (NPC, vùng, phe, tài sản người chơi) lưu bền, để server khởi động lại vẫn tiếp tục.
- **Nhật ký sự kiện** ghi lại mọi điều đã xảy ra, giữ vĩnh viễn. Nhật ký dùng cho lịch sử thế giới, tin đồn, và truy vết lỗi.
- Server là nguồn duy nhất của kết quả (kể cả đòn đánh, theo Chương 4). Máy người chơi chỉ gửi thao tác và hiển thị.

**Việc kỹ thuật cần quyết sau**
- Mô hình server: một tiến trình mỗi khu, kèm một dịch vụ giữ trạng thái chung của thế giới, hay cách khác.
- Cách chuyển người chơi và NPC giữa các khu mà trạng thái không bị trùng hoặc mất.
- Dung lượng khi lịch sử giữ vĩnh viễn.
- Dữ liệu dùng chung giữa client và server vẫn giữ phần thuần trong `packages/shared/src` (không phụ thuộc đồ họa), như prototype hiện tại.

### Câu hỏi còn ngỏ (Chương 2)

Chưa thiết kế và cần làm tiếp:

- [ ] Giới hạn kỹ thuật số người mỗi khu (sau khi đo thực tế), cách chuyển giữa các khu và cách người chơi tìm nhau
- [ ] Phiêu lưu cùng nhau: cơ chế nhóm, số người, chia phần thưởng
- [ ] Chiến đấu nhiều người: co-op và PvP trong khu
- [ ] Guild và cộng đồng: tổ chức, lãnh thổ, căn cứ
- [ ] Kinh tế: tiền tệ, chợ, thuế, cách tránh lạm phát
- [ ] Cấp nghề: cách lên cấp và giới hạn
- [ ] Thế giới sống: cách bổ sung NPC quan trọng khi chết
- [ ] Giao thông: giá cuộn dịch chuyển, thu phí đường, lính bảo vệ, cướp đường, lịch tuyến phương tiện
- [ ] Sở hữu và thuê: giá nhà và phương tiện, thuê NPC (lương, từ chối, phản bội), mất tài sản khi vùng bị phá
- [ ] Vận hành: mô hình server, chuyển người giữa các khu, tần suất mô phỏng từng cấp, dung lượng lịch sử
- [ ] Số phận một vùng: điều kiện để thế lực tiếp quản, phá hủy hay rút lui, và chi phí phục dựng
- [ ] Thế giới sống: bộ điều phối sự kiện (nhịp, điều kiện, độ khó) và độ phân cấp mô phỏng NPC
- [ ] Danh vọng phe: thang, phe nào có, ảnh hưởng đến NPC và quest
- [ ] Truy nã và hậu quả khi giết NPC quan trọng: mức phạt, thời gian, cách xóa
- [ ] Cách người chơi biết sự kiện: loại thông tin nào dùng kênh nào
- [ ] Quest cố định: hội mạo hiểm giả, quest phe, quest học chiêu, quest nhóm
- [ ] Mô hình dữ liệu cho NPC, sự kiện, cờ hậu quả (để làm sheet Excel)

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

Hệ chính là thiên phú đã thiết kế ở Chương 1 (nhóm nguyên tố). Người chơi chọn một hệ có sẵn hoặc để hệ thống chọn ngẫu nhiên, và không đổi lại được. Mỗi người chỉ có một hệ chính. Học hệ khác bị giới hạn ở bậc ma pháp 3 và không học đầy đủ bộ ma pháp. Tương tác giữa các hệ không dùng bảng cố định (xem bên dưới).

**Các hệ hiện có:** Hỏa, Thủy, Lôi, Phong, Thổ (năm hệ nguyên tố). Dịch chuyển và năng lượng thuần là ma pháp chung, không thuộc hệ nào.

**Tương tác giữa các hệ:** không có vòng tương sinh tương khắc bắt buộc. Có những khắc chế hiển nhiên theo lẽ tự nhiên, như Thủy khắc Hỏa, và những kết hợp ngẫu nhiên, như Phong làm tăng uy lực của Hỏa. Tương tác nảy sinh từ cách chiêu thức và môi trường va chạm nhau, không từ một bảng cố định.

### Vai trò

Vai trò (ví dụ sát thủ, pháp sư) quyết định lối chơi của nhân vật qua ba thứ:

| Vai trò quyết định | Mô tả |
| --- | --- |
| Kỹ năng đặc trưng | Mỗi vai trò có bộ kỹ năng khởi đầu riêng, không phụ thuộc hệ. Kỹ năng gắn với loại vũ khí cần cầm (xem Chương 1, mục Kỹ năng) |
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

Chiến đấu là hành động thời gian thực, góc nhìn thứ ba, lấy Wuthering Waves làm tham khảo về nhịp độ và cảm giác ra đòn (không sao chép cơ chế, hiệu ứng hay hoạt ảnh), có thêm cách điều khiển trực tiếp kiểu Free Fire và Action Taimanin (di chuyển WASD, thao tác bằng chuột và phím chiêu). Chương này định nghĩa cách một người chơi ra đòn, né, niệm chiêu và chịu đòn, dựa trên cơ chế sức mạnh ở Chương 1.

Các giá trị đánh dấu **(tạm)** chỉ để chạy prototype và sẽ chỉnh khi thử.

### Điều khiển

| Phím | Chức năng |
| --- | --- |
| W A S D | Di chuyển |
| Phím cách | Nhảy |
| Chuột trái (bấm) | Đánh thường, nối thành chuỗi đòn |
| Chuột trái (giữ) | Đòn nặng, chính là đòn bọc ma pháp (xem mục "Đòn nặng") |
| Chuột giữa | Khóa hoặc bỏ khóa mục tiêu **(tạm)** (xem mục "Khóa mục tiêu") |
| Chuột phải | Né |
| Q E R T F (mở rộng: G V) (bấm) | Tung chiêu tức thời (**mặc định 5 ô chiêu**, hỗ trợ 7 ô qua cấu hình; mỗi ô chứa một kỹ năng hoặc một ma pháp) |
| Q E R T F (mở rộng: G V) (giữ) | Niệm chiêu có cách kích hoạt niệm chú, đủ thời gian rồi thả ra để phóng; bấm-thả nhanh là hủy (xem mục "Niệm chú và ngắt niệm") |
| Phím chỉnh bậc (khi đang niệm) | Tăng hoặc giảm bậc ma pháp; một ô nhỏ hiện lên để chọn bậc. Phím cụ thể chưa chốt (tạm: lăn chuột) |
| 1 2 | Đổi vũ khí (mang tối đa 2 vũ khí) |
| 3 4 | Dùng vật phẩm (như thuốc hồi máu) |

### Đòn đánh thường

- Đánh thường là chuỗi đòn nối nhau, không tốn ma năng, hình dạng tùy vũ khí đang cầm (Đấu sĩ dùng găng hoặc nắm đấm, Kiếm sĩ dùng kiếm, chi tiết ở chương vũ khí sau).
- Đòn đánh thường gây khựng nhẹ lên đối thủ (xem mục "Phản ứng khi trúng đòn").
- Đổi vũ khí bằng phím 1 2 cũng đổi chuỗi đòn đánh thường.

### Đòn nặng

- Giữ chuột trái để ra **đòn nặng**. Đòn nặng chính là **đòn bọc ma pháp**: ma pháp được bọc vào đòn đánh để tăng sát thương (xem Chương 1, mục "Kỹ năng và ma pháp").
- Chưa chốt: bọc ma pháp nào (ma pháp đang chọn ở ô chiêu hay chọn riêng), chi phí (ma năng hoặc thể lực), thời gian giữ, cách tính sát thương cộng thêm và việc có chọn bậc hay không.

### Khóa mục tiêu

- Người chơi có thể **khóa mục tiêu** để camera và đòn đánh bám theo đối thủ. Phím chưa chốt, tạm dùng chuột giữa.
- Ma pháp dạng đạn đã có cách ngắm tự khóa mục tiêu trong tầm nhìn (kể cả mục tiêu ở xa hoặc cao hơn, thấp hơn). Khóa mục tiêu cho cận chiến sẽ dùng chung cơ chế này.

### Né và thể lực

- Né tốn **thể lực**. Thể lực cũng bị trừ khi lướt hoặc chạy nhanh, và hồi nhanh khi không dùng.
- Né giúp tránh đòn đang đến. Hiện chỉ có né, **không có hiệu ứng thêm** sau khi né (không thưởng, không mở kỹ năng đặc biệt). Khoảng thời gian không nhận sát thương khi né sẽ chỉnh khi thử **(tạm)**.
- Khi hết thể lực thì không né được.
- **Đã chốt: né không có phần thưởng.** Né giúp tránh đòn chứ không mở đòn phản công hay hiệu ứng nào thêm.
- **Đỡ đòn (parry)** sẽ có nhưng tạm chưa thiết kế (xem mục câu hỏi còn ngỏ).

### Niệm chú và ngắt niệm

- Chiêu có cách kích hoạt **niệm chú**: giữ phím chiêu (mặc định Q E R T F; mở rộng 7 ô thêm G V) để niệm, đủ thời gian niệm rồi thả ra để phóng. **Đã chốt:** bấm-thả nhanh phép niệm chú (thả trước khi đủ thời gian niệm) thì **hủy niệm**, không phóng và không mất ma năng. Chiêu **tức thời** thì phóng ngay khi bấm.
- Niệm chú bị **ngắt** khi người niệm bị **trúng đòn** hoặc bị **choáng**. Chiêu bị ngắt không phóng ra.
- **Ma năng chỉ tốn sau khi chiêu được tung ra.** Chiêu bị ngắt hoặc bị hủy giữa chừng thì không mất ma năng.
- Khi đang niệm, người niệm chịu **ràng buộc**: giảm tốc độ di chuyển hoặc bắt buộc đứng yên, tùy chiêu. Mức ràng buộc cụ thể sẽ chỉnh khi thử **(tạm)**.
- **Chọn bậc khi niệm:** với ma pháp có dải bậc, người chơi dùng phím chỉnh bậc trong lúc niệm, một ô nhỏ hiện lên để chọn bậc. Bậc càng cao niệm càng lâu **(tạm)**. Ma năng tính theo bậc đã chọn lúc tung. Với phép tức thời có dải bậc, bấm dùng bậc mặc định **(tạm: bậc thấp nhất của phép / đã học)**; với phép niệm chú, bấm-thả nhanh là **hủy niệm** (không phóng, không mất ma năng).
- Kỹ năng có thể bị ngắt (như Song Bá Kiếm Trảm) cũng theo cùng quy tắc ngắt niệm ở trên.
- Đây là đánh đổi thật của chiêu bậc cao ở Chương 1: niệm lâu thì dễ bị ngắt, và là chỗ để đồng đội bảo vệ hoặc đối thủ tự tìm cách phản công. Cái giá khi bị ngắt là mất thời gian và nhịp độ, không mất ma năng. Ràng buộc khi niệm cũng khiến việc niệm thử liên tục không phải là miễn phí.

### Phản ứng khi trúng đòn

Mức phản ứng tăng dần theo sức mạnh của đòn trúng. Hướng thiết kế là càng giống thực tế càng tốt (đòn nặng đẩy lùi theo hướng đánh, người nhẹ bay xa hơn người nặng).

| Mức | Khi nào xảy ra | Kết quả |
| --- | --- | --- |
| Khựng | Đòn cơ bản | Dừng ngắn, ngắt niệm |
| Choáng | Đòn gây choáng hoặc bị bắt chiêu đặc biệt | Mất điều khiển trong thời gian ngắn, ngắt niệm |
| Đánh bay | Đòn mạnh hơn (chiêu bậc cao, đòn nặng) | Văng ra xa, nằm xuống, mất điều khiển rồi mới đứng dậy |

Quái không có thanh choáng riêng. Choáng và bất động do **kỹ năng hoặc ma pháp** gây ra.

Thời gian và khoảng cách cụ thể sẽ chỉnh khi có prototype **(tạm)**.

### Di chuyển

Ngoài đi bộ, chạy và nhảy, nhân vật có các cách di chuyển sau:

| Cách | Mô tả |
| --- | --- |
| Nhảy | Có sẵn |
| Lướt | Liệng xuống từ trên cao (cần xác nhận cách hiểu "lướt", xem câu hỏi còn ngỏ) |
| Leo tường | Leo lên các bề mặt thẳng đứng như vách đá, tường |
| Bơi | Di chuyển trong nước |
| Bay | Chỉ chủng tộc có khả năng bay |

- Phím bấm, mức tiêu hao thể lực và giới hạn của từng cách chưa chốt.
- Chủng tộc có thể bay và chủng tộc có thể lặn: chiến đấu trên không và dưới nước **bàn sau**.

### Ô chiêu và vật phẩm

- **Ô chiêu** là các ô gắn sẵn trên phím **mặc định 5 ô (`Q E R T F`)** và hỗ trợ mở rộng **7 ô (`Q E R T F G V`)** qua cấu hình. Mỗi ô chứa một chiêu (kỹ năng hoặc ma pháp) để dùng trong trận.
- Người chơi có thể học nhiều chiêu hơn thế, cất trong một danh sách chiêu, rồi chọn 7 chiêu để gắn vào ô. Giai đoạn đầu đây là các chiêu có sẵn; về sau thêm chiêu tự tạo, giới hạn bởi quỹ Điểm Kết Tinh (xem Chương 1).
- Khi có chiêu tự tạo, ô chiêu tách khỏi quỹ điểm: quỹ giới hạn mức mạnh của chiêu được tạo, ô chiêu giới hạn số chiêu mang đi.
- Không tách một phím thành "bấm = kỹ năng, giữ = ma pháp", vì giữ phím đã dành cho niệm chú và dễ bấm nhầm khi giao tranh. Nếu 7 ô vẫn không đủ, cân nhắc thêm hàng ô thứ hai đổi bằng một phím giữ **(chưa chốt)**.
- Đổi chiêu trên ô chiêu chỉ làm được ngoài trận. Đang đánh PvP thì khóa.
- Phím 1 2 dùng để đổi giữa hai vũ khí đang mang, phím 3 4 dùng cho vật phẩm (như thuốc hồi máu).

### Thông tin về đối thủ

Hướng thiết kế là gần thế giới thực nhất (như Sword Art Online, Shangri-La Frontier hay Yggdrasil): người chơi không biết chắc sức mạnh của đối thủ.

- Hiển thị **cấp độ** của người chơi khác, nhưng không hiển thị chỉ số chi tiết hay danh sách chiêu. Cấp độ chỉ là gợi ý: sức mạnh thật còn tùy trang bị, hệ, chiêu và cách chiến đấu, nên người chơi vẫn phải đoán qua trang bị, chủng tộc, cách chiến đấu và những chiêu họ tung ra.
- Chiêu thức vẫn có hình ảnh và âm thanh tự nhiên theo dạng thức và tính chất của nó, như một hiện tượng thật trong thế giới.
- Ngoài cấp độ, các thông tin khác hiển thị trên giao diện (tên, thanh máu của đối thủ...) chưa chốt.

### Sát thương

Công thức sơ bộ **(tạm)**, **DEF giảm sát thương theo số, không theo %**:

```latex
\text{ST trước giáp} = \text{Sát thương gốc} \times (1 + \sum \text{Bổ trợ}) \times \text{Hệ số hệ}
```

```latex
\text{DEF hiệu dụng} = \text{DEF mục tiêu} \times (1 - \text{Xuyên giáp})
```

```latex
\text{Sát thương nhận} = \max\left(\text{ST trước giáp} - \text{DEF hiệu dụng},\ 0\right)
```

- **Sát thương gốc** đến từ chiêu (hoặc đánh thường) và chỉ số của nhân vật. Mỗi lần gây sát thương (mỗi nhát của kỹ năng nhiều đòn) tính DEF riêng.
- **Hệ số hệ** áp dụng khi hệ của chiêu khắc chế hoặc cộng hưởng với mục tiêu hoặc môi trường (xem Chương 3, mục Hệ).
- **DEF** đến từ đường cong theo cấp, cây thuộc tính và trang bị. **DEF của quái được bật**, nên xuyên giáp có tác dụng khi đánh quái.
- **Xuyên giáp** là phần trăm DEF của mục tiêu bị bỏ qua **(tạm)**.
- **Không có sàn sát thương.** DEF hiệu dụng lớn hơn hoặc bằng sát thương trước giáp thì đòn bị chặn hoàn toàn (0 sát thương). Đây là chủ ý: người chơi phải tăng xuyên giáp, tăng sát thương hoặc đổi lối đánh (ví dụ sát thương theo thời gian). **Đã chốt hành vi đòn bị chặn (`blocked`):** không gây khựng, không đẩy lùi, không ngắt niệm, không áp hiệu ứng kèm theo (như Bỏng, Độc, Chảy máu...); phía client hiện chữ **"Chặn"**.
- Sát thương theo thời gian (bỏng, độc...) bỏ qua DEF **(tạm)**.
- Hiệu ứng giảm sát thương theo % (khiên, buff), nếu có, nhân thêm sau cùng **(tạm)**.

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
- [ ] Đỡ đòn (parry) sẽ có nhưng chưa thiết kế: cách kích hoạt, dấu hiệu báo trước trên quái, kết quả. Né đã chốt là không có phần thưởng. Hiện tạm chỉ có né, nên ví dụ "vừa né xong" ở chiêu không tốn ma năng (Chương 1) chưa áp dụng.
- [ ] Phím chỉnh bậc là phím nào (lăn chuột có đụng chạm với zoom camera không), và phép tức thời có dải bậc dùng bậc mặc định nào (thấp nhất hay bậc dùng lần trước)? *(Đã chốt: bấm-thả nhanh phép niệm chú là hủy.)*
- [ ] Có cần bật mặc định 7 ô hay thêm hàng ô thứ hai sau này không? *(Đã chốt: mặc định 5 ô `Q E R T F`, hỗ trợ mở rộng 7 ô `G V` qua cấu hình.)*
- [x] Giữ chuột trái: đã chốt là đòn nặng, chính là đòn bọc ma pháp (chi tiết xem mục "Đòn nặng").
- [ ] Công thức sát thương chính thức: cách tính xuyên giáp, hệ số hệ, DEF của quái theo cấp. *(Đã chốt: đòn bị chặn không khựng, không đẩy lùi, không ngắt niệm, không áp hiệu ứng kèm theo, hiện chữ "Chặn".)*
- [ ] Giao hữu: máu và ma năng có được hồi lại sau trận không?
- [ ] PvP tự do: "trận kết thúc" (để ma năng bắt đầu hồi lại) được tính thế nào khi không có điểm bắt đầu và kết thúc rõ ràng?
- [ ] Thời gian khựng, choáng, đánh bay, và cách tính khoảng cách đánh bay theo vóc dáng chủng tộc.
- [ ] Chi tiết vũ khí: Đấu sĩ và Kiếm sĩ dùng loại vũ khí nào, chuỗi đòn ra sao.
- [ ] Truy nã: tính theo tiêu chí nào (số lần giết, số đồ cướp...), hậu quả ra sao và cách gỡ truy nã.
- [ ] Ngoài cấp độ, thông tin nào khác hiển thị về đối thủ (tên, thanh máu...)?
- [ ] "Lướt" nghĩa là liệng xuống từ trên cao hay lao nhanh trên mặt đất? GDD hiện dùng chữ "lướt" ở mục Né và thể lực.
- [ ] Phím và mức thể lực cho nhảy, lướt, leo tường, bơi, bay; chạy nhanh ngoài chiến đấu có tốn thể lực không.
- [ ] Chủng tộc nào bay được, chủng tộc nào lặn được, và chiến đấu trên không, dưới nước vận hành thế nào (bàn sau).
- [ ] Phím khóa mục tiêu (tạm chuột giữa) và cách chuyển mục tiêu.
