# Nguồn yêu cầu và tài liệu kỹ thuật

Đọc trực tiếp CS311.pdf 8 trang mới thêm, đối chiếu đề cương18 trang, slide môn học và ghi chú PV/QV. Các tài liệu gốc được giữ nguyên ngoài thư mục dự án.

Tài liệu chính thức đã kiểm tra khi triển khai (2026-12-07):

- [LangGraph Graph API](https://docs.langchain.com/oss/python/langgraph/graph-api): StateGraph, nodes, conditional edges, compile/invoke.
- [Gradio Blocks](https://gradio.app/docs/gradio/blocks), [Custom CSS](https://gradio.app/guides/custom-CSS-and-JS): UI, callbacks, launch, theme/css; đã đối chiếu chữ ký của Gradio6.33.0 cài thực tế.
- [BAAI bge-reranker-v2-m3 model card](https://huggingface.co/BAAI/bge-reranker-v2-m3): CrossEncoder, đầu vào query/document, similarity khác entailment.
- [TypeSafe quickstart](https://docs.typesafe.ai/introduction/quickstart), [System One API](https://docs.typesafe.ai/api/system-one.md): `POST /v1/systemone`, Bearer key, state, questions, Score/Noul/Choice và response usage/model. Adapter dùng API chính thức; không hard-code giá hoặc giới hạn cũ trong PDF.
- [Hacker News API](https://github.com/HackerNews/API): newstories, item fields và thời gian bài nộp HN. Đây không chắc là thời gian bài gốc xuất bản; metadata ghi rõ.
- [GitHub REST releases](https://docs.github.com/en/rest/releases/releases#list-releases): release body, published_at, URL và draft.
- [arXiv API manual](https://info.arxiv.org/help/api/user-manual.html): Atom entry, abstract, tốc độ truy cập. Adapter chỉ lấy abstract, một request và chờ ít nhất3 giây.

## Nguồn tin cấu hình

| ID | Endpoint | Nội dung dùng |
|---|---|---|
| huggingface | https://huggingface.co/blog/feed.xml | Feed và bài gốc nếu robots cho phép |
| python | https://blog.python.org/feeds/posts/default?alt=rss | Feed chính thức PSF và bài gốc |
| cloudflare | https://blog.cloudflare.com/rss/ | Feed và bài gốc |
| github-fastapi | https://api.github.com/repos/fastapi/fastapi/releases | Release notes |
| github-langgraph | https://api.github.com/repos/langchain-ai/langgraph/releases | Release notes |
| arxiv | https://export.arxiv.org/api/query | Abstract cs.CL |
| hackernews | https://hacker-news.firebaseio.com/v0 | Metadata HN + linked page robots-allowed |

Đã chạy mẫu nhỏ cả7 nguồn, có16 bài trong lần kiểm tra tổng hợp cửa sổ30 ngày. Đây không xác nhận mục tiêu300 bài/7 ngày hoặc quyền đăng lại toàn văn. Kho bài chỉ dùng nghiên cứu nội bộ; xuất bản tin gồm summary, quote ngắn và link. Nhóm cần kiểm tra điều khoản hiện hành từng nguồn trước khi vận hành/thu quy mô lớn hoặc công bố dữ liệu. Robots.txt là một tín hiệu kỹ thuật, không phải giấy phép bản quyền.

Các nguồn đối thủ, MECV/MADISSE/MSumBench và benchmark Jev trong PDF chưa được dùng để viết kết luận thực nghiệm trong dự án này. Cần mở bản gốc và xác minh trước khi đưa số liệu vào báo cáo.
