# Authentication setup

ArkBot currently uses Supabase Auth for Google and email/password login. Every self-hosted installation needs its own Supabase project; ArkBot Cloud uses a separately managed project. Project metadata and scene files are stored by the ArkBot app, not in Supabase Storage.

1. Copy the HTTPS project URL and **publishable** key into `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. Never put a service-role key in the app environment.
2. Set the Supabase Site URL to your public ArkBot origin, such as `https://arkbot.example.com`.
3. Add only the required app redirects: `/auth/callback` and `/reset-password` on that origin. Add localhost redirects only for local auth testing.
4. Configure Google OAuth with the callback URL shown in Supabase's Google provider settings. This Supabase callback is different from ArkBot's `/auth/callback` page.
5. Enable email/password and configure production SMTP before opening signup and recovery.

Validate Google login, confirmed email signup, password login, recovery, reset and sign-out in a real browser. Confirm that a second account cannot read another user's projects or private files. Offline tests do not verify OAuth credentials, email delivery or Supabase availability.
