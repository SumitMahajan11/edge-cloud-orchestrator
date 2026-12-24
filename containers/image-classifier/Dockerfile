FROM python:3.11-slim

WORKDIR /app

# Install dependencies
RUN pip install --no-cache-dir Pillow numpy requests

RUN groupadd -g 1001 appuser && useradd -u 1001 -g appuser -s /bin/sh -m appuser

# Copy classification script
COPY --chown=appuser:appuser classify.py /app/classify.py

# Set environment variables
ENV PYTHONUNBUFFERED=1
ENV TASK_TYPE=image-classification

USER appuser

CMD ["python", "/app/classify.py"]
