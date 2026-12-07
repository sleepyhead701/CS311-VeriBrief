"""Fictional fixtures, NOT real news or independently human-labeled evidence."""

from datetime import timedelta

from .models import Article, Profile, stable_id, utcnow


def default_profiles() -> list[Profile]:
    return [
        Profile(
            id="llm-student",
            name="Sinh viên LLM & AI Agents",
            interests=[
                "large language models LLM",
                "retrieval augmented generation RAG",
                "AI agents tool calling",
                "model evaluation embeddings inference",
            ],
            excluded_topics=["gaming", "advertising"],
            description="Practical research, reproducible evaluations, open models and agent systems.",
        ),
        Profile(
            id="backend-engineer",
            name="Lập trình viên Backend",
            interests=[
                "Python backend APIs",
                "PostgreSQL database SQL",
                "distributed systems Docker Kubernetes",
                "security observability performance",
            ],
            excluded_topics=["gaming", "advertising"],
            description="Production reliability, release notes, migration guides and backend engineering.",
        ),
    ]


# topic, fictional organization, fictional product, concrete update, source constraints
EVENTS = [
    (
        "ai",
        "Northstar Labs",
        "Atlas Embed",
        "an embedding model with 384 dimensions",
        "The model supports English text inputs of up to 512 tokens.",
    ),
    (
        "ai",
        "Juniper Research",
        "Cedar Agent",
        "an agent toolkit with 12 built-in tools",
        "Tool execution runs in an isolated process and requires an explicit allowlist.",
    ),
    (
        "ai",
        "Maple AI",
        "Evidence Bench",
        "a RAG evaluation dataset with 240 questions",
        "The dataset includes citation labels and a separate held-out test split.",
    ),
    (
        "ai",
        "Harbor Research",
        "Prism Reranker",
        "a reranking model evaluated on 6 retrieval tasks",
        "The report measures retrieval quality and median latency on the same corpus.",
    ),
    (
        "ai",
        "Linden Labs",
        "Birch Model",
        "an open language model with 3 billion parameters",
        "The release includes model weights, an evaluation script and a model card.",
    ),
    (
        "ai",
        "Aspen AI",
        "TraceGraph",
        "a tracing library for multi-agent workflows",
        "The library records tool calls, input tokens and execution duration.",
    ),
    (
        "ai",
        "Willow Research",
        "Grounded Summaries",
        "a claim verification benchmark with 180 summaries",
        "The benchmark separates supported, contradicted and not-mentioned claims.",
    ),
    (
        "ai",
        "Cobalt Labs",
        "Cache Engine",
        "an inference server with prefix caching",
        "The test uses 32 concurrent requests and reports time to first token.",
    ),
    (
        "ai",
        "Orchid AI",
        "VectorKit",
        "a hybrid retrieval toolkit combining BM25 and dense embeddings",
        "Ranking uses reciprocal rank fusion before applying a cross-encoder.",
    ),
    (
        "ai",
        "Sequoia Research",
        "Agent Memory",
        "a memory store for long-running agents",
        "User-scoped records include provenance and can be deleted individually.",
    ),
    (
        "ai",
        "Aster Labs",
        "Prompt Lab",
        "a versioned prompt evaluation workspace",
        "Each experiment stores its prompt, model identifier and dataset hash.",
    ),
    (
        "ai",
        "Copper AI",
        "Tiny Reasoner",
        "a small model distillation experiment",
        "The authors compare a teacher and student on the same fixed test set.",
    ),
    (
        "backend",
        "River Software",
        "Quartz SQL",
        "a database release with faster indexed lookups",
        "The migration guide requires rebuilding one index before deployment.",
    ),
    (
        "backend",
        "Beacon Systems",
        "Gateway Core",
        "a Python API gateway supporting request timeouts",
        "The default timeout is 15 seconds and can be configured per route.",
    ),
    (
        "backend",
        "Summit Software",
        "Container Scan",
        "a security scanner for Docker images",
        "The scanner detects vulnerable packages and exports a JSON report.",
    ),
    (
        "backend",
        "Granite Systems",
        "Queue Bridge",
        "a distributed task queue with idempotency keys",
        "Workers acknowledge a task only after a database transaction commits.",
    ),
    (
        "backend",
        "Meadow Software",
        "Trace API",
        "an observability SDK for backend services",
        "The SDK exports request latency histograms and distributed traces.",
    ),
    (
        "backend",
        "Flint Systems",
        "Python Runtime",
        "a runtime update fixing a socket leak",
        "The fix affects long-lived HTTP clients using connection pooling.",
    ),
    (
        "backend",
        "Ridge Software",
        "Schema Guard",
        "a database migration checker",
        "The tool flags destructive SQL changes before production deployment.",
    ),
    (
        "backend",
        "Delta Systems",
        "Service Mesh",
        "a Kubernetes networking update",
        "The update adds configurable circuit breakers and retry budgets.",
    ),
    (
        "backend",
        "Pine Software",
        "Async Jobs",
        "a Python background job scheduler",
        "Schedules use UTC timestamps and persist in a PostgreSQL database.",
    ),
    (
        "backend",
        "Fjord Systems",
        "Log Stream",
        "a structured logging pipeline",
        "Sensitive authorization headers are redacted before storage.",
    ),
    (
        "backend",
        "Slate Software",
        "API Contracts",
        "an OpenAPI compatibility checker",
        "The checker detects removed fields and incompatible response types.",
    ),
    (
        "backend",
        "Brook Systems",
        "Replica Watch",
        "a database replication monitor",
        "The dashboard reports replication lag without estimating missing values.",
    ),
    (
        "other",
        "Pixel Studio",
        "Moon Racer",
        "a gaming update adding 4 tracks",
        "The update changes racing controls and adds a multiplayer map.",
    ),
    (
        "other",
        "Market Works",
        "Banner Shop",
        "an advertising campaign manager",
        "The dashboard tracks advertising impressions and campaign budgets.",
    ),
]


def demo_corpus() -> list[Article]:
    # Fixed within a UTC day; no fabricated historical dates represented as real publication dates.
    anchor = utcnow().replace(hour=12, minute=0, second=0, microsecond=0)
    if anchor > utcnow():
        anchor -= timedelta(days=1)
    result: list[Article] = []
    for i, (topic, org, product, update, constraint) in enumerate(EVENTS):
        content = (
            f"{org} has released {product}, {update}. {constraint} "
            f"The {product} announcement includes documentation and a reproducible example. "
            "The team has not published independent production results. "
            "This is a fictional article created solely for the VeriBrief classroom demonstration."
        )
        url = f"https://news-{i % 6 + 1}.example/demo/{i + 1}"
        a = Article(
            id=stable_id(url, "a_"),
            url=url,
            title=f"{org} releases {product}",
            source=f"Demo source {i % 6 + 1}",
            published_at=anchor - timedelta(days=i % 6, hours=i),
            content=content,
            content_kind="demo",
            is_demo=True,
            metadata={"fixture_topic": topic, "fixture_event": str(i), "synthetic": True},
        )
        result.append(a)
        if i in {0, 1, 12, 13}:
            dup_url = f"https://syndication.example/demo/{i + 1}"
            result.append(
                a.model_copy(
                    update={
                        "id": stable_id(dup_url, "a_"),
                        "url": dup_url,
                        "source": "Demo syndication",
                        "title": f"Release notes: {product} by {org}",
                        "published_at": a.published_at + timedelta(minutes=15),
                    }
                )
            )
        if i in {0, 1, 2, 3, 12, 13, 14, 15}:
            old_url = f"https://archive.example/demo/{i + 1}"
            result.append(
                a.model_copy(
                    update={
                        "id": stable_id(old_url, "a_"),
                        "url": old_url,
                        "source": "Demo archive",
                        "title": f"{product} development preview",
                        "published_at": anchor - timedelta(days=14 + i % 5),
                        "content": f"{org} announced a development preview of {product}. "
                        f"The preview describes the planned {topic} project and its evaluation approach. "
                        "A final release date was not specified in the preview. "
                        "This is fictional classroom demonstration data.",
                        "metadata": {"fixture_topic": topic, "fixture_event": f"old-{i}", "synthetic": True},
                    }
                )
            )
    return result
