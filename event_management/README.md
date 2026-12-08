# CampusEvents

CampusEvents is a college event management platform built from the project plan in
[Goals.txt](../Goals.txt) and adapted for a full **Google Cloud Platform** architecture.

## Structure

```text
event_management/
├── Dockerfile              # Multi-stage non-root Cloud Run container
├── server/
│   └── src/
│       ├── config/         # Secret Manager runtime loader
│       ├── controllers/    # Express request handlers
│       ├── db/             # Cloud Firestore client & local in-memory store
│       ├── middleware/     # JWT auth & Multer image upload validation
│       ├── models/         # Firestore domain models (UserModel, EventModel)
│       ├── routes/         # API route definitions
│       ├── services/       # Cloud Storage, Vertex AI Gemini, Pub/Sub, Notifications, Stripe
│       └── scripts/        # Initial Admin & category bootstrapper
└── src/
    ├── components/         # Reusable React UI
    ├── models/             # Frontend domain models
    └── pages/              # Route-level screens (including Vertex AI description generator)
```

## Run locally

From this directory (`event_management/`):

```powershell
npm install
npm install --prefix server
copy server\.env.example server\.env
npm run dev
```

The frontend runs at `http://localhost:5173` and the API runs at `http://localhost:4000`.

- `GET /api/health` returns container health (`200 OK`).
- `GET /api/ready` checks Firestore connectivity and reports active integration modes (`database`, `storage`, `ai`, `pubsub`, `secrets`).
- Authentication uses an httpOnly cookie (`trust proxy` is enabled for Cloud Run HTTPS termination).
- `POST /api/events/generate-description` uses **Gemini on Vertex AI** (`@google/genai` with `gemini-4-hydrogen`) for organizers and admins. Set `VERTEX_AI_MOCK=true` locally when testing without GCP credentials.
- `POST /api/events/:id/poster` stores validated JPEG, PNG, or WebP posters in **Google Cloud Storage** when `GCS_BUCKET_NAME` is configured (falling back to local `server/uploads` in local development).

## Useful commands

```powershell
npm test
npm run lint
npm run build
npm run db:seed
```

## Google Cloud Deployment

See the root [README.md](../README.md), [cloudbuild.yaml](../cloudbuild.yaml), and [infra/terraform/](../infra/terraform/main.tf) for full provisioning of:

- Cloud Run (Docker) & Cloud Functions Gen2 (`../functions/event-worker/`)
- Cloud Firestore (`../firestore.rules`, `../firestore.indexes.json`) & Secret Manager
- Cloud Storage (posters) & Artifact Registry (container images)
- Pub/Sub + Cloud Scheduler
- Optional Custom VPC + Cloud Armor External Load Balancer
- Gemini on Vertex AI
