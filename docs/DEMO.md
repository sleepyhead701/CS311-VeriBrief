# Kịch bản trình diễn 8–10 phút

1. **Bài toán (1 phút):** quá nhiều tin trùng, mỗi người quan tâm khác nhau, tóm tắt có thể sai số/tên. Nêu mục tiêu đo: ranking, dedup, claim faithfulness, chi phí/độ trễ.
2. **Không key (2 phút):** chạy `uv run veribrief serve`, tạo bản tin cho sinh viên LLM. Chỉ rõ badge dữ liệu giả lập và tên bộ local. Đổi sang hồ sơ backend để thấy chọn tin khác.
3. **Bằng chứng (2 phút):** mở một nhận định và quote, URL, số câu. Mở bối cảnh cũ. Chỉ ra kiểm chứng là source consistency, không phải khẳng định nguồn luôn đúng. Mở trace để giải thích graph và số lần sửa.
4. **Artifact (1 phút):** xuất HTML, mở bản độc lập; xem JSON có options, nguồn, usage và model backend. Lưu feedback.
5. **Tin thật (1 phút):** thu nhỏ2–3 bài từ nguồn đã kiểm tra trước. Chọn kho thật + local để chạy không key. Phân biệt abstract/release notes/toàn văn. Không thu nhiều ngay trên sân khấu.
6. **Thực nghiệm (2 phút):** chỉ task gán nhãn không hiện dự đoán; hai người chấm riêng. Mở smoke result và nói rõ không phải kết quả nghiên cứu. Trình bày cách compare trên cùng tập nhãn và những số liệu nhóm còn phải đo.
7. **Có key (tùy chọn):** nhập ở Cấu hình API, probe, tạo một mục live. Không chiếu key lên slide hoặc lưu screenshot có key. Nếu mạng/API lỗi, trình diễn record live đã lưu trước và nói đúng thời điểm chạy.

Trước buổi demo: kiểm tra cổng, môi trường đã cài, corpus đã nạp; giữ một bản HTML đã xuất. Không cần Internet cho phần demo giả lập. `PROGRESS.md` là nhật ký kỹ thuật, không dùng số liệu test thay cho nhãn nghiên cứu.
