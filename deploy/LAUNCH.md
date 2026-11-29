# Production launch checklist

Use `deploy/SELF-HOST.md` to bring up the one-VPS stack. Before opening ArkBot Cloud to public signup:

- Configure Supabase Google/email auth, redirects and production email delivery.
- Set the app and processor secrets in the correct containers; keep the platform API key in the processor only.
- Keep beta invites enabled and platform generation disabled until spending limits have been tested.
- Run offline release checks and the read-only HTTP smoke workflow.
- Test signup, recovery, cross-account project isolation, private assets and deletion behavior.
- Run one attended, budget-limited generation and one Blender-backed AI edit. Confirm Blender cleans up and the job resumes safely after restart.
- Verify mobile/desktop navigation, original-photo comparison, read-only share link and third-party-site embed.
- Enable Stripe only after test-mode checkout, webhook idempotency, credit reservation/refund and account-isolation checks pass.
- Back up both persistent volumes and perform a restore drill before accepting customers.
- Publish support, privacy, retention, terms, photo-rights and estimated-dimension disclosures.

Self-hosted installs can use BYOK without ArkBot Cloud billing. ChatGPT Pro remains a developer-local connection and is never a public server credential.
