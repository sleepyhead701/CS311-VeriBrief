# Gán nhãn và đánh giá có thể tái lập

Các kết quả demo do fixture tạo ra chỉ là **smoke test**, không phải thực nghiệm về chất lượng tin thật. Đặc biệt, local chép câu nguồn nên tỷ lệ tự chấm supported cao là điều hiển nhiên. Không dùng con số này để khẳng định giảm hallucination của LLM.

## Chuẩn bị tập nhãn

1. Thu bài thật, kiểm tra toàn văn/abstract/release notes, lưu snapshot ngày và nguồn. Với mục tiêu 300 bài/7 ngày, chỉ đếm đúng định nghĩa nội dung đã chốt, không gộp abstract thành toàn văn.
2. Chốt hai hồ sơ, khoảng150 bài/hồ sơ và hướng dẫn trước khi chấm. Giữ một tập dev để chỉnh prompt/ngưỡng, một tập test giữ nguyên; chia theo **sự kiện**, không chia bài cùng sự kiện sang hai tập.
3. `label-export` tạo tasks.csv và annotations.csv. Tab Gán nhãn cũng đọc các task này. Mỗi người dùng ID riêng; không nhìn nhãn người kia. CSV nhập có cột `task_id,annotator,label,notes`; sao chép task_id từ tasks.csv. Dùng cùng task IDs, không so theo thứ tự dòng.
4. Task relevance có hồ sơ + bài; dedup có hai bài; claims có nhận định và bài gốc. Không đưa dự đoán hệ thống hay nhãn fixture vào payload gán nhãn. 30 claim sửa sai được trộn trong task; không gắn cờ “injected” cho người chấm.
5. Phân xử các bất đồng bằng thảo luận hoặc người thứ ba, lưu lý do. Công cụ hiện tính baseline trên phần hai người cùng nhãn và ghi rõ giới hạn **consensus bias**; không tự coi đó là bộ adjudication đầy đủ.

Task generator tạo tối đa150 relevance/hồ sơ,200 cặp dedup và150 claim đã sinh cộng tối đa30 lỗi số khi đủ nguồn. Nó không tạo đủ150 claim bằng cách bịa thêm nếu kho chưa đủ. Chạy thêm bản tin/hồ sơ và thu bài để đạt mục tiêu. Khi có cả hai kho, generator ưu tiên live; task cũ vẫn giữ để kiểm toán, mọi task có trường dataset.

## Rubric

| Task | Nhãn | Quy tắc |
|---|---|---|
| Liên quan | 0 / 1 / 2 / 3 | 0 không liên quan;1 chỉ chạm chủ đề;2 hữu ích trực tiếp;3 rất phù hợp, đáng vào top10 với hồ sơ |
| Cùng sự kiện | same / different / unclear | Cùng sự kiện cụ thể, không chỉ cùng công ty/sản phẩm. Ra mắt và review tuần sau là different |
| Nhận định | supported | Nguồn ủng hộ **toàn bộ** nội dung, gồm số, thực thể, điều kiện |
| Nhận định | contradicted | Nguồn nêu điều mâu thuẫn rõ ràng; đổi số, đổi thực thể, đảo khẳng định có thể thuộc loại này |
| Nhận định | not_mentioned | Nguồn không cung cấp thông tin cần để xác nhận, không đồng nghĩa thế giới chắc chắn sai |
| Nhận định | unclear | Mơ hồ thật, không đủ chắc để ép vào ba nhãn trên; đưa vào hàng phân xử |

Rubric tóm tắt cho **người đọc ngoài nhóm**, mỗi chiều1–5: trung thực (không thêm/đổi ý), đầy đủ (giữ ý quan trọng phù hợp hồ sơ), súc tích (ngắn, ít trùng, dễ hiểu). So cặp mù, xáo thứ tự và không hiển thị tên phương pháp. Ghi thời gian đọc và nhận xét, không chỉ lấy điểm trung bình. Công cụ chưa tự tuyên bố đã có người đọc ngoài nhóm.

## Công thức và mẫu số

- DCG@k = tổng `(2^relevance - 1) / log2(rank + 1)`, rank bắt đầu1. nDCG chia cho IDCG trên **cùng tập đã gán nhãn**, IDCG0 trả0.
- Precision@10 dùng relevance>=2, **mẫu số luôn10**, kể cả trả dưới10 bài. Không để phương pháp trả ít bài được lợi.
- Dedup báo precision/recall/F1 theo cặp. Báo thêm số positive/negative; F1 phụ thuộc cách lấy cặp nên giữ cùng tập cho mọi phương pháp.
- Claim error detection gộp contradicted/not_mentioned thành lỗi, unclear loại khỏi metric và báo số loại. Báo recall trên lỗi cài sẵn riêng với lỗi tự nhiên.
- Các tỷ lệ before/after trong run là nhãn **bộ verifier**, không phải ground truth. Kết luận giảm nhận định sai phải dựa trên người chấm mù các bản before/after.
- Kappa không trọng số tính trên task IDs cùng được hai người chấm. Trường hợp tất cả cùng một nhãn có expected agreement1 thì trả null, không tự ghi1. Relevance có thứ bậc; có thể bổ sung weighted kappa khi phân tích cuối.
- Khoảng tin cậy95% binary dùng paired nonparametric bootstrap1000 lần, seed311. Giả định các item độc lập thường sai với claims cùng nguồn/sự kiện; báo giới hạn hoặc bổ sung cluster bootstrap theo sự kiện. Chỉ hai hồ sơ không đủ để suy rộng CI xếp hạng đáng tin.

## So backend và ablation

`compare` dùng cùng task IDs và SHA256 dữ liệu, không đưa nhãn vào inference. BGE chỉ chạy ranking/dedup. Jev hoặc LLM thiếu key được đánh dấu skipped. Nếu chưa có nhãn live hai người đồng thuận, trả pending_labels, không thay bằng fixture.

`ablate` chạy full, no_verification, no_archive, single_agent, no_dedup, no_routing. Backend alternatives chạy bằng `compare` và bằng `generate --backend`. Chi phí và latency theo từng run; ghi model/version thực tế, ngày chạy, dataset hash, prompt hiện tại trong mã, phần mềm khóa trong uv.lock. Chạy lặp ít nhất3 lần nếu cần đánh giá biến thiên; đo cold/warm cache riêng. Local LSA và trích xuất không phải proxy cho tác động multi-agent/model routing ở LLM thật.

Baseline trong đề cương “một prompt tóm tắt toàn danh sách” có thể chạy `generate --mode live --no-multi-agent --no-verify --no-history --no-deduplicate`. Bản baseline vẫn phải được gán nhãn mù sau đó. Chưa có key thì chỉ kiểm tra đường chạy bằng mock, không báo kết quả LLM thật.

LLM-as-judge theo đề cương chỉ được dùng sau khi có tối thiểu30 mẫu đối chiếu rubric người và kappa. Hiện ứng dụng chưa bật chấm rubric tự động: không có dữ liệu hiệu chuẩn thì không tạo điểm judge hoặc giả lập “đã đồng thuận”. Muốn mở rộng, thêm task rubric ba chiều, file calibration và cổng kiểm tra kappa trước lệnh chấm hàng loạt.

## Các ngưỡng tuần đầu trong PDF

| Kiểm tra | Đạt theo đề cương | Trạng thái cần thu |
|---|---|---|
| Kho thật | >=300 bài nội dung đầy đủ, >=5 nguồn,7 ngày | Export SQLite/CSV và kiểm tra10 URL ngẫu nhiên |
| Hai người chấm | kappa claim>=0.60, relevance>=0.40 | Nhãn độc lập, hướng dẫn và script |
| Reranker hơn thời gian | >=0.10 nDCG@10 trên tập50 bài | Chạy model thật trên tập cố định; không thay bằng demo |
| Người đọc ngoài nhóm | Chấm mù10 mục | Thực hiện ngoài ứng dụng và ghi rubric |
| Jev | Truy cập và >=70% đồng thuận/30 claim | Key thật, output thô và model version; không truy cập được vẫn giữ đề tài |

Mốc22/11 trong PDF đã qua tại thời điểm xây dựng; dùng ngày chạy thực tế và xác nhận lại deadline với giảng viên. Không tự thay đề tài theo dữ liệu demo.
