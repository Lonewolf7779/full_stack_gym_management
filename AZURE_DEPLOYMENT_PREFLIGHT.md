# Azure Deployment Preflight (Directive 005A/005B)

## Scope
This document covers controlled production preparation for IronForge backend (Azure App Service) and frontend (Azure Static Web Apps). It does **not** execute deployment, migration, webhook creation, or live transactions.

## Verified Azure Context (owner-provided)
- App Service: `ironforge-gym-website`
- Runtime: Node 24 LTS
- Startup command: empty (must be set; see below)
- HTTPS only: enabled
- Minimum TLS: 1.2
- SCM Basic Auth: disabled
- FTP Basic Auth: disabled
- Deployment slots: unavailable
- Always On: unavailable
- GitHub Deployment Center: not connected
- Env present (names only): `NODE_ENV`, `CLIENT_URL`, `MONGODB_URI`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- Webhook form prepared, not submitted

## 1) Node 24 Compatibility
- **Repo runtime metadata**: `server/package.json` has no `engines.node`; dependencies are common Express/Mongoose/Razorpay stack. No Node 24-specific API usage identified in reviewed startup/payment paths.
- **Local execution verification**: Performed on Node **v20.18.0** (Node 24 not installed in this environment). 
  - `client`: `npm run build` PASS (Vite build succeeded; chunk-size warning only).
  - `server`: `node test_payment_recovery_worker.js` PASS **21/21**.
- **Conclusion**: **Compatibility not fully runtime-verified on Node 24 in this environment.** Treat as preflight PASS-with-caveat; run same tests on Node 24 in CI/Azure staging before production cutover.

## 2) Backend Deployment Workflow (Prepared, Manual Only)
- Path: `.github/workflows/deploy-backend-azure.yml`
- Trigger: `workflow_dispatch` only, requires input `confirm_production=DEPLOY`; `concurrency` prevents overlapping runs.
- Auth: **OIDC via `azure/login@v2`** (no publish profile/basic auth).
- Artifact: zips `server/src`, `server/package.json`, `server/package-lock.json`, `server/.deployment` only; excludes frontend, `.env`, data, logs, demo artifacts.
- **Not triggered by push**. Do not run until Azure OIDC and env vars are confirmed.

## 3) Required GitHub Secrets / OIDC Configuration (Names Only)
### GitHub Actions secrets (for OIDC)
- `AZURE_CLIENT_ID`
- `AZURE_TENANT_ID`
- `AZURE_SUBSCRIPTION_ID`

### Azure OIDC setup (owner action)
1. Create/choose Entra ID App Registration for GitHub Actions.
2. Add Federated Credential for repo `Lonewolf7779/full_stack_gym_management`, environment/branch/workflow subject as per chosen policy (recommend environment `production` or restrict to `fix/secure-razorpay-payments`/manual workflow).
3. Grant App Registration role on App Service: at minimum `Website Contributor` (or least-privilege custom role) scoped to `ironforge-gym-website`.
4. Keep SCM Basic Auth/FTP Basic Auth disabled.
5. Add GitHub secrets above; create GitHub Environment `production` with required reviewers.

## 4) Exact Azure Startup Command / Build Config
- **Startup Command (Azure App Service > Configuration > General settings):**
  ```bash
  node src/server.js
  ```
- **Build config**: `SCM_DO_BUILD_DURING_DEPLOYMENT=true` (already in `server/.deployment`). Oryx/build should run in `/home/site/wwwroot` with `package.json`; workflow installs prod deps in artifact. Ensure App Service app setting `WEBSITE_RUN_FROM_PACKAGE=1` only if using zip deploy package semantics as intended (azure/webapps-deploy supports zip; verify current setting).
- **Working directory**: deployment artifact root must contain `package.json` and `src/server.js` (workflow packages this layout).

## 5) Exact Supported Razorpay Webhook Events (from committed handler)
Inspected `server/src/controllers/paymentController.js` (`handleWebhook`):

| Event | Supported | Behavior |
|---|---:|---|
| `payment.captured` | **Yes** | Signature + raw-body verified; fetches gateway payment; validates; confirms/fulfills idempotently. |
| `payment.failed` | **Yes** | Only transitions `pending -> failed`; never downgrades paid. |
| `order.paid` | **Yes** | Treated like captured/paid reconciliation path with gateway verification. |
| `refund.processed` | **Yes** | Fetches authoritative payment from Razorpay; validates amount/currency/order; idempotent full/partial refund handling. |
| `refund.created` | **Handled** | Same refund reconciliation path as `refund.processed` (safe/idempotent). |
| `payment.refunded` | **Handled** | Same refund reconciliation path. |
| Other events | Ignored | Recorded as ignored/processed safely; no unsafe fulfillment. |

**Recommendation**: Configure Razorpay webhook for `payment.captured`, `payment.failed`, `order.paid`, `refund.processed`. Optionally include `refund.created`, `payment.refunded` only if needed; handler already tolerates them. **Do not create/activate webhook in this directive.**

## 6) Database Preflight Instructions (Read-Only)
1. **Do not run on production DB from dev machine without approved secure access; prefer Azure-approved run against read replica/snapshot.**
2. Backup/snapshot production MongoDB before any migration/reconciliation.
3. Run read-only audit:
   ```bash
   # Set MONGODB_URI to approved READ target only in secure shell; do not echo/store
   node src/scripts/reconcileHistoricalPayments.js
   node src/scripts/reconcileHistoricalPayments.js --json > reconcile-report.json
   ```
4. Script safety: uses `find().lean()`, `readPreference: secondaryPreferred`, `autoIndex:false`; no create/update/delete. Review for duplicates, synthetic IDs, missing gateway evidence, fulfillment metadata, affected members.
5. **Index migration prerequisites**: `Payment` has partial unique indexes on `razorpayOrderId`, `razorpayPaymentId`. Resolve duplicate groups before enforcing/creating indexes in production. `WebhookEvent`/`RecoveryLock`/other schema indexes should be validated in staging.
6. Do not run demo seed scripts against production.

## 7) Demonstration Mode Production Safety
- `server/src/services/demoGatewayRuntime.js`: hard-blocks demo unless `DEMO_PAYMENT_MODE=true`, `NODE_ENV=test`, isolated localhost/demo/test Mongo URI, and non-live Razorpay key. `authorizeIsolatedDemoOrder` returns 404 when not isolated demo mode.
- `startDemoServer.js` is demo-only script; not used by production startup.
- **Production requirement**: `DEMO_PAYMENT_MODE` absent/false, `NODE_ENV=production`, no demo env, no test gateway adapter. 

## 8) Frontend Dependency Advisories / Release Impact
- `client` prod audit: **2 moderate** issues reported via `react-router` advisories (open redirect / constructor injection / tab-char redirect normalization variants, per npm audit JSON). Current app is Vite SPA, not using SSR hydration/deserialization features implicated by one advisory; open-redirect mitigations/route allowlist exist per prior reports.
- **Assessment**: **Not an immediate payment/data-integrity blocker for controlled demo-style release**, but **should be remediated before broad production exposure**. Upgrade to patched `react-router-dom`/`react-router` versions and retest routing/auth redirects.

## 9) Coordinated Deployment Sequence (No Slots / No Always On)
1. **Pre-deploy**: confirm env vars/names, webhook secret present, `DEMO_PAYMENT_MODE` unset, startup command set, OIDC configured. Take DB backup.
2. **Backend first** (manual workflow_dispatch after approval): deploy, verify `/api/health`, auth, CORS, payment config endpoint fails closed appropriately, webhook endpoint signature behavior, no demo endpoints.
3. **Frontend after backend healthy**: merge to `main` only when backend compatible; SWA workflow deploys. Vite `VITE_API_URL` currently points to existing backend URL - compatible if API unchanged.
4. **Post-deploy**: smoke test, then controlled small-value live Razorpay test only when owner explicitly authorizes.
5. **Always On unavailable**: background recovery worker/process continuity is **not guaranteed**; do not rely on in-process worker for critical recovery on free/basic plan behavior. Keep `ENABLE_PAYMENT_RECOVERY` off initially or accept best-effort only; prefer webhook/idempotent reconciliation and manual/admin reconciliation runbook.

## 10) Rollback / Payment-Disable Procedure
- **Rollback**: redeploy previous known-good backend artifact/commit via manual workflow; restore frontend by reverting `main`/redeploying prior SWA build. No deployment slots - expect brief downtime/cold start.
- **DB**: restore from backup only if necessary; avoid destructive restores without incident review.
- **Payment-disable (safe kill switch)**: remove/invalidate Razorpay env vars (`RAZORPAY_KEY_ID/SECRET/WEBHOOK_SECRET`) or set placeholders to force gateway config fail-closed; keep app running for non-payment features. Do **not** restore legacy insecure payment implementation. Optionally block `/api/payments/create-order`, `/verify`, `/webhook` at App Gateway/WAF if available.
- **Webhook**: leave uncreated/disabled until verified; if created later, disable in Razorpay dashboard on incident.

## 11) Azure Steps Owner Must Perform
1. Set App Service startup command: `node src/server.js`.
2. Confirm env vars (names above) and ensure `DEMO_PAYMENT_MODE` is not set. Keep `ENABLE_PAYMENT_RECOVERY` unset/false until validated.
3. Configure GitHub OIDC Entra app + federated credential + role assignment; add GitHub secrets `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`; create protected `production` environment.
4. Review and approve `.github/workflows/deploy-backend-azure.yml`; run manually only after preflight passes.
5. Run DB read-only reconciliation against approved read target/snapshot; resolve duplicates before any index enforcement.
6. Create Razorpay webhook only after deployment verified: URL `https://ironforge-gym-website-hgfjduajdcdfgvh2.centralindia-01.azurewebsites.net/api/payments/webhook`, events `payment.captured,payment.failed,order.paid,refund.processed` (optional `refund.created,payment.refunded`), secret matches `RAZORPAY_WEBHOOK_SECRET`.
7. Perform controlled live ₹ small transaction only with explicit authorization.
