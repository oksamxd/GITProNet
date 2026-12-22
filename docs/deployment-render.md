# Deploying GITProNet on Render (Free Tier + Auth0 + Cloudflare R2)

This guide walks through hosting GITProNet online using the included [`render.yaml`](../render.yaml) Blueprint, **Auth0** (free tier OIDC), and **Cloudflare R2** (free tier S3-compatible object storage) on Render's `*.onrender.com` URLs with a same-origin `/api/*` Next.js proxy.

---

## Architecture Overview

- **`gitpronet-web`** (Next.js App Router, Render Free Web Service): Serves the UI and proxies `/api/*` to `gitpronet-api` via `next.config.ts` rewrites (`NEXT_PUBLIC_API_BASE_URL=/api/v1`). Because all API requests and OIDC callbacks go through `gitpronet-web`, `HttpOnly` session cookies and CSRF tokens work cleanly as **same-origin** cookies on `*.onrender.com` across all browsers (including Safari).
- **`gitpronet-api`** (NestJS API, Render Free Web Service): Runs `prisma migrate deploy` and the idempotent reference seed (`prisma seed`) on boot, then serves `/api/v1/*`. Runs with `NODE_ENV=staging` on Render Free tier because Render Free does not support Background Workers or Private Services (ClamAV).
- **`gitpronet-db`** (Render Managed PostgreSQL, Free): Stores all 73 models and 12 migrations.

> **Free-tier notes:**
>
> 1. Render Free web services spin down after 15 minutes of inactivity; the first request after idle takes ~30–60 seconds to wake up.
> 2. Render Free PostgreSQL databases expire after 30 days unless upgraded to a paid Postgres plan (or pointed to an external free-tier Postgres such as Neon/Supabase via `DATABASE_URL`).
> 3. The Background Worker health tile on the home page will show **Unavailable** until you add `gitpronet-worker` on a paid Render plan; core auth, registration, admin review, and member profile workflows work without it.

---

## Step 1: Set Up Auth0 (Free OIDC Identity Provider)

1. Sign up / log in at [auth0.com](https://auth0.com) (Free plan).
2. Go to **Applications → Applications → Create Application**:
   - **Name:** `GITProNet`
   - **Application Type:** **Regular Web Applications**
3. Open the **Settings** tab and note:
   - **Domain** (e.g., `dev-xxxxxx.us.auth0.com`) → Your `OIDC_ISSUER_URL` is `https://dev-xxxxxx.us.auth0.com/` (include `https://`).
   - **Client ID** → `OIDC_CLIENT_ID`
   - **Client Secret** → `OIDC_CLIENT_SECRET`
4. Keep this tab open — after Render creates `gitpronet-web` in Step 3, add your exact Render URL (`https://<your-web-service>.onrender.com`) to Auth0:
   - **Allowed Callback URLs:** `https://<your-web-service>.onrender.com/api/v1/auth/callback`
   - **Allowed Logout URLs:** `https://<your-web-service>.onrender.com`
   - **Allowed Web Origins:** `https://<your-web-service>.onrender.com`
   - Click **Save Changes**.

---

## Step 2: Set Up Cloudflare R2 (Free S3-Compatible Storage)

1. Sign up / log in at [dash.cloudflare.com](https://dash.cloudflare.com) and open **R2 Object Storage**.
2. Click **Create bucket**:
   - **Bucket name:** e.g. `gitpronet-documents` → `STORAGE_BUCKET`
   - Keep public access **disabled** (GITProNet serves files exclusively via short-lived presigned URLs).
3. Go to **R2 → Overview → Manage R2 API Tokens → Create API token**:
   - **Permissions:** Object Read & Write
   - **Specify bucket(s):** Select `gitpronet-documents`
   - Copy:
     - **Access Key ID** → `STORAGE_ACCESS_KEY_ID`
     - **Secret Access Key** → `STORAGE_SECRET_ACCESS_KEY`
     - **S3 API Endpoint** (`https://<ACCOUNT_ID>.r2.cloudflarestorage.com`) → `STORAGE_ENDPOINT`
4. Configure **CORS Policy** on your R2 bucket (**Bucket → Settings → CORS Policy → Add CORS policy**) so browsers can upload directly via presigned `PUT` URLs (replace `<your-web-service>` with your actual Render web URL after Step 3):
   ```json
   [
     {
       "AllowedOrigins": ["https://<your-web-service>.onrender.com"],
       "AllowedMethods": ["GET", "PUT", "HEAD"],
       "AllowedHeaders": ["*"],
       "ExposeHeaders": ["ETag"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

---

## Step 3: Deploy Blueprint on Render

1. Log in at [dashboard.render.com](https://dashboard.render.com).
2. Click **New + → Blueprint**.
3. Connect your GitHub account and select **`oksamxd/GITProNet`** (branch `main`).
4. Render detects `render.yaml` and prompts for the unsynced environment variables on **`gitpronet-api`**:
   - `FRONTEND_URL`: `https://gitpronet-web.onrender.com` (update if Render appends a suffix to your web service name)
   - `CORS_ORIGIN`: `https://gitpronet-web.onrender.com` (exact same origin as `FRONTEND_URL`, no trailing slash)
   - `OIDC_ISSUER_URL`: `https://<your-auth0-domain>/`
   - `OIDC_CLIENT_ID`: from Auth0
   - `OIDC_CLIENT_SECRET`: from Auth0
   - `OIDC_REDIRECT_URI`: `https://gitpronet-web.onrender.com/api/v1/auth/callback`
   - `STORAGE_BUCKET`: your R2 bucket name (e.g. `gitpronet-documents`)
   - `STORAGE_ENDPOINT`: `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`
   - `STORAGE_ACCESS_KEY_ID`: from R2 API token
   - `STORAGE_SECRET_ACCESS_KEY`: from R2 API token
5. Click **Apply** to create `gitpronet-db`, `gitpronet-api`, and `gitpronet-web`.
6. Once deployed, confirm the exact assigned URL of `gitpronet-web` (e.g. `https://gitpronet-web-xxxx.onrender.com`):
   - If Render added a suffix, update `FRONTEND_URL`, `CORS_ORIGIN`, and `OIDC_REDIRECT_URI` on `gitpronet-api`.
   - Paste that exact URL into **Auth0 Allowed Callback/Logout/Web Origins** (Step 1.4) and **Cloudflare R2 CORS Policy** (Step 2.4).

---

## Step 4: Verify Live Deployment

1. Open `https://<your-web-service>.onrender.com`.
2. Confirm **NestJS API** and **PostgreSQL** tiles report **Healthy** (the first hit may take ~30–60s if waking from idle).
3. Click **Sign In**, complete Auth0 login, and confirm you return authenticated to GITProNet.
4. Confirm Swagger API docs load at `https://<your-web-service>.onrender.com/api/v1/docs`.

---

## Step 5: Grant Yourself `GLOBAL_ADMIN` Access

After signing in via Auth0 for the first time, GITProNet automatically creates your `Person` record. To access `/admin`, grant yourself `GLOBAL_ADMIN` once using your Render Postgres **External Database URL** (`psql "<EXTERNAL_DATABASE_URL>"`):

```sql
INSERT INTO role_assignments (
  id,
  person_id,
  role_code,
  granted_by_person_id,
  reason,
  start_date,
  status,
  created_at,
  updated_at
)
SELECT
  gen_random_uuid(),
  p.id,
  'GLOBAL_ADMIN',
  p.id,
  'Initial platform administrator bootstrap',
  NOW(),
  'ACTIVE',
  NOW(),
  NOW()
FROM persons p
ORDER BY p.created_at ASC
LIMIT 1;
```

Sign out and sign back in to refresh your session permissions.

---

## Upgrading Later to Full Production (`NODE_ENV=production`)

When moving from Free tier to paid Render plans:

1. Upgrade `gitpronet-db`, `gitpronet-api`, and `gitpronet-web` to Starter+ plans.
2. Add a Render **Background Worker** (`gitpronet-worker`) running `pnpm --filter @gitpronet/worker start`.
3. Add a Render **Private Service** running ClamAV (`clamav/clamav:stable`, port `3310`) and set `MALWARE_SCANNER_PROVIDER=clamav`, `CLAMAV_HOST=gitpronet-clamav`, and `REGISTRATION_REQUIRE_CLEAN_SCAN=true`.
4. Provision a dedicated `gitpronet_app` (`LOGIN NOSUPERUSER NOBYPASSRLS`) PostgreSQL role for runtime `DATABASE_URL` and keep elevated credentials only for migrations.
5. Switch `gitpronet-api` to `NODE_ENV=production` and `ENABLE_SWAGGER=false`.
