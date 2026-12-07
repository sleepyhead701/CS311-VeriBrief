# Khung báo cáo CS311 — VeriBrief

Đây là khung để nhóm hoàn thiện, không phải một báo cáo giả đã có kết quả người chấm/API thật.

## Tóm tắt

VeriBrief xây dựng bản tin công nghệ cá nhân hóa với kiểm chứng ở mức nhận định. Hệ thống kết hợp ingestion nhiều nguồn, truy hồi lai, gộp cùng sự kiện, lớp quyết định thay được backend và workflow LangGraph. Mỗi nhận định công bố có bằng chứng truy vết về nguồn. Các thực nghiệm chất lượng trên người chấm và mô hình thật: **[CHƯA ĐO]**.

## 1. Bài toán và phạm vi

Người dùng: sinh viên quan tâm LLM/agent và lập trình viên backend. Nội dung pipeline tiếng Anh; giao diện và báo cáo tiếng Việt; dịch là phần phụ sau kiểm chứng. Mô tả nhu cầu bằng quan sát/phỏng vấn của chính nhóm, không dùng một bài đăng mạng như số liệu khảo sát.

Câu hỏi nghiên cứu: với ranking, dedup và entailment, backend nào đạt cân bằng tốt giữa chính xác, chi phí và latency? Cross-encoder không hỗ trợ entailment nên không so ép task này với LLM/Jev.

## 2. Nền tảng môn học

Liên hệ RAG/hybrid retrieval, BM25/dense/RRF, reranking, prompt/structured output, multi-agent workflow, model routing, context/memory, guardrails và evaluation-driven development. Trình bày tại sao một graph có kiểm soát phù hợp hơn agent tự chạy vô hạn trong bài toán này.

## 3. Dữ liệu và nhãn

Điền thời gian thu thật, từng nguồn/điều khoản, số bài theo loại nội dung, sự kiện trùng, cách chia dev/test theo sự kiện, hai hồ sơ và số người chấm. Mô tả quy trình nhãn và bất đồng, Cohen's kappa, lỗi cài sẵn. Không ghi đã có150/200/150+30 mẫu nếu chưa đủ.

## 4. Phương pháp

Dùng sơ đồ trong ARCHITECTURE.md. Nêu schema evidence, đoạn mã lọc thời gian, chunking, top50/top10, interface quyết định và vòng sửa tối đa2. Mô tả prompt và model thực tế; local baseline trích xuất phải được ghi riêng với LLM. Các ngưỡng baseline là giả thuyết cần tune bằng dev set.

## 5. Thực nghiệm

| Phương pháp | nDCG@10 | P@10 | Dedup F1 | Claim-error F1 | Recall lỗi cài | USD/số | Latency |
|---|---|---|---|---|---|---|---|
| Thời gian / BM25 | [CHƯA ĐO] | | không áp dụng | | | | |
| Hybrid + BGE | [CHƯA ĐO] | | [CHƯA ĐO] | không hỗ trợ | không hỗ trợ | | |
| Hybrid + LLM | [CHƯA ĐO] | | [CHƯA ĐO] | [CHƯA ĐO] | | | |
| Hybrid + Jev | [CHƯA ĐO / không truy cập] | | | | | | |

Bảng ablation: bỏ verify/history/dedup; single-agent; bật/tắt routing. Báo CI, số mẫu và giả định độc lập. Trình bày before/after theo người chấm, không chỉ theo verifier tự chấm. Báo fidelity/coverage/conciseness của người đọc ngoài nhóm. Không khẳng định multi-agent tốt hơn nếu chưa kiểm tra.

## 6. Phân tích lỗi

Lỗi retrieval, cùng chủ đề nhưng khác sự kiện, mất caveat trong summary, quote đúng nhưng không entail claim, nhầm số/phiên bản, thiếu ngữ cảnh, abstention quá mạnh và chi phí model routing. Đính kèm case có input/output và ID nguồn.

## 7. Kỹ thuật phần mềm và triển khai

Kiểm tra tự động, đường chạy offline, dependency lock, Dockerfile, Gradio session secret, log lỗi API, ngân sách gọi, giới hạn local. Trích kết quả thật từ PROGRESS.md và artifacts/checks; không ghi Docker đã build khi daemon chưa chạy.

## 8. Hạn chế và kết luận

Local extractive fidelity mang tính cấu trúc; chỉ hai profile; nhãn nhỏ; consensus bias; bootstrap độc lập có thể lạc quan; nguồn có thể sai; verifier có thể sai; Jev proprietary; bản dịch chưa kiểm tra song ngữ; chưa có auth multi-user. Kết luận chỉ trong phạm vi các thử nghiệm thực sự đã làm.

## Phụ lục

Lệnh tái lập, uv.lock, dataset SHA256, hướng dẫn nhãn, Cohen's kappa, model IDs, prompt versions (commit/hash mã nguồn khi nhóm đưa vào Git), traces, output raw đã loại key, nguồn tham khảo và đóng góp từng thành viên.
