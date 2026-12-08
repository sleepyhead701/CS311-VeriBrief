# VeriBrief — Bản tin công nghệ cá nhân hóa có kiểm chứng

Repository GitHub công khai: [sleepyhead701/CS311-VeriBrief](https://github.com/sleepyhead701/CS311-VeriBrief).

Clone trên máy khác:

```powershell
git clone https://github.com/sleepyhead701/CS311-VeriBrief.git
cd CS311-VeriBrief
uv sync --frozen --extra dev
uv run veribrief serve
```

Đồ án CS311 theo `../CS311.pdf`. Người đọc chọn hồ sơ; hệ thống thu tin, gộp cùng sự kiện, tìm kiếm lai, xếp hạng, viết bản tin và đối chiếu **từng nhận định với câu trong bài gốc**. Có giao diện Gradio, CLI, SQLite, LangGraph, gán nhãn và bộ đánh giá.

**Chạy được ngay khi chưa có API key.** Chế độ local dùng tóm tắt trích xuất, BM25 + LSA dense và bộ kiểm tra câu nguồn. Dữ liệu demo là các bài **giả lập**, có nhãn rõ. Khi có key, nhập ở tab **Cấu hình API** để dùng LLM/Jev thật. Kiểm chứng nguồn không đồng nghĩa kiểm chứng sự thật của thế giới.

## Chạy nhanh trên Windows

Yêu cầu Python 3.11+ và `uv`. Không cần GPU cho bản mặc định.

```powershell
cd F:\CS311\VeriBrief
python -m pip install uv
.\run.ps1
```

Mở **http://127.0.0.1:7860**. Nếu PowerShell chặn script, dùng trực tiếp:

```powershell
uv sync --frozen --extra dev
uv run veribrief serve
```

Linux/macOS dùng hai lệnh `uv` tương tự. Lần đầu cài thư viện cần Internet; tạo bản tin demo sau khi cài không cần key hay tải trọng số. Gradio mặc định chỉ lắng nghe local, không tạo link công khai.

## Một lượt sử dụng

1. **Bản tin**: chọn hồ sơ, **Nguồn bài** và **Cách xử lý** rồi bấm **Tạo bản tin**. Mặc định **Local — không gọi API**, kể cả khi đã lưu key. Số mục, khoảng ngày, hồ sơ và lựa chọn nâng cao nằm trong phần mở rộng để màn hình điện thoại gọn hơn.
2. Mỗi bài hiển thị tóm tắt ngắn, lý do phù hợp sở thích và nguồn. Mở **Đối chiếu** khi cần xem từng nhận định, câu bằng chứng, URL và số câu. Tin không đủ bằng chứng bị giữ lại; bản nháp chưa đạt không được dùng làm tóm tắt.
3. Trong phần đối chiếu, có thể xem bối cảnh từ các bài cũ. So sánh local là trích đoạn hiện tại/cũ, không tự suy diễn quan hệ nhân quả. Điểm xếp hạng, phương pháp và số liệu chạy được giữ ở **Thực nghiệm**.
4. Xuất **HTML / Markdown / JSON**, hoặc lưu phản hồi 1–5 sao. HTML mở độc lập và in được.
5. **Kho bài & nguồn**: chọn nguồn và thu bài thật. Sau đó chọn **Tin thật đã thu** ở tab Bản tin. Nguồn bài và cách xử lý là hai lựa chọn độc lập: tin thật đã thu vẫn chạy Local được; dữ liệu mẫu cũng có thể gửi tới API nếu bạn chủ động chọn API/Tự động và có key.
6. **Thực nghiệm**: xem lịch sử, trace từng bước, usage và kết quả kiểm tra demo. **Gán nhãn** dành cho hai người chấm độc lập.

Ảnh giao diện: [desktop](artifacts/checks/ui-refinement-desktop.png), [đọc tin trên điện thoại](artifacts/checks/ui-refinement-mobile.png), [điều khiển trên điện thoại](artifacts/checks/ui-refinement-mobile-controls.png).

## Khi có API key

Ở **Cấu hình API**, nhập key trong ô password, endpoint và tên model; lưu trong phiên, sau đó kiểm tra kết nối. Không gửi key qua chat. Ô nhập được xóa sau khi lưu; key không được lưu vào SQLite, log chạy hay bản tin xuất. Tắt Gradio run history và telemetry. Đóng/khởi động lại phiên có thể phải nhập lại.

- Endpoint mặc định `https://api.openai.com/v1`, model mặc định `gpt-4.1-mini`. Adapter dùng Chat Completions với JSON mode và kiểm tra schema Pydantic.
- Có thể dùng dịch vụ tương thích OpenAI, ví dụ Gemini qua endpoint tương thích hoặc local Ollama `/v1`; tự điền đúng endpoint/model của nhà cung cấp. Với server local cần key giả như `local` nếu server không yêu cầu xác thực. JSON mode phải được model hỗ trợ.
- Key Jev tách biệt. Endpoint TypeSafe mặc định `https://api.typesafe.ai/v1`, model `jev-latest`; lưu **model thực tế** trả về trong usage. Có thể thay alias bằng model phiên bản cố định.
- Nhập giá input/output USD/triệu token nếu muốn tính chi phí. **Chưa có giá/usage thì chi phí là chưa biết**, không tự lấy số trong PDF làm giá hiện tại. Model lớn có giá riêng chưa cấu hình được trong UI nên lần gọi model lớn để chi phí chưa biết.
- UI mặc định **Local — không gọi API**. Khi muốn dùng key, chọn **Dùng API — cần key**; thiếu key sẽ có hướng dẫn tới tab Cấu hình API. **Tự động — có thể gọi API** viết local khi không có LLM key và dùng LLM khi có key; bộ quyết định LLM/Jev được chọn riêng trong Thực nghiệm vẫn cần key tương ứng. Lựa chọn bộ quyết định LLM/Jev hoặc dịch bằng API cần đổi cách xử lý trước. API lỗi không được âm thầm thay bằng demo.
- Có thể copy `.env.example` thành `.env` để lưu cấu hình local lâu dài. `.env` đã được ignore. Không commit hoặc đưa file này vào bản nộp.

## Backend và giới hạn

| Backend | Xếp hạng | Gộp trùng | Kiểm chứng nhận định |
|---|---|---|---|
| Local | BM25 + LSA dense + RRF | So khớp câu đầu/tiêu đề, kiểm tra số | Chỉ chấp nhận câu trùng chính xác với nguồn; heuristic phát hiện số mâu thuẫn, còn lại từ chối |
| LLM | Điểm JSON theo hồ sơ | Quyết định cùng sự kiện | 4 nhãn + con trỏ câu nguồn, kiểm tra schema và citation |
| BGE cross-encoder | `BAAI/bge-reranker-v2-m3` | Similarity + các ràng buộc bảo thủ | **Không hỗ trợ entailment**; dùng LLM hoặc local riêng, được ghi rõ |
| Jev | Score | Noul | Choice; confidence thấp → chưa rõ, sửa/bỏ; câu bằng chứng được truy hồi riêng |

LSA là dense baseline học từ corpus hiện có, **không phải** Sentence Transformer. Để bật embedding huấn luyện sẵn hoặc BGE:

```powershell
uv sync --extra dev --extra models
uv run --extra models veribrief serve
```

Lần chọn model đầu sẽ tải trọng số, có thể lớn và chạy CPU chậm. Không bật `trust_remote_code`. Chỉ cài extra khi cần; bản mặc định không cần Torch. Tên model cấu hình trong `.env.example`. Ngưỡng dedup similarity chưa được hiệu chuẩn trên nhãn thật.

## CLI và tái lập

```powershell
# Sinh và xuất bản tin demo, tuyệt đối không gọi API
uv run veribrief demo

# Thu tin thật và tạo bản trích xuất không cần key
uv run veribrief collect --limit 10 --days 7
uv run veribrief generate --dataset live --mode demo --profile backend-engineer

# Dùng LLM khi đã có cấu hình .env
uv run veribrief generate --dataset live --mode live --backend llm

# Smoke metrics có nhãn GIẢ LẬP; gán nhãn người là luồng riêng
uv run veribrief evaluate
uv run veribrief label-export
uv run veribrief label-import data/exports/annotations/annotations.csv
uv run veribrief evaluate --annotations

# So backend trên CÙNG tập nhãn thật đã được hai người chấm
uv run veribrief compare --backends local,llm,cross_encoder,jev --max-samples 100
uv run veribrief ablate --dataset demo

# Một bộ dữ liệu/SQLite khác: đặt --data-dir trước tên lệnh
uv run veribrief --data-dir artifacts/runtime/another-study demo
```

`data/veribrief.sqlite3` lưu bài, hồ sơ, runs, feedback, task, nhãn và lịch. `data/exports/` lưu bản tin và kết quả. `data/collections/latest.json` ghi số bài, loại nội dung và lỗi từng nguồn. Muốn import dữ liệu: `uv run veribrief import-articles articles.json`, theo schema trong `models.py`; mỗi bài cần URL, title, source, content, thời gian có timezone và loại nội dung. URL được chuẩn hóa, ID tạo từ URL.

Demo giữ nguyên ngày khởi tạo trong SQLite để tái lập; ngày chốt của một run được lưu trong `options.as_of`. Bài tương lai bị loại. Dữ liệu thật và giả lập luôn nằm ở hai tập riêng.

## Chạy theo lịch và Docker

```powershell
uv run veribrief schedule-add --profile llm-student --hours 168 --dataset demo
uv run veribrief worker --once
# Hoặc chạy worker liên tục, Ctrl+C để dừng
uv run veribrief worker
```

Chỉ dùng **một worker local**. Tác vụ tạo bản tin từ kho đã có và ghi file, không tự gửi email; lệnh `collect` có thể được OS Task Scheduler/cron gọi riêng. Tạo lịch không tự đăng ký dịch vụ nền của hệ điều hành.

```powershell
docker compose up --build
```

Compose bind cổng về `127.0.0.1`, lưu dữ liệu bằng named volume. Docker daemon cần đang chạy. Trong môi trường triển khai lần này daemon chưa chạy nên image chưa được build/test; môi trường Python local đã được kiểm tra thực tế. Không đưa dịch vụ ra Internet nếu chưa bổ sung xác thực và giới hạn người dùng.

## Kiểm tra và tài liệu

```powershell
uv run pytest --cov=veribrief --cov-report=term-missing
uv run ruff check src tests
uv build
```

- [Theo dõi tiến độ và kết quả kiểm tra](PROGRESS.md).
- [Kiến trúc và ánh xạ yêu cầu PDF](docs/ARCHITECTURE.md).
- [Quy trình gán nhãn và đánh giá](docs/EVALUATION.md).
- [Kịch bản trình diễn](docs/DEMO.md).
- [Khung báo cáo tiếng Việt](docs/REPORT.md).
- [Tài liệu kỹ thuật và nguồn thu tin](docs/SOURCES.md).

**Phần chưa thể thay người làm:** nhãn độc lập thật, người đọc ngoài nhóm, xác nhận yêu cầu của giảng viên và đo LLM/Jev bằng key thật. Khoảng 300 bài/7 ngày và các ngưỡng trong PDF là mục tiêu kiểm tra, không được mặc định là đã đạt. Bản demo không chứng minh hệ multi-agent tốt hơn một prompt. Bộ local chủ yếu kiểm tra phần mềm và cung cấp baseline để bắt đầu thực nghiệm.
