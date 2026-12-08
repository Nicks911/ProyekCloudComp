# Panduan Setup Lengkap — CampusEvents on Google Cloud

Dokumen ini berisi langkah-langkah detail (step-by-step) untuk menyiapkan **ProyekCloudComp (CampusEvents)** mulai dari lingkungan lokal hingga deployment penuh ke **Google Cloud Platform (GCP)**.

---

## Daftar Isi

1. [Prasyarat Tools](#1-prasyarat-tools)
2. [Setup Development Lokal (Tanpa Akun GCP)](#2-setup-development-lokal-tanpa-akun-gcp)
3. [Setup Development Lokal dengan Firestore Emulator (Opsional)](#3-setup-development-lokal-dengan-firestore-emulator-opsional)
4. [Setup Google Cloud Project & Autentikasi CLI](#4-setup-google-cloud-project--autentikasi-cli)
5. [Provisioning Infrastruktur GCP dengan Terraform](#5-provisioning-infrastruktur-gcp-dengan-terraform)
6. [Deploy Firestore Security Rules](#6-deploy-firestore-security-rules)
7. [Setup Secret Manager (Stripe & SMTP Opsional)](#7-setup-secret-manager-stripe--smtp-opsional)
8. [Build & Deploy Aplikasi (Cloud Build → Artifact Registry → Cloud Run & Functions)](#8-build--deploy-aplikasi-cloud-build--artifact-registry--cloud-run--functions)
9. [Setup CI/CD Otomatis (GitHub Actions & GitHub → Cloud Build Trigger)](#9-setup-cicd-otomatis-github-actions--github--cloud-build-trigger)
10. [Bootstrap Admin Awal & Verifikasi End-to-End](#10-bootstrap-admin-awal--verifikasi-end-to-end)
11. [Troubleshooting Umum](#11-troubleshooting-umum)

---

## 1. Prasyarat Tools

Pastikan tools berikut sudah terpasang di mesin Anda:

- **Node.js 22+** & **npm** — menjalankan frontend React/Vite, backend Express, dan Cloud Functions Gen2
- **Git** — manajemen source code dan integrasi GitHub
- **Google Cloud CLI (`gcloud`)** — autentikasi, Secret Manager, Cloud Build, Cloud Run, dan pembacaan log
- **Terraform >= 1.6** — provisioning infrastruktur GCP di `infra/terraform/`
- **Firebase CLI** (`npx -y firebase-tools@latest`) — deploy `firestore.rules` dan menjalankan Firestore Emulator lokal *(butuh Java untuk emulator)*
- **Docker** *(opsional)* — jika ingin menguji `event_management/Dockerfile` secara lokal sebelum push ke Cloud Build

---

## 2. Setup Development Lokal (Tanpa Akun GCP)

Mode ini menggunakan `MemoryFirestore` (database in-memory) dan folder lokal `event_management/server/uploads` untuk poster sehingga seluruh aplikasi dapat berjalan tanpa koneksi atau kredensial GCP.

### Langkah 2.1 — Install Dependencies

Dari root repositori (`ProyekCloudComp/`):

```powershell
cd event_management
npm install
npm install --prefix server

cd ..\functions\event-worker
npm install

cd ..\..\event_management
```

### Langkah 2.2 — Konfigurasi Environment Backend

Salin template `.env.example` menjadi `.env`:

```powershell
copy server\.env.example server\.env
```

Buka `event_management/server/.env` dan pastikan nilai dasar berikut sudah terisi:

```env
PORT=4000
CLIENT_URL="http://localhost:5173"
APP_URL="http://localhost:5173"
JWT_SECRET="ganti-dengan-string-acak-minimal-32-karakter"

DATA_BACKEND="memory"
VERTEX_AI_MOCK="true"
```

> `VERTEX_AI_MOCK="true"` mengaktifkan mode simulasi pada fitur **AI description assistant** (Gemini on Vertex AI) di halaman Organizer agar bisa diuji tanpa kredensial GCP.

### Langkah 2.3 — Jalankan Tes, Lint, Build, dan Dev Server

Masih di folder `event_management/`:

```powershell
npm test
npm run lint
npm run build
npm run dev
```

Untuk menguji worker Cloud Functions Gen2:

```powershell
cd ..\functions\event-worker
npm test
```

Akses aplikasi lokal di:
- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:4000`
- Readiness check: `http://localhost:4000/api/ready`

> **Catatan tentang `MemoryFirestore`:** Karena `DATA_BACKEND=memory` menyimpan data di memori proses Node yang sedang aktif, menjalankan `npm run db:seed` di proses CLI terpisah tidak akan muncul di server `npm run dev` yang sedang berjalan. Untuk menguji login **Admin** dengan data persisten di lokal, gunakan **Firestore Emulator** di langkah berikutnya.

---

## 3. Setup Development Lokal dengan Firestore Emulator (Opsional)

Gunakan langkah ini jika ingin menguji query, composite index, dan bootstrap Admin dengan Firestore lokal yang persisten antar-proses.

### Langkah 3.1 — Jalankan Firestore Emulator

Dari root repositori (`ProyekCloudComp/`) pada **Terminal 1** *(membutuhkan Java terpasang)*:

```powershell
npx -y firebase-tools@latest emulators:start --only firestore --project demo-campus-events
```

Emulator Firestore berjalan di `127.0.0.1:8080` dan Emulator UI berjalan di `http://127.0.0.1:4040` (diatur di `firebase.json` agar tidak bentrok dengan API backend di port `4000`).

### Langkah 3.2 — Arahkan Backend ke Firestore Emulator

Edit `event_management/server/.env`:

```env
DATA_BACKEND="firestore"
GOOGLE_CLOUD_PROJECT="demo-campus-events"
FIRESTORE_EMULATOR_HOST="127.0.0.1:8080"
```

### Langkah 3.3 — Bootstrap Admin & Jalankan Aplikasi

Pada **Terminal 2**:

```powershell
cd event_management
$env:ADMIN_EMAIL="admin@campus.edu"
$env:ADMIN_PASSWORD="PasswordKuat123!"
$env:ADMIN_NAME="Campus Admin"
npm run db:seed
npm run dev
```

---

## 4. Setup Google Cloud Project & Autentikasi CLI

1. Pastikan Anda sudah memiliki Google Cloud Project dengan **Billing aktif**.
2. Login ke akun Google Cloud dan set project aktif:

```powershell
gcloud auth login
gcloud auth application-default login
gcloud auth application-default set-quota-project YOUR_GCP_PROJECT_ID
gcloud config set project YOUR_GCP_PROJECT_ID
```

> Region default seluruh konfigurasi adalah **`asia-southeast2`** (Jakarta) untuk Cloud Run, Artifact Registry, Firestore, Cloud Storage, Cloud Functions, dan Cloud Scheduler, serta **`global`** untuk Gemini 4 pada Vertex AI.

---

## 5. Provisioning Infrastruktur GCP dengan Terraform

Konfigurasi Terraform di `infra/terraform/` mencakup:
- Aktivasi seluruh API GCP (`apis.tf`)
- Service Accounts & least-privilege IAM (`iam.tf`)
- Artifact Registry Docker repo & Cloud Storage buckets (`storage.tf`)
- Cloud Firestore database, composite indexes, dan Secret Manager (`data.tf`)
- Pub/Sub topics + Cloud Scheduler hourly job (`orchestration.tf`)
- Cloud Run v2 service & Cloud Functions Gen2 workers (`compute.tf`)
- Opsional Custom VPC + Direct VPC Egress + Cloud NAT dan Global External Application Load Balancer + Cloud Armor WAF (`networking.tf`)
- Opsional Cloud Build GitHub Trigger (`delivery.tf`)

### Langkah 5.1 — Siapkan `terraform.tfvars`

```powershell
cd infra\terraform
copy terraform.tfvars.example terraform.tfvars
```

Edit `infra\terraform\terraform.tfvars`:

```hcl
project_id         = "YOUR_GCP_PROJECT_ID"
region             = "asia-southeast2"
firestore_location = "asia-southeast2"

# Networking default: HTTPS langsung via Cloud Run
enable_custom_vpc          = false
enable_cloud_armor         = false
restrict_cloud_run_ingress = true
domain_name                = ""

# Aktifkan hanya setelah repositori GitHub terhubung di Cloud Build Console
enable_github_trigger = false
github_owner          = "USERNAME_GITHUB_ANDA"
github_repo           = "ProyekCloudComp"
```

#### Opsi Networking Lanjutan (Custom VPC + Cloud Armor WAF)

Jika Anda ingin menggunakan Custom VPC dan Cloud Armor di depan Cloud Run:
1. Ubah `enable_custom_vpc = true` dan `enable_cloud_armor = true` pada `terraform.tfvars`.
2. Jika sudah memiliki domain sendiri, isi `domain_name = "events.domainanda.com"` agar Terraform membuatkan Google-managed SSL certificate (HTTPS port `443`). Jika `domain_name` dibiarkan kosong (`""`), Terraform tetap men-deploy External Load Balancer + Cloud Armor WAF melalui HTTP proxy port `80` untuk pengujian.

### Langkah 5.2 — Jalankan Terraform

```powershell
terraform init
terraform plan
terraform apply
```

Ketik `yes` saat diminta konfirmasi.

> **Catatan:** Pada `terraform apply` pertama, Cloud Run dibuat dengan container placeholder (`us-docker.pkg.dev/cloudrun/container/hello`), dan Terraform otomatis membuatkan secret `campus-events-jwt-secret` beserta versi acak pertamanya. Image aplikasi sebenarnya akan di-deploy oleh Cloud Build di Langkah 8.

---

## 6. Deploy Firestore Security Rules

Aturan keamanan di `firestore.rules` menerapkan kebijakan strict deny-all untuk akses langsung dari browser/mobile client SDK, karena seluruh akses database dilakukan oleh server (Cloud Run & Cloud Functions) menggunakan IAM Service Account.

Dari root repositori (`ProyekCloudComp/`):

```powershell
npx -y firebase-tools@latest login
npx -y firebase-tools@latest deploy --only firestore:rules --project YOUR_GCP_PROJECT_ID
```

*(Composite indexes sudah ikut dibuat oleh Terraform di `infra/terraform/data.tf`. Jika perlu menyinkronkan via Firebase CLI, gunakan `npx -y firebase-tools@latest deploy --only firestore:indexes --project YOUR_GCP_PROJECT_ID`.)*

---

## 7. Setup Secret Manager (Stripe & SMTP Opsional)

Terraform membuat 4 secret container di Secret Manager:
- `campus-events-jwt-secret` *(sudah terisi otomatis oleh Terraform)*
- `campus-events-stripe-secret-key` *(opsional, hanya untuk pembayaran test-mode Stripe)*
- `campus-events-stripe-webhook-secret` *(opsional, hanya untuk webhook Stripe)*
- `campus-events-smtp-password` *(opsional, hanya jika mengirim email via SMTP)*

Jika ingin mengaktifkan Stripe dan/atau SMTP email notification:

### Langkah 7.1 — Isi Versi Secret di Secret Manager

```powershell
echo -n "sk_test_xxx" | gcloud secrets versions add campus-events-stripe-secret-key --data-file=-
echo -n "whsec_xxx" | gcloud secrets versions add campus-events-stripe-webhook-secret --data-file=-
echo -n "smtp_app_password" | gcloud secrets versions add campus-events-smtp-password --data-file=-
```

### Langkah 7.2 — Pasang Secret ke Cloud Run Service

```powershell
gcloud run services update campus-events `
  --region=asia-southeast2 `
  --update-secrets=STRIPE_SECRET_KEY=campus-events-stripe-secret-key:latest,STRIPE_WEBHOOK_SECRET=campus-events-stripe-webhook-secret:latest,SMTP_PASSWORD=campus-events-smtp-password:latest `
  --update-env-vars=SMTP_HOST=smtp.gmail.com,SMTP_PORT=587,SMTP_SECURE=false,SMTP_USER=email@domain.com,SMTP_FROM="CampusEvents <email@domain.com>"
```

*(Jika fungsi worker `campus-events-scheduled-worker` juga perlu mengirim email reminder via SMTP, lakukan pembaruan `--update-secrets` dan `--update-env-vars` yang sama pada Cloud Function tersebut.)*

---

## 8. Build & Deploy Aplikasi (Cloud Build → Artifact Registry → Cloud Run & Functions)

### Langkah 8.1 — Jalankan Pipeline `cloudbuild.yaml`

Dari root repositori (`ProyekCloudComp/`):

```powershell
gcloud builds submit --config=cloudbuild.yaml .
```

Pipeline ini menjalankan:
1. Unit & integration test untuk `event_management` serta `functions/event-worker`, ditambah ESLint.
2. Multi-stage `docker build` menggunakan `event_management/Dockerfile`.
3. `docker push` image ke Artifact Registry (`asia-southeast2-docker.pkg.dev/YOUR_GCP_PROJECT_ID/campus-events/campus-events`).
4. `gcloud run deploy` ke service `campus-events` dengan service account `campus-events-run`, env vars GCP, dan secret `JWT_SECRET`.
5. `gcloud functions deploy` (Gen2) untuk `campus-events-scheduled-worker` dan `campus-events-domain-worker`.

### Langkah 8.2 — Set `CLIENT_URL` & `APP_URL` di Cloud Run

Setelah deploy selesai, arahkan `CLIENT_URL` dan `APP_URL` ke URL publik layanan Anda (URL Cloud Run atau URL custom domain Load Balancer jika memakai Cloud Armor) agar CORS, cookie `httpOnly`, Stripe redirect, dan URL verifikasi sertifikat bekerja dengan benar:

```powershell
$RUN_URL = gcloud run services describe campus-events --region=asia-southeast2 --format="value(status.url)"
gcloud run services update campus-events `
  --region=asia-southeast2 `
  --update-env-vars="CLIENT_URL=$RUN_URL,APP_URL=$RUN_URL"
```

---

## 9. Setup CI/CD Otomatis (GitHub Actions & GitHub → Cloud Build Trigger)

### A. Menghubungkan GitHub → Cloud Build (Auto-Deploy pada Push ke `main`)

1. Buka **Google Cloud Console → Cloud Build → Repositories** (region `asia-southeast2`), buat host connection GitHub (**2nd gen**) lalu klik **Link repository** ke `ProyekCloudComp`.
2. Ambil resource name repository 2nd-gen Anda:
   ```powershell
   gcloud builds connections list --region=asia-southeast2 --project=YOUR_GCP_PROJECT_ID
   gcloud builds repositories list --region=asia-southeast2 --connection=NAMA_CONNECTION --project=YOUR_GCP_PROJECT_ID
   ```
3. Edit `infra/terraform/terraform.tfvars`:
   ```hcl
   enable_github_trigger = true
   cloudbuild_repository = "projects/YOUR_GCP_PROJECT_ID/locations/asia-southeast2/connections/NAMA_CONNECTION/repositories/NAMA_REPO"
   ```
   *(Atau jika Anda memakai koneksi GitHub **1st gen**, kosongkan `cloudbuild_repository`, isi `github_owner` & `github_repo`, dan set `cloudbuild_trigger_location = "global"` bila koneksinya dibuat di `global`.)*
4. Jalankan kembali `terraform apply` di folder `infra/terraform/`.
   Setiap push ke branch `main` kini otomatis memicu `cloudbuild.yaml`.

### B. Mengaktifkan GitHub Actions Workflows

1. **CI Pipeline (`.github/workflows/ci.yml`)**:
   Sudah aktif otomatis untuk setiap push dan pull request tanpa memerlukan secret (menjalankan test, lint, build Vite, dan validasi format/sintaks Terraform).

2. **Terraform CD Workflow (`.github/workflows/terraform.yml`)**:
   Untuk mengaktifkan plan/apply otomatis dari GitHub Actions:
   - Buat sebuah bucket Cloud Storage untuk menyimpan Terraform remote state (`tfstate`).
   - Di GitHub Repository, buka **Settings → Secrets and variables → Actions** dan tambahkan:
     - **Variables**:
       - `GCP_PROJECT_ID` = ID project GCP Anda
       - `TF_STATE_BUCKET` = nama bucket GCS state Terraform *(opsional namun sangat disarankan)*
     - **Secrets**:
       - `GCP_SA_KEY` = isi JSON key Service Account GCP yang memiliki izin provisioning Terraform

---

## 10. Bootstrap Admin Awal & Verifikasi End-to-End

### Langkah 10.1 — Buat Akun Admin Awal di Cloud Firestore

Pastikan `FIRESTORE_EMULATOR_HOST=""` di `event_management/server/.env` (dan di PowerShell) agar script terhubung ke **Cloud Firestore** di GCP, bukan emulator lokal.

Jalankan dari lingkungan terpercaya (laptop Anda dengan ADC atau `$env:GOOGLE_APPLICATION_CREDENTIALS` yang memiliki akses Firestore):

```powershell
cd event_management
$env:FIRESTORE_EMULATOR_HOST=""
$env:DATA_BACKEND="firestore"
$env:GOOGLE_CLOUD_PROJECT="YOUR_GCP_PROJECT_ID"
$env:ADMIN_EMAIL="admin@campus.edu"
$env:ADMIN_PASSWORD="GantiDenganPasswordKuat123!"
$env:ADMIN_NAME="Campus Admin"
npm run db:seed
```

Hapus environment variable sensitif setelah selesai:

```powershell
Remove-Item Env:ADMIN_PASSWORD
```

### Langkah 10.2 — Checklist Verifikasi Fitur di Production

1. **Cloud Run & Readiness**:
   Buka `https://<CLOUD_RUN_URL>/api/ready` dan pastikan status `"ready"` dengan integrasi:
   - `database`: `"firestore"`
   - `storage`: `"gcs"`
   - `ai`: `"vertex-ai (gemini-4-hydrogen)"`
   - `pubsub`: `"pubsub"`
   - `secrets`: `"cloud-run-env"`
2. **Firestore & RBAC**:
   Daftar akun Student baru di `/login`, ajukan akses Organizer di `/organize/apply`, login sebagai Admin di `/admin`, lalu **Approve** pengajuan Organizer.
3. **Gemini on Vertex AI**:
   Login sebagai Organizer di `/organize`, isi judul event, buka panel **Vertex AI · Gemini**, lalu klik **Generate description** dan pastikan deskripsi event berhasil digenerate.
4. **Cloud Storage (Event Posters)**:
   Upload poster (JPEG/PNG/WebP ≤ 5 MB) saat membuat event, submit event, approve sebagai Admin, dan pastikan poster tampil di halaman publik `/events` (dimuat melalui `/api/media/posters/...` dari GCS bucket privat).
5. **Pub/Sub + Cloud Scheduler + Cloud Functions Gen2**:
   Di halaman `/admin`, klik tombol **Run reminder job (Pub/Sub)** (atau tunggu jadwal Cloud Scheduler setiap jam), lalu verifikasi log eksekusi worker di Cloud Functions:

```powershell
gcloud functions logs read campus-events-scheduled-worker --gen2 --region=asia-southeast2 --limit=20
gcloud functions logs read campus-events-domain-worker --gen2 --region=asia-southeast2 --limit=20
```

---

## 11. Troubleshooting Umum

| Masalah | Penyebab Umum | Solusi |
|---|---|---|
| Login berhasil (200) tetapi langsung ter-logout saat reload di Cloud Run | `CLIENT_URL` tidak cocok dengan URL browser, atau akses via HTTP padahal `secure: true` cookie aktif di `production` | Set `CLIENT_URL` & `APP_URL` persis ke URL `https://...` yang dibuka di browser (tanpa `/` di akhir). |
| Error Firestore `The query requires an index` | Composite index baru selesai didefinisikan dan masih proses build di GCP | Tunggu beberapa menit sampai semua index berstatus `READY` di **GCP Console → Firestore → Indexes**. |
| Error permission saat `cloudbuild.yaml` menjalankan `gcloud run deploy` / `gcloud functions deploy` | Pada beberapa project GCP baru, Cloud Build memakai Compute Engine default SA (`PROJECT_NUMBER-compute@developer.gserviceaccount.com`) alih-alih `@cloudbuild.gserviceaccount.com` | Pastikan `terraform apply` sudah berjalan, dan jika Cloud Build memakai Compute Engine default SA, berikan role `roles/run.admin`, `roles/cloudfunctions.developer`, `roles/iam.serviceAccountUser`, dan `roles/artifactregistry.writer` ke SA tersebut. |
| Error Vertex AI endpoint / model not found | Endpoint regional dipakai untuk model/API Gemini 4 Interactions | Pastikan `VERTEX_AI_LOCATION="global"` dan `VERTEX_AI_MODEL="gemini-4-hydrogen"`, serta API `aiplatform.googleapis.com` aktif dan SA `campus-events-run` memiliki role `roles/aiplatform.user`. |
| Build Docker atau push Artifact Registry gagal karena belum ada repo | `cloudbuild.yaml` dijalankan sebelum `terraform apply` | Jalankan `terraform apply` di `infra/terraform/` terlebih dahulu sebelum `gcloud builds submit`. |
