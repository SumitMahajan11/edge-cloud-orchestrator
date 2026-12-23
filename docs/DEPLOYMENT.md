# Deployment Guide

> **Note:** Legacy Kubernetes/ArgoCD and Railway deployments are no longer used. The active deployment runs the API (`apps/api`) on **Render (Free)** and the web frontend (`apps/web`) on **Vercel**.

## Production Architecture

| Component | Platform | Notes |
| --- | --- | --- |
| **API Control Plane** (`apps/api`) | **Render Free** (Docker) | Built from `apps/api/Dockerfile` (only `apps/api` is deployed on Render); `SECRET_BACKEND=env` |
| **Web Frontend** (`apps/web`) | **Vercel** | Deployed at `https://edge-cloud-orchestrator-web-swart.vercel.app` |
| **PostgreSQL** | **Neon** | Managed serverless PostgreSQL (`DATABASE_URL`) |
| **Redis** | **Upstash** | Managed serverless Redis (`REDIS_URL`) |

## Render Configuration (`apps/api`)
* **Runtime**: Docker (`apps/api/Dockerfile`, build context: repository root `.`)
* **Triggers**: Automatic deploys on pushes to `main` via GitHub integration.
* **Secret Backend**: `SECRET_BACKEND=env` (secrets supplied through Render environment variables).

### Environment Variables (Render Dashboard)

#### Database & Cache
* `DATABASE_URL`: Neon PostgreSQL connection string.
* `REDIS_URL`: Upstash Redis connection string.

#### Authentication & Security
* `NODE_ENV`: `production`
* `JWT_SECRET`: Secret key for signing web/client access tokens (minimum 32 characters).
* `ENCRYPTION_KEY`: AES-256 encryption key (minimum 32 characters).
* `REQUEST_SIGNATURE_SECRET`: Shared HMAC secret for signing requests sent to edge agents (required in production; minimum 32 characters).
* `SECRET_BACKEND`: `env`

#### Networking & CORS
* `ALLOWED_ORIGINS`: Comma-separated allowed origins (includes `https://edge-cloud-orchestrator-web-swart.vercel.app`).

#### Optional Integrations
* `KAFKA_BROKERS`: Omit when Kafka is not deployed; the health check reports Kafka as `disabled` when unset.

## Vercel Configuration (`apps/web`)
* **Root Directory**: `apps/web`
* **Framework**: Next.js
* **Production URL**: `https://edge-cloud-orchestrator-web-swart.vercel.app`
* Configure the frontend API base URL environment variable in the Vercel dashboard to point to the Render API service URL.

---

## Verifying Deployment
Check the API health endpoint on your Render service URL:
```bash
curl https://<your-render-service>.onrender.com/health
```
