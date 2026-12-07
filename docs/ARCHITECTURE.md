# Kiến trúc và đối chiếu CS311.pdf

Ứng dụng tách ingestion, retrieval, quyết định, sinh nội dung, kiểm chứng, persistence và giao diện. Mỗi module có hợp đồng Pydantic. SQLite dùng WAL và connection riêng cho mỗi thao tác để các callback Gradio không dùng chung connection sai thread.

```mermaid
flowchart TD
    Feed[RSS / Hacker News / GitHub / arXiv] --> Ingest[Adapter + thời gian + provenance]
    Ingest --> DB[(SQLite)]
    Profile[Hồ sơ + khoảng thời gian] --> Load[Lọc dataset, ngày, exclusions]
    DB --> Load
    Load --> Retrieve[Sentence chunks / BM25 + dense / RRF]
    Retrieve --> Dedupe[Candidate cosine + complete-link event groups]
    Dedupe --> Rank[Decision backend reranking]
    Rank --> Archive[Truy hồi bài trước cửa sổ thời gian]
    Archive --> Writer[Writer]
    Writer --> Extract[Atomic claim extractor]
    Extract --> Verify[Verifier + kiểm tra con trỏ câu]
    Verify -->|Cần sửa, còn ngân sách| Editor[Editor, tối đa hai vòng]
    Editor --> Verify
    Verify -->|Đủ bằng chứng hoặc hết vòng| Publish[Giữ supported + citation hợp lệ]
    Publish --> Export[Gradio / HTML / MD / JSON]
    DB --> Eval[Hai người gán nhãn / metrics / ablation]
```

## Các thành phần

| Thành phần | File | Trách nhiệm |
|---|---|---|
| Schema | `models.py` | Article, Profile, Claim, Evidence, DigestItem, RunOptions, DigestRun |
| SQLite | `storage.py` | Lưu/idempotency, profile, run, task, annotation, lịch |
| Ingestion | `ingestion.py`, `config/sources.yaml` | URL public, kiểm tra redirect, giới hạn byte/timeout, robots, RSS/API |
| Retrieval | `retrieval.py` | Chia đoạn theo câu có overlap, BM25, randomized LSA hoặc Sentence Transformers, RRF |
| Providers | `providers.py` | HTTP bounded retry, JSON schema, usage, model thực tế, lỗi không lộ key |
| Decisions | `decisions.py` | Interface ranking/dedup/verifier; BGE không làm NLI |
| Workflow | `pipeline.py` | Graph, hai vòng sửa, lưu trace sau mỗi node, xuất chỉ claims qua guardrail |
| Evaluation | `evaluation.py`, `experiments.py` | Metric, kappa, bootstrap, so backend cùng tập, ablation |
| Facade | `service.py` | API nội bộ dùng chung UI/CLI |
| UI / CLI | `ui.py`, `cli.py` | Các luồng người dùng và lệnh tái lập |

## Ánh xạ yêu cầu

| Yêu cầu trong CS311.pdf | Cài đặt | Kiểm tra / giới hạn |
|---|---|---|
| Thu nhiều nguồn, SQLite, lọc ngày bằng code | 7 cấu hình nguồn, 4 loại adapter; UTC | Đã gọi các nguồn thật; không suy ngày bị thiếu thành ngày hiện tại |
| Gộp cùng sự kiện bằng embedding + lớp quyết định | Dense candidate filter + complete-link + backend | Không dùng union-find làm lan A–B–C; ngưỡng baseline cần tune trên dev set |
| BM25 + dense, top50 → top10 | CorpusIndex + RRF, candidate_k/top_k cấu hình | LSA offline ghi rõ tên; pretrained adapter tùy chọn |
| Bối cảnh từ bài cũ | Kho trước cutoff, retrieval riêng | Không lấy bài tương lai; local hiển thị cặp quote, không bịa “xu hướng” |
| Writer/extractor/verifier/editor qua LangGraph | Node chức năng riêng, schema, vòng sửa có điều kiện | Cùng model có thể đóng nhiều vai; không giả định độc lập thống kê giữa agents |
| Hai vòng kiểm chứng | Hai lần sửa, mỗi sửa được kiểm chứng lại | Có thể có 3 lần chấm: ban đầu và sau mỗi lần sửa; tối đa 2 lần sửa |
| Routing model | Bài >7000 ký tự dùng model lớn khi bật | Chỉ có ý nghĩa ở live; chi phí model lớn không tự lấy giá model nhỏ |
| Dịch sau kiểm chứng | Dịch chỉ sau finalize supported | Bản dịch phụ, chưa có kiểm tra song ngữ độc lập; giữ bản Anh làm tham chiếu |
| Gradio + hồ sơ + link + feedback | 5 tab, export và feedback SQLite | Key trong State; launch local, share/history/telemetry tắt |
| So 3 backend | Adapter LLM/BGE/Jev + local baseline; CLI compare | BGE bỏ qua task entailment đúng khả năng; thiếu key hoặc nhãn báo pending/skipped |
| Metrics và ablation | nDCG/P@10, F1, kappa, bootstrap, 6 biến thể graph | Cần nhãn người để kết luận nghiên cứu; no-routing/single-agent local không chứng minh tác động LLM |

## Hợp đồng bằng chứng và ranh giới tin cậy

Evidence gồm article_id, sentence_id (đếm từ 0), quote nguyên văn và URL. Guardrail kiểm tra ID tồn tại trong corpus của run, đúng URL, index hợp lệ, quote đúng câu và không có mẫu instruction đáng ngờ. Chỉ giữ claim có verdict supported và evidence hợp lệ. Văn bản writer trước kiểm chứng không được xuất làm summary cuối.

Điều này chặn citation giả và nhận định bị đánh trượt; **không chứng minh** model judge luôn đúng hoặc nguồn báo chí đúng. LLM/Jev có thể gán sai supported cho một quote hợp lệ. Jev chỉ chọn quan hệ; quote được retriever chọn, nên trace ghi rõ điều này. Local chỉ chấp nhận trích xuất nguyên câu, rất bảo thủ với paraphrase.

Mẫu injection được lọc và prompt phân biệt tài liệu/chỉ dẫn; đây là lớp phòng thủ, không phải bảo đảm chống mọi prompt injection. Chỉ truy cập HTTP(S) public, chặn địa chỉ riêng và kiểm tra redirect. SafeFetcher chưa pin địa chỉ IP ở transport nên chưa chống hoàn toàn DNS rebinding. Không triển khai công khai như một URL fetcher tùy ý.

Ngân sách: candidate tối đa200, top tối đa20, dedup tối đa80 lần so cặp, API tối đa120 attempts mặc định/session, retry tối đa3, graph recursion limit25, timeout15s khi thu tin và60s cho API. Trace, options, timestamps, phiên bản model, quyết định và usage được lưu. Nội dung bí mật cấu hình không vào run; không log headers.

SQLite phù hợp phạm vi một nhóm và một local worker. Lịch chưa có distributed lock; chưa có đăng nhập nhiều tenant, SMTP, queue phân tán hay ACL từng người. Những phần đó cần thêm khi đưa lên dịch vụ công khai, không phải điều kiện chạy demo local.
