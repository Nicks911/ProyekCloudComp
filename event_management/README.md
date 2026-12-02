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
npm install --prefix server
npm run dev
```

The frontend runs at `http://localhost:5173` and the API runs at
`http://localhost:4000`.

The API health endpoint is `GET /api/health`. Students can browse events,
register/cancel, review their registrations, and access check-in QR codes from
the student dashboard. Organizers can apply for approval, create and submit
events, upload posters, manage participants, scan attendance QR codes, export
attendance CSV, send announcements, and issue certificates. Administrators can
approve organizers/events, suspend accounts, and view platform analytics.

Authentication endpoints are `POST /api/auth/register`, `POST /api/auth/login`,
`GET /api/auth/me`, `POST /api/auth/logout`, and
`POST /api/auth/organizer-application`. The main feature routes include:

- `GET /api/events`, `GET /api/events/:id`, `POST /api/events`, and
  `POST /api/events/:id/submit`
- `POST /api/events/:id/register`, `DELETE /api/events/:id/register`, and
  `GET /api/users/me/registrations`
- `GET /api/events/:id/attendance-token`, `POST /api/events/:id/check-in`, and
  `GET /api/events/:id/attendance/export`
- `POST /api/registrations/:id/payment` and `POST /api/payments/webhook`
- `GET /api/users/me/certificates` and `GET /api/certificates/verify/:code`
- `GET /api/notifications` and `GET /api/admin/analytics`
- `POST /api/events/:id/certificates`, `POST /api/events/:id/feedback`, and
  `GET /api/events/:id/feedback`
- `GET /api/organizer/events/:id/analytics` and
  `GET /api/admin/organizers/pending`

Authentication uses an httpOnly cookie, so API clients must send credentials.

## Useful commands

```powershell
npm run build
npm run lint
npm test --prefix server
npm run db:generate
npm run db:migrate
```

Copy `server/.env.example` to `server/.env` and set `DATABASE_URL` and a long,
random `JWT_SECRET` before using the database commands or auth/event API. Use
`npm run db:push` for a new local database, or `npm run db:migrate` when
migration history exists. The
Prisma client is generated automatically
when the server dependencies are installed. If it is missing, run:

```powershell
npm run db:generate
```

### Optional service integrations

- Poster files are limited to 5 MB and validated as JPEG, PNG, or WebP. Local
  uploads are stored in `server/uploads` by default; configure `UPLOAD_DIR` to
  change the path. This local disk storage is not persistent on Cloud Run, so
  use durable object storage before production deployment.
- Email delivery is enabled only when `SMTP_HOST` and `SMTP_FROM` are configured.
  In-app notifications work without an SMTP service.
- Stripe checkout requires an `sk_test_` key in `STRIPE_SECRET_KEY` and a
  webhook signing secret in `STRIPE_WEBHOOK_SECRET`. Forward test events to
  `http://localhost:4000/api/payments/webhook`. Live Stripe keys are deliberately
  rejected; webhook events are signature-verified before payment status changes.
- New accounts are students. Students apply to become organizers; an existing
  administrator must review the application and event submissions. Bootstrap
  the initial administrator through a trusted database operation; there is no
  public admin-registration path.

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

The production deployment also requires a `JWT_SECRET` secret and appropriate
`CLIENT_URL`/`APP_URL` values. Configure Stripe and SMTP secrets only when those
integrations are enabled. Local poster uploads use ephemeral container storage;
do not enable poster uploads on Cloud Run until a durable object-storage backend
is configured.
