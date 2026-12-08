# Nhật ký triển khai VeriBrief — CS311

Nguồn yêu cầu chính: `../CS311.pdf` (8 trang), đối chiếu đề cương 18 trang và bài giảng trong thư mục cha.

Quy ước: `[ ]` chưa làm; `[/]` đang làm; `[x]` đã làm và đã kiểm tra. Không đánh dấu hoàn thành nếu chỉ mới viết code. Mọi số liệu phải ghi rõ dữ liệu demo hay dữ liệu thật.

## Các bước và điều kiện hoàn thành

- [x] 01. Đọc và chốt yêu cầu. Đã đọc đủ 8 trang CS311.pdf; xác nhận cần chạy không có key và cho nhập key khi có.
- [x] 02. Thiết kế kiến trúc, hợp đồng dữ liệu và cấu hình. Đã kiểm tra schema, timezone bắt buộc, khóa API SecretStr; hợp đồng UI tại docs/UI_CONTRACT.md.
- [x] 03. Kho SQLite, hồ sơ người đọc, dữ liệu demo và nhập/xuất. Đã kiểm tra idempotency, persistence, lọc tương lai; xuất HTML/MD/JSON mở được.
- [x] 04. Thu thập RSS, Hacker News, GitHub releases, arXiv. Đã kiểm tra cả7 nguồn thật; test robots, URL/redirect private, loại nội dung và thiếu thời gian.
- [x] 05. BM25 + dense retrieval + RRF, gộp trùng, reranking và truy hồi bài cũ. Test công thức, hai hồ sơ, lịch sử, tương lai, complete-link không gộp dây chuyền; pretrained adapters kiểm tra bằng model stub, chưa tải trọng số lớn.
- [x] 06. Local/LLM/cross-encoder/Jev đã có adapter. Structured output, ID sai, quote giả, giá/usage chưa biết, model version và thiếu key đã qua test HTTP giả lập. BGE không bị dùng làm verifier. Chưa gọi LLM/Jev thật do chưa có key.
- [x] 07. LangGraph writer → claim extractor → verifier → editor (tối đa hai vòng). Đã test số bị đổi, citation giả, prompt injection, writer live trả sai liên tục vẫn bị giữ lại sau đúng hai vòng sửa (HTTP giả lập, không phải API thật).
- [x] 08. Giao diện5 tab, hồ sơ, kho bài, API key, export/feedback, trace và gán nhãn. Browser QA desktop1440/mobile375–390, OS dark; đánh giá lại vòng2 PASS. Enter và trusted mouse tạo run mới; Annotation Load thực sự có POST/SSE200.
- [x] 09. Metrics, bootstrap, kappa, baseline, compare và ablation. Đã test ví dụ tính tay, task ID alignment, không lộ fixture gold trong UI/CSV, pending khi chưa có nhãn thật. CLI evaluate/ablate/compare đã chạy. CI được cấu hình; chưa chạy trên GitHub.
- [x] 10. CLI và lịch local có test export một lần đúng hạn, persistence sau restart. Docker Compose config hợp lệ; Docker image chưa build vì daemon không chạy. Không tự gửi email.
- [x] 11. README, kiến trúc, hướng dẫn nhãn, demo, nguồn và khung báo cáo tiếng Việt đã có. Wheel đã cài vào venv sạch ngoài checkout: đọc đủ7 sources, CSS, generate2 mục và export3 định dạng thành công.
- [x] 12. Kiểm tra tích hợp: 45 tests PASS; Ruff PASS; build wheel/sdist PASS; uv.lock check PASS; UI/design vòng2 PASS. Các phần cần dữ liệu/key/người thật vẫn nằm riêng ở checklist nghiên cứu bên dưới.

## Quyết định đã chốt

- Dự án mới nằm trong `VeriBrief/`; giữ nguyên tài liệu gốc và ví dụ Weather MCP.
- Chạy local, giao diện Gradio, SQLite, điều phối LangGraph. Pipeline nội dung tiếng Anh; giao diện/tài liệu tiếng Việt. Dịch tiếng Việt là tùy chọn sau kiểm chứng.
- Không có API key vẫn chạy trọn luồng bằng corpus giả lập có nhãn rõ và bộ xử lý local. Có key chuyển sang mô hình thật; lỗi API không bị che bằng số liệu demo.
- Demo dùng BM25 + LSA dense, được ghi đúng tên. Có adapter Sentence Transformers để chạy embedding huấn luyện sẵn. BGE chỉ hỗ trợ ranking/dedup; verifier phải dùng backend khác được ghi riêng.
- Không tự gửi email, không công khai website. Bản tin xuất HTML/Markdown/JSON, tác vụ lịch chạy ghi file local.
- Các mục cần người thật (hai người gán nhãn, người đọc ngoài nhóm, quyết định của giảng viên) được chuẩn bị công cụ và đánh dấu chờ dữ liệu, không giả lập đã hoàn thành.

## Nhật ký kiểm tra

| Bước | Kiểm tra | Kết quả |
|---|---|---|
| 01 | Đọc CS311.pdf, 8 trang; đối chiếu phạm vi | Đạt. Người dùng xác nhận chưa có key, cần nhập key khi có. |
| 02–03 | Smoke end-to-end + lưu lại SQLite + xuất 3 định dạng | Đạt: 38 bài giả lập, 10 mục, 30 nhận định, 4 báo cáo trùng được gộp, 0 API calls. |
| 04 | Gọi thật 5 nguồn, giới hạn 3 mục/nguồn, cửa sổ 30 ngày | 14 bài: Hugging Face 3, Python 2, Cloudflare 3, FastAPI releases 3, LangGraph releases 3. 8 full_text và 6 release_notes. Chưa chứng minh mục tiêu 300 bài/7 ngày. |
| 07 | Suite lần đầu | 20 đạt, 1 lỗi phân loại con số. Đã sửa bằng đối chiếu khung câu không chứa số. |
| 04,07 | Suite sau sửa + test chặn URL private, redirect, robots, thiếu ngày, giới hạn hai vòng | 33 tests đạt. Lỗi RSS plain text được phát hiện và đã sửa, không hạ tiêu chuẩn test. |
| 04 | arXiv + Hacker News thật | Thêm1 abstract và1 full_text. Hai link HN lỗi DNS được ghi và bỏ qua đúng cách. Tổng16 bài thật,7 nguồn;9 full_text,6 release_notes,1 abstract trong cửa sổ30 ngày. |
| 05–09 | Suite mở rộng, kiểm tra JSON/key/gold leakage và complete-link | 45 tests PASS; coverage74% tổng thể (không đồng nghĩa74% độ đúng của AI); report XML/JSON ở artifacts/checks. |
| 08 | Kiểm tra trình duyệt vòng1 | Phát hiện màu dark/light trộn, lề mobile70px và gán nhãn khó đọc. Đã sửa token màu, lề16px, navigation tràn có nhãn, rubric và prose16px; gold metadata loại cả backend và CSV. |
| 08 | Kiểm tra lại vòng2 | PASS. Native Enter và trusted mouse tạo run mới qua queue/SSE; Annotation Load trả mẫu và nguồn. Vấn đề tọa độ Orca/Windows DPI1.25 đã được phân biệt khỏi lỗi ứng dụng. |
| 10–11 | uv build; cài wheel vào venv sạch ngoài checkout | PASS: import từ site-packages của venv sạch,7 source configs+CSS được đóng gói, generate và HTML/MD/JSON hoạt động. |
| 12 | Kiểm tra cuối | Ruff PASS;45 tests PASS; uv.lock không lệch; compose config PASS. Sample artifact và package tại artifacts/ và dist/. |

## Việc chưa thể coi là bằng chứng nghiên cứu

- Chưa có nhãn độc lập từ hai người và rubric của người đọc ngoài nhóm.
- Chưa có API key để đo LLM/Jev trực tiếp; adapter đã kiểm tra hợp đồng bằng phản hồi giả lập, ghi rõ giới hạn.
- Không áp dụng tự động mốc 22/11 trong PDF vì đó là kế hoạch cũ; kiểm tra khả thi dùng ngày chạy và dữ liệu thực tế.

## Checklist nghiên cứu sau bàn giao (chưa đánh dấu đạt)

- [ ] Xác nhận deadline và ngôn ngữ đầu ra với giảng viên.
- [ ] Thu và audit đủ300 bài/7 ngày, >=5 nguồn; chốt quyền sử dụng, cách đếm loại nội dung.
- [ ] Hai người chấm đủ2×150 relevance,200 cặp dedup,150 claim và30 lỗi cài; phân xử bất đồng; chia theo sự kiện.
- [ ] Chạy trọng số Sentence Transformer/BGE thật sau khi cài extra models; hiệu chuẩn ngưỡng trên dev set.
- [ ] Nhập key, pin model, chạy LLM/Jev thật; lưu raw output/usage, so backend và ablation trên test set cố định.
- [ ] Nhờ người đọc ngoài nhóm chấm mù rubric trung thực/đầy đủ/súc tích.
- [ ] Chỉ mở rộng LLM-as-judge khi có >=30 mẫu hiệu chuẩn với người; hiện chưa tự sinh điểm judge.
- [ ] Build/test Docker khi daemon sẵn sàng; CI Windows/Linux khi đưa repo lên GitHub.

## Bàn giao GitHub — 2026-12-08

- [x] Xác thực tài khoản `sleepyhead701` bằng đăng nhập GitHub hiện có trên máy.
- [x] Kiểm tra danh sách commit và quét chuỗi giống credential: không phát hiện secret. Không đưa `.env`, `.venv`, SQLite, dữ liệu thu tin thật, log runtime, ZIP bàn giao hay `dist/` vào Git.
- [x] Tạo repository `sleepyhead701/CS311-VeriBrief`; GitHub API xác nhận `isPrivate=true`, `visibility=PRIVATE` trước khi push.
- [x] Khởi tạo nhánh `main`, commit mã nguồn/tài liệu/test/artifact demo và push thành công; thiết lập theo dõi `origin/main`.
- Repository: https://github.com/sleepyhead701/CS311-VeriBrief
- CI đã được cấu hình để tự chạy trên push; kết quả được xem tại tab Actions, không thay cho các mục nghiên cứu còn chờ ở trên.

## Cập nhật Public và lịch sử commit — 2026-12-08

- [x] Chuyển `sleepyhead701/CS311-VeriBrief` sang Public theo yêu cầu; GitHub xác nhận `isPrivate=false`, `visibility=PUBLIC`.
- [x] Tách lại lịch sử hai commit ban đầu thành12 commit theo từng phần: cấu hình/schema; SQLite/demo; ingestion; retrieval; decision backends; LangGraph; evaluation; service/export/schedule; Gradio; CLI/Docker/CI; test suites có sẵn; tài liệu/artifact.
- [x] Push từng commit riêng, theo đúng thứ tự12 lần; đối chiếu remote tip sau mỗi lần. Commit đầu thay lịch sử bằng force-with-lease gắn với SHA cũ đã xác nhận; các commit sau đều fast-forward.
- [x] Giữ bản lịch sử trước khi tách trong nhánh backup chỉ ở máy local. Đồng bộ `main` local với lịch sử mới trên GitHub.
- [x] Không chạy lại test. Các commit mới dùng `[skip ci]` để bỏ qua workflow push theo yêu cầu; commit chứa test chỉ bổ sung lại các file test đã có.
- Sau12 commit thành phần có một commit riêng cập nhật nhật ký bàn giao này.

## Cải thiện luồng đọc bản tin — 2026-12-08

- [x] Tóm tắt gọn, lý do phù hợp hồ sơ, nguồn và phần đối chiếu mở khi cần.
- [x] Đưa chỉ số kỹ thuật vào Thực nghiệm; phân biệt dữ liệu mẫu/tin thật với local/API.
- [x] Điều khiển mobile gọn hơn, cảnh báo/lỗi và hướng dẫn bằng tiếng Việt.
- [x] Kiểm tra tập trung các tương tác vừa đổi; không chạy lại toàn bộ bộ test hoặc benchmark.
- [x] Đánh giá giao diện lại rồi commit/push riêng các phần mã lên repo Public hiện có. Hướng dẫn, ảnh và nhật ký này nằm trong commit tài liệu riêng.
- [x] Bổ sung lớp trình bày tiếng Việt, nhãn nguồn/cách xử lý độc lập và chặn lựa chọn local đi cùng bộ quyết định LLM/Jev hoặc bản dịch cần API.
- [x] Sáu kiểm tra tập trung cho logic mới đạt: chặn gọi API trái lựa chọn local, không hiện draft/claim chưa đạt và không lặp nội dung lỗi API có thể chứa dữ liệu nhạy cảm. Không chạy lại suite45 ca hoặc benchmark cũ.
- [x] Push riêng commit `4de8dad` (lớp trình bày và lựa chọn xử lý); remote tip đã đối chiếu. Phần UI và tài liệu tiếp tục ở các commit sau, giữ `[skip ci]`.
- [x] Callback mới: Local+LLM hoặc Local+bản dịch bị chặn trước `Workbench.generate`; bản nháp thất bại không xuất hiện; bản tin chỉ dùng nhận định cuối cùng; câu nguồn còn trong drawer. Cấu hình UI khi mở có hồ sơ/nguồn khớp bản tin đang tải, nhưng cách xử lý cho lần tiếp theo vẫn là Local.
- [x] Browser thật bằng Orca: lưu key placeholder trong phiên, ô password được xoá, bấm Enter tạo `run_708ad86eb5034462` qua POST/SSE200. Kết quả10 mục, backend local, `api_calls=0`, usage rỗng. Không probe hoặc gọi API với placeholder.
- [x] Browser thiếu key hiện hướng dẫn Cấu hình API/Local; kho tin thật trống hướng dẫn thu bài hoặc tăng khoảng ngày. Mở được drawer ngoài và từng câu bằng Enter; Research còn metrics, trace và bản ghi đầy đủ.
- [x] Đánh giá thiết kế PASS sau khi sửa nhãn chế độ bị cắt bằng điều khiển fullwidth. Desktop1440 và mobile375/390; mobile375 không tràn ngang, control cao488px, nút tạo ở586px và phần bản tin bắt đầu708px. Ảnh và báo cáo riêng tại `artifacts/checks/ui-refinement-*`; báo cáo45 tests cũ được giữ nguyên.
- [x] Push riêng commit UI `3d73f69`, sau commit helper `4de8dad`. Cả hai đều có `[skip ci]`; không viết lại lịch sử Git.
- [x] Nạp mã mới cho server local `http://127.0.0.1:7860`; dữ liệu cũ còn nguyên. Browser390px hiển thị10 mục đã lưu, mặc định Local, đối chiếu đóng, không tràn ngang và không có lỗi console.
