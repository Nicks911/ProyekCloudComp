# CampusEvents deployment modernization plan

## Scope

Prepare the existing Vite React frontend and Express/Prisma API for a
production deployment on Google Cloud Run with Neon PostgreSQL. Preserve the
existing local development workflow, do not provision cloud resources, and do
not add credentials.

## Repository findings

- The frontend is a Vite React application at the repository root.
- The API is an Express application under `server/`, using Prisma and
  PostgreSQL.
- The API already has `GET /api/health`, but the process listens immediately
  and does not serve the frontend.
- The frontend currently has no runtime/build-time API base URL abstraction.
- The frontend and API can be deployed as separate Cloud Run services, which
  avoids coupling static assets to the API and permits independent scaling.

## Planned artifacts and changes

1. Add a root `.dockerignore` that excludes dependencies, build output,
   secrets, local tooling files, and repository metadata.
2. Add a root `Dockerfile` for a multi-stage Vite build served by nginx, with
   an nginx health endpoint and SPA fallback.
3. Add `nginx.conf` to proxy `/api/` to an optional `API_UPSTREAM` in local
   container use while allowing the frontend Cloud Run service to use a
   configured public API URL through `VITE_API_BASE_URL`.
4. Add a backend `server/Dockerfile` using an official Node runtime,
   dependency installation from the lockfile, Prisma client generation, a
   non-root runtime user, and a Cloud Run-compatible port.
5. Add `server/.dockerignore` and a backend `.env.example` with safe
   placeholders only.
6. Harden the API entrypoint with configurable CORS, a database-aware health
   endpoint, trust-proxy configuration, and graceful shutdown. Keep the
   existing local defaults.
7. Add a frontend API helper and update the events page to use it, with
   `VITE_API_BASE_URL` documented and empty/default behavior remaining local
   friendly.
8. Update the README with separate Cloud Run service deployment steps,
   Neon `DATABASE_URL` handling, migrations, health checks, and local commands.

## Deployment design

Deploy two Cloud Run services:

- `campus-events-api`: built from `server/Dockerfile`; set `DATABASE_URL`,
  `CLIENT_URL`, and `PORT` as runtime environment variables. Store the Neon
  connection string in Secret Manager rather than source control.
- `campus-events-web`: built from the root `Dockerfile`; set
  `VITE_API_BASE_URL` at image build time to the API service URL (or use the
  nginx `/api` proxy when an upstream is supplied during image build).

Neon PostgreSQL is external to Cloud Run. Run Prisma migrations from a
controlled deployment environment before routing production traffic.

## Validation

- `npm run lint`
- `npm run build`
- `npm run db:generate`
- `npm run lint --prefix server`
- `npm run build` for the frontend
- Build both Docker images if Docker is available.
- Confirm the API health route and frontend container health configuration by
  inspection; no cloud resources or credentials are used.
