# ProyekCloudComp — CampusEvents on Google Cloud

**CampusEvents** adalah platform manajemen event kampus (React + Vite + Express.js + Cloud Functions Gen2) yang dirancang agar 100% terintegrasi dengan ekosistem **Google Cloud Platform (GCP)**.

---

## Arsitektur Google Cloud

| Kategori | Layanan GCP | Implementasi di Repositori |
|---|---|---|
| **Compute** | **Cloud Run (Docker)** & **Cloud Functions (Gen2)** | Multi-stage Docker (`event_management/Dockerfile`) melayani frontend React & backend Express API; worker serverless (`functions/event-worker/`) memproses job terjadwal & domain event |
| **Data** | **Cloud Firestore** & **Secret Manager** | Database utama NoSQL berbasis Firestore (`event_management/server/src/db/`, `firestore.rules`, `firestore.indexes.json`); manajemen secret runtime via Cloud Run mount & `@google-cloud/secret-manager` (`server/src/config/gcpSecrets.js`) |
| **Networking** | **HTTPS Cloud Run**, opsional **Custom VPC + Cloud Armor** | HTTPS otomatis oleh Cloud Run dengan `trust proxy` & security headers; modul Terraform opsional (`infra/terraform/networking.tf`) menyediakan Custom VPC (Direct VPC Egress + Cloud NAT) serta Global External Application Load Balancer + Cloud Armor WAF |
| **Delivery** | **GitHub → Cloud Build → Artifact Registry → Cloud Run** | CI (`/.github/workflows/ci.yml`), IaC CI/CD (`/.github/workflows/terraform.yml`), dan pipeline delivery GCP (`cloudbuild.yaml` + `infra/terraform/delivery.tf`) |
| **Orchestration** | **Pub/Sub + Cloud Scheduler** | Cloud Scheduler men-trigger topik `campus-events-scheduler-jobs` setiap jam; Cloud Run mempublikasikan domain event ke `campus-events-domain-events` (`server/src/services/pubsub.js`) |
| **Storage** | **Cloud Storage** & **Artifact Registry** | Poster event disimpan di GCS bucket privat (`server/src/services/storage.js`) dan disajikan aman melalui `/api/media/posters/...` (atau signed/public URL); Docker image disimpan di Artifact Registry |
| **AI Feature** | **Gemini on Vertex AI** | Endpoint `POST /api/events/generate-description` menggunakan `@google/genai` (Vertex AI / `gemini-4-hydrogen`) + UI generator di halaman Organizer (`OrganizerPage.jsx`) |

```text
GitHub ──▶ Cloud Build (cloudbuild.yaml) ──▶ Artifact Registry (Docker)
                                                    │
                                                    ▼
Users ──▶ [Opsional: Cloud Armor + External LB] ──▶ Cloud Run (CampusEvents API + React SPA)
                                                      ├──▶ Cloud Firestore (Data & Audit)
                                                      ├──▶ Secret Manager (JWT / Stripe / SMTP)
                                                      ├──▶ Cloud Storage (Event Posters)
                                                      ├──▶ Vertex AI (Gemini Event Descriptions)
                                                      └──▶ Pub/Sub (Domain Events)
                                                               │
Cloud Scheduler (Hourly) ──▶ Pub/Sub (Scheduler Jobs) ─────────┴──▶ Cloud Functions Gen2 (event-worker)
                                                                      └──▶ Firestore Reminders & Status
```

---

## Struktur Direktori

```text
ProyekCloudComp/
├── .github/workflows/
│   ├── ci.yml                  # Lint, unit/integration test, build, Terraform validate
│   └── terraform.yml           # Provisioning GCP via Terraform
├── cloudbuild.yaml             # GitHub -> Cloud Build -> Artifact Registry -> Cloud Run & Functions
├── firebase.json               # Konfigurasi Firestore rules & indexes
├── firestore.rules             # Deny-all client rules (akses hanya melalui IAM server)
├── firestore.indexes.json      # Composite indexes untuk semua query Firestore
├── functions/
│   └── event-worker/           # Cloud Functions Gen2 (processScheduledJobs, processDomainEvent)
├── infra/
│   └── terraform/              # IaC lengkap GCP (APIs, IAM, Firestore, Secret Manager, GCS, AR, Pub/Sub, Scheduler, Cloud Run, Functions, VPC + Cloud Armor)
└── event_management/           # Aplikasi React + Express API + Dockerfile multi-stage
```

Untuk panduan step-by-step lengkap (lokal, Firestore Emulator, Terraform, Secret Manager, Cloud Build, GitHub Actions, dan verifikasi), lihat [SETUP_GUIDE.md](./SETUP_GUIDE.md).

---

## Menjalankan Secara Lokal

### 1. Aplikasi Utama (`event_management`)

```powershell
cd event_management
npm install
npm install --prefix server
copy server\.env.example server\.env
npm run dev
```

- Frontend berjalan di `http://localhost:5173`, API berjalan di `http://localhost:4000`.
- Secara default saat `GOOGLE_CLOUD_PROJECT` kosong (`DATA_BACKEND=memory`), backend memakai **Firestore-compatible in-memory store** dan folder lokal `server/uploads` untuk poster agar pengembangan lokal berjalan tanpa kredensial GCP.
- Untuk menguji fitur AI secara lokal tanpa GCP credentials, set `VERTEX_AI_MOCK=true` di `server/.env`.
- Untuk menggunakan **Firestore Emulator**, jalankan emulator lalu set `DATA_BACKEND=firestore` dan `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080`.

### 2. Pengujian & Build

```powershell
# Di folder event_management/
npm test
npm run lint
npm run build

# Di folder functions/event-worker/
cd ..\functions\event-worker
npm install
npm test
```

---

## Deployment ke Google Cloud

### 1. Provisioning Infrastruktur dengan Terraform

```powershell
cd infra/terraform
copy terraform.tfvars.example terraform.tfvars
# Edit terraform.tfvars (isi project_id, region, dan aktifkan enable_custom_vpc / enable_cloud_armor jika diperlukan)
terraform init
terraform plan
terraform apply
```

Opsi networking di `terraform.tfvars`:
- **Default (HTTPS via Cloud Run)**: `enable_custom_vpc = false`, `enable_cloud_armor = false`.
- **Custom VPC + Cloud Armor WAF**: set `enable_custom_vpc = true` dan `enable_cloud_armor = true` (isi `domain_name` jika sudah memiliki domain untuk Managed SSL Certificate HTTPS pada Load Balancer).

### 2. Deploy Container & Cloud Functions melalui Cloud Build

```powershell
gcloud builds submit --config=cloudbuild.yaml .
```

Atau hubungkan repositori GitHub Anda ke Cloud Build Trigger (dapat diaktifkan lewat `enable_github_trigger = true` di `infra/terraform/terraform.tfvars` setelah GitHub App terhubung di GCP Console).

### 3. Bootstrap Akun Admin Awal & Kategori Default

Setelah Cloud Firestore tersedia, jalankan script seed dari lingkungan terpercaya (memiliki akses IAM ke Firestore):

```powershell
cd event_management
$env:DATA_BACKEND = "firestore"
$env:GOOGLE_CLOUD_PROJECT = "your-gcp-project-id"
$env:ADMIN_EMAIL = "admin@campus.edu"
$env:ADMIN_PASSWORD = "ganti-dengan-password-kuat"
npm run db:seed
```
