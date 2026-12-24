FROM python:3.11-slim

WORKDIR /app

RUN groupadd -g 1001 appuser && useradd -u 1001 -g appuser -s /bin/sh -m appuser

# Copy analyzer script
COPY --chown=appuser:appuser analyze.py /app/analyze.py

# Set environment
ENV PYTHONUNBUFFERED=1
ENV TASK_TYPE=log-analysis

USER appuser

CMD ["python", "/app/analyze.py"]
