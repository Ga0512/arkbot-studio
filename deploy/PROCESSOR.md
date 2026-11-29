# Blender processor

The public processor runs in the `processor` service of `deploy/compose.self-host.yml`. It polls the app over HTTPS and exposes no inbound Blender port. Keep exactly one processor per filesystem-backed installation.

The container pins Blender 4.5.9, runs isolated per-job Blender processes and installs no local neural depth/pose model. MoGe runs through a cloud endpoint. Public generations use GPT-6 Astra through the reviewed Blender MCP path; there is no automatic model or funding fallback.

The processor receives only its worker token, optional platform OpenAI key, daily allowance and API usage budgets. Stripe and Supabase credentials stay in the app container. Check `docker compose --env-file deploy/.env -f deploy/compose.self-host.yml logs processor` for health and job errors; never print environment variables or private key files.

Resource caps default to 4 CPUs and 8 GB for the processor. Adjust them to the host size. Monitor queue age, RAM, disk space, provider spend and failed jobs. Back up `arkbot-runtime`: it contains encrypted BYOK job state and the processor's keypair. Do not run two processors against the same file-backed app.

For owner-local development, use `scripts/start-pro.ps1` from the workstation. Its authenticated Codex Pro connector and local MCP routes must stay on loopback and must not be copied into the public service.
