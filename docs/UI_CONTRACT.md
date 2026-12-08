# Hợp đồng giao diện và service

`from veribrief.service import Workbench`; `workbench = Workbench(data_dir=None)`.

Mọi method trả dict/list JSON-serializable; lỗi đầu vào phát sinh ValueError/RuntimeError, UI hiển thị thông báo đã được service làm sạch. Không hiển thị traceback hoặc key. `credentials` chỉ đi vào lệnh generate/probe, không lưu vào database.

| Method | Đầu vào | Đầu ra |
|---|---|---|
| dashboard() | — | article_count, demo_count, live_count, run_count, latest_run_id |
| profiles() | — | list: id, name, interests (list), excluded_topics (list), description |
| save_profile(name, interests, excluded_topics="", profile_id="") | interests và excluded_topics là chuỗi phân cách bằng dấu phẩy hoặc xuống dòng | profile dict |
| seed_demo() | — | inserted, total, message |
| articles(dataset="demo", query="", limit=200) | dataset: demo/live | list Article: id, url, title, source, published_at, content, content_kind, is_demo |
| sources() | — | list: id, name, kind, url, notes |
| collect(source_ids, limit_per_source=10, days=7) | list source IDs | inserted, sources (list: source, fetched, inserted, errors), message |
| generate(profile_id, options, credentials=None) | RunOptions dict ở dưới; credentials dict ở dưới | DigestRun dict |
| runs() | — | list: run_id, created_at, profile_name, dataset, backend, status |
| get_run(run_id) | — | DigestRun dict |
| export(run_id) | — | html, markdown, json (absolute paths) |
| feedback(run_id, rating, comment) | rating: 1..5 | message |
| annotation_tasks(kind="relevance", limit=50) | kind: relevance/dedup/claims | list: task_id, kind, payload (dict), labels (list) |
| save_annotation(task_id, annotator, label, notes="") | tên người chấm và nhãn | message |
| export_annotations() | — | tasks, annotations (absolute CSV paths) |
| evaluate_demo() | — | dict kết quả smoke benchmark, có cảnh báo synthetic |
| evaluate_annotations() | — | dict độ đồng thuận và metric trên nhãn người khi đủ dữ liệu |
| probe(credentials) | — | dict trạng thái LLM/Jev, không chứa key |

RunOptions:
```
dataset="demo"|"live", mode="auto"|"demo"|"live", backend="auto"|"local"|"llm"|"cross_encoder"|"jev",
embedding="lsa"|"sentence_transformer", top_k=10, candidate_k=50, days=7,
deduplicate=True, history=True, verify=True, routing=True, multi_agent=True, translate=False, max_rounds=2
```

Credentials (chuỗi key trống dùng .env nếu có): llm_api_key, llm_base_url, llm_model, llm_large_model, llm_input_price, llm_output_price, jev_api_key, jev_base_url, jev_model, jev_input_price. Giá là float hoặc None; chưa cấu hình giá phải hiện "chưa biết", không tự ghi 0 USD.

DigestRun: run_id, created_at, profile, options, status, mode, backend, verification_backend, items, trace, usage, decisions, metrics, warnings, error.

Item: id, title, article_ids, url, source, published_at, content_kind, rank_score, ranking_reason, summary, initial_claims, claims, background (list: id,title,url,published_at,excerpt), what_changed, translation, status.

Claim: id, text, verdict (supported/contradicted/not_mentioned/unclear), confidence, reason, evidence (list: article_id,sentence_id,quote,url), verifier.

Trace: stage, status, message, duration_ms, timestamp. Usage: stage, provider, model, input_tokens, output_tokens, cost_usd, duration_ms, cached.

Metrics dự kiến: input_articles, candidates, duplicate_count, item_count, initial_claim_count, published_claim_count, rejected_claim_count, supported_claim_count, unsupported_rate_before, unsupported_rate_after, duration_ms, cost_usd (nullable), cost_known, input_tokens, output_tokens, api_calls. Tỷ lệ unsupported là bộ verifier nhận định, không phải human ground truth.

UI module chỉ định nghĩa `build_app(workbench=None) -> gr.Blocks` và `launch(data_dir=None, host="127.0.0.1", port=7860)`; không khởi tạo server khi import. Dùng Gradio 6: theme và css ở launch nếu phiên bản yêu cầu. Không gọi mạng, tải model, thu tin hay dùng key khi khởi động. Có thể seed demo và tạo run offline ban đầu để preview có nội dung; gọi service trong build_app nếu kho chưa có demo. UI phải cho xem mọi nguồn/câu bằng chứng, không chỉ badge xanh.

## Luồng đọc và lựa chọn xử lý

- `reader.py` cung cấp nhãn tiếng Việt, hướng dẫn lựa chọn và thông báo lỗi đã rút gọn. Thông tin gốc của run vẫn được lưu để xem ở Thực nghiệm/JSON.
- Nguồn bài (`dataset`) độc lập với cách xử lý (`mode`). UI khởi tạo cách xử lý `demo` (Local) dù đã có key; hồ sơ và nguồn bài ban đầu khớp với bản tin đang hiển thị.
- Trước khi gọi `Workbench.generate`, UI dùng `validate_reader_selection`: Local không đi cùng bộ quyết định `llm`/`jev` hoặc dịch qua API. Đây là ràng buộc cho lựa chọn trong UI; hợp đồng service/CLI và các phép so backend có chủ đích không đổi. Sentence Transformers/BGE vẫn có thể tải trọng số khi được chủ động chọn.
- Tóm tắt khi bật kiểm chứng chỉ lấy nhận định `supported` có bằng chứng trong run hoàn thành; không dùng bản nháp để lấp chỗ trống. Bỏ kiểm chứng phải có nhãn rõ. Đối chiếu từng câu và bối cảnh cũ nằm trong phần mở rộng đóng mặc định.
- Bản tin tập trung vào nội dung, lý do phù hợp và nguồn; Thực nghiệm giữ điểm xếp hạng, backend, token, chi phí và trace.
