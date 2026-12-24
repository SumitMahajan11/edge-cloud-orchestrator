FROM node:22-alpine

WORKDIR /app

# Copy aggregator script
COPY --chown=node:node aggregator.js /app/aggregator.js

# Set environment
ENV NODE_ENV=production
ENV TASK_TYPE=data-aggregation

USER node

CMD ["node", "/app/aggregator.js"]
