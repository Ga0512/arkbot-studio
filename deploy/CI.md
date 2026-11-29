# Continuous integration and release checks

The repository includes GitHub Actions for offline release checks, desktop/mobile browser fixtures, processor-image build checks and optional read-only production smoke checks. Configure `ARKBOT_PUBLIC_URL` as a repository variable to enable the scheduled smoke workflow. The workflow does not submit generations or make payments.

## Local validation

```sh
npm ci
npm run test:release
npx playwright install chromium
npm run test:e2e
```

The tests use temporary synthetic data. They do not validate real OAuth, email delivery, Blender image rendering, API billing or production WebGL on physical devices. Run one attended, budget-limited generation and edit after configuring a staging deployment.

## Rollout

1. Back up `arkbot-data` and `arkbot-runtime` before upgrades.
2. Build the same commit tested by CI and deploy it with the existing secrets and named volumes.
3. Check `/healthz`, sign-in, a private project, one generation, one edit, a read-only share and an HTML embed.
4. Verify private files remain inaccessible to signed-out and other-account sessions.
5. Keep generation invite-only and platform-funded generation disabled until spend limits, support and restore procedures are ready.

A code rollback does not undo changes to stored project data or payments. Never include `.env`, uploads, customer scenes, runtime keys or generated provider logs in CI artifacts.
