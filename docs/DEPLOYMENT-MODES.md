# ArkBot: open source and hosted service

The public repository contains the application and Blender processor. Both self-hosted ArkBot and ArkBot Cloud run this same codebase.

| Capability | Self-hosted | ArkBot Cloud |
|---|---|---|
| Web app, API, Blender/MCP processor | Operator runs the Compose stack | ArkBot operates the Compose stack |
| Sign-in | Operator configures their Supabase Auth project | ArkBot configures its Supabase Auth project |
| Scene storage | Persistent local Docker volume | ArkBot-managed persistent volume, with backups |
| AI funding | User API key by default; operator may configure a platform key | BYOK plus explicitly configured ArkBot-funded plans |
| Payments | Off by default; operator may configure Stripe | ArkBot configures Stripe, plans and credit limits |
| ChatGPT Pro | Not a server credential; owner-local testing only | Never used for customer processing |

Self-hosting does not depend on ArkBot's hosted account, storage or billing services. Cloud-specific signup, plans and payment settings are selected through environment configuration; the product UI and generation code remain shared. Do not add a hidden provider fallback or expose server keys to browser code.

The current hosted beta still needs a public VPS/domain, a configured Supabase project, processor credentials and operational checks. A working local build or Compose file is not evidence that those external services are live.
