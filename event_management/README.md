# CampusEvents

CampusEvents is a college event management platform built from the project plan in
the repository's [Goals.txt](../Goals.txt).

## Structure

```text
event_management/
├── server/
│   └── src/
│       ├── controllers/    # Request handlers
│       ├── models/         # Domain/database model classes
│       └── routes/         # API route definitions
│   └── prisma/             # Database schema
└── src/
    ├── components/         # Reusable React UI
    ├── models/             # Frontend domain models
    └── pages/              # Route-level screens
```

## Run locally

From this directory:

```powershell
npm install
npm run dev
```

The frontend runs at `http://localhost:5173` and the API runs at
`http://localhost:4000`.

The API health endpoint is `GET /api/health`. Event endpoints are
`GET /api/events` and `GET /api/events/:id`. Authentication endpoints are
`POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, and
`POST /api/auth/logout`. Authentication uses an httpOnly cookie, so API clients
must send credentials.

## Useful commands

```powershell
npm run build
npm run lint
npm run db:generate
npm run db:migrate
```

Copy `server/.env.example` to `server/.env` and set `DATABASE_URL` and a long,
random `JWT_SECRET` before using the database commands or auth/event API. The
Prisma client is generated automatically
when the server dependencies are installed. If it is missing, run:

```powershell
npm run db:generate
```

## Deploy to Google Cloud Run with Neon

This repository includes a single-container deployment. Express serves both the
Vite build and the `/api` endpoints, so the deployed frontend and API use the
same Cloud Run URL.

### 1. Configure Google Cloud

Install and authenticate the Google Cloud CLI, then select a project:

```powershell
gcloud auth login
gcloud config set project YOUR_GOOGLE_CLOUD_PROJECT_ID
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com
```

### 2. Create a Neon database secret

Copy the pooled connection string from Neon. Do not commit it to Git:

```powershell
gcloud secrets create neon-database-url --replication-policy=automatic
echo "YOUR_NEON_CONNECTION_STRING" | gcloud secrets versions add neon-database-url --data-file=-
```

The connection string should include `sslmode=require`.

### 3. Deploy the container

Run this from the `event_management` directory:

```powershell
gcloud run deploy campus-events `
  --source . `
  --region asia-southeast2 `
  --allow-unauthenticated `
  --set-secrets DATABASE_URL=neon-database-url:latest
```

Cloud Run supplies the `PORT` environment variable. The container listens on it
and serves the application from the resulting Cloud Run URL.

### 4. Apply the database schema

Before using database-backed event endpoints, create the schema in Neon:

```powershell
$env:DATABASE_URL = "YOUR_NEON_CONNECTION_STRING"
npm run db:migrate
```

For a first deployment without migration history, use
`npx prisma db push --schema server/prisma/schema.prisma` from this directory.
Use migrations for later schema changes.

Never put `DATABASE_URL` in `vite.config.js`, frontend source, Docker images, or
Git. Store it in Cloud Secret Manager as shown above.
