# Self-host ArkBot on one VPS

ArkBot runs as one small Compose stack: the web/API app, the isolated Blender processor, and Caddy for HTTPS. The app stores project metadata and generated files in the persistent `arkbot-data` volume. Blender job state lives in `arkbot-runtime`. Run one app and one processor replica per installation; this file-backed store is not a multi-node database. Stripe credentials are only passed to the app; the platform OpenAI key is only passed to the processor.

The source repository does not bundle customer photos or curated demo scenes. A fresh install starts with an empty gallery; add only photos/models you have permission to publish.

## Requirements

- A Linux VPS with Docker Engine and the Docker Compose plugin.
- A VPS with 4 vCPU and 16 GB RAM for a low-volume Blender processor and the web app together. The processor is capped at 8 GB by default. More simultaneous work needs more capacity or additional processors after moving storage to a shared service.
- A domain with DNS A/AAAA records pointing to the VPS. Allow inbound TCP 80/443 and UDP 443.
- A Supabase project for Google and email/password sign-in. The ArkBot app uses Supabase Auth; project records and binary assets stay on the VPS volume.
- An OpenAI API key from each user (BYOK), or your own processor-side key if you want to fund generations. The ChatGPT Pro subscription bridge is owner-local development functionality and is not a public service credential.

## Install

1. Clone this repository onto the VPS.
2. Copy `deploy/.env.example` to `deploy/.env` and fill in the domain, public URL, Supabase settings and two independent random secrets. Keep invite-only mode on while configuring the service.
3. In Supabase, set the site's URL and add `https://YOUR_DOMAIN/**` to the allowed redirect URLs. Configure Google OAuth credentials and email/password delivery in Supabase. Login callbacks return to `/login`.
4. Start the stack from the repository root:

   ```sh
   docker compose --env-file deploy/.env -f deploy/compose.self-host.yml up -d --build
   ```

5. Open `https://YOUR_DOMAIN`. Caddy obtains and renews the TLS certificate. Check `docker compose --env-file deploy/.env -f deploy/compose.self-host.yml ps` and the app's `/healthz` endpoint.

To stop the services while preserving data, run the same Compose command with `down`. Do not add `-v` unless you intend to delete the database and uploaded/generated files.

## Run a private BYOK instance

The example configuration leaves platform-funded generation disabled and leaves Stripe unset. Users can provide their own OpenAI API key in ArkBot. To allow access, either turn off `ARKBOT_BETA_REQUIRE_INVITE` for a private trusted deployment or use the existing beta invite management script with the private admin token. Keep account sign-in required on an internet-facing server.

To fund generations from the installation owner's OpenAI account, set `ARKBOT_OPENAI_API_KEY` and a small positive `ARKBOT_PLATFORM_DAILY_LIMIT`. Provider use is metered per task, but an in-flight model request can exceed a configured threshold. Start with a low limit and monitor provider billing.

To accept subscriptions, set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, then configure the Stripe webhook endpoint as `https://YOUR_DOMAIN/api/billing/stripe/webhook`. Leave Stripe blank if you only want to test BYOK or invited platform-funded generation.

## Backups and upgrades

Back up both named volumes (`arkbot-data` and `arkbot-runtime`) before upgrades. The first contains accounts, project metadata, billing ledgers, uploaded references and scene files; the second contains processor keys and recoverable job state. Encrypt backups, restrict access, and test restoring them. Losing `arkbot-runtime` can make queued encrypted BYOK jobs unrecoverable.

Update source, then rebuild with the same Compose command. Keep the existing volumes and secrets. Do not run multiple app replicas: filesystem compare-and-swap and the billing ledger currently assume one app process.

## Limits

This is the deliberately small first self-hosted deployment, not a high-availability architecture. Authentication uses the operator's Supabase project. Object data is filesystem-backed; it is not PostgreSQL and does not support multiple app replicas. Before scaling horizontally, migrate account/project/job/credit records to a transactional database and media to shared object storage. Blender remains an isolated process with no public inbound port.
