FROM python:3.12-slim
ENV PYTHONUNBUFFERED=1 GRADIO_ANALYTICS_ENABLED=False GRADIO_RUN_HISTORY=False VERIBRIEF_DATA_DIR=/app/data
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN pip install --no-cache-dir uv
COPY src ./src
COPY config ./config
RUN uv sync --frozen --no-dev
RUN useradd --create-home appuser && mkdir -p /app/data && chown -R appuser:appuser /app
USER appuser
EXPOSE 7860
CMD ["uv", "run", "--frozen", "veribrief", "serve", "--host", "0.0.0.0", "--port", "7860"]
