# IronForge Gym Management System - Presentation Guide

## Project Overview
IronForge is a full-stack gym management system with Member, Trainer, and Admin portals. This presentation build demonstrates secure Razorpay-style payment flow in an **isolated local demonstration mode** (mocked gateway, no real money, no external payment requests).

## Required Software
- Windows 10/11
- Node.js (v20+ recommended; project tested with v20.18.0)
- npm
- MongoDB Community Server (mongod) available on PATH or installed at %LOCALAPPDATA%\Programs\mongodb\bin\mongod.exe
- Modern browser (Microsoft Edge/Chrome)

## One-Click Launch (Recommended)
From repository root: C:\gym_site

1. Double-click start-demo.bat  
   OR run PowerShell:
   `powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\start-demo.ps1
   `
2. Wait until the window shows “PRESENTATION DEMO IS LIVE!”
3. Open: http://localhost:5173

The launcher starts:
- Isolated local MongoDB (if not already running on 127.0.0.1:27017)
- Demo backend: http://localhost:5000
- Frontend Vite server: http://localhost:5173

## Demonstration Login Credentials
| Role | Email | Password |
|---|---|---|
| Admin | admin@ironforge.test | Admin@123 |
| Member | member@ironforge.test | Member@123 |
| Trainer | trainer@ironforge.test | Trainer@123 |

## Member Payment Demonstration Procedure
1. Open http://localhost:5173 and sign in as **Member** (or use “Member” quick-fill button).
2. On Member Dashboard, click **Renew / Upgrade Membership Tier**.
3. Select a membership plan.
4. In Step 2, confirm all 5 payment options are visible:
   - Credit Card
   - Debit Card
   - UPI / Scan QR
   - Netbanking
   - Digital Wallet
5. Select a method (e.g., UPI / Scan QR) and click **Continue to Razorpay**.
6. In the **DEMONSTRATION PAYMENT MODE** mocked gateway window, click **Complete Demo Payment (...)**.
7. Confirm success message and membership activation/update on dashboard.
8. Scroll to **Membership Billing & Payments** to confirm transaction appears in payment history. Click **Receipt** if needed.
9. Refresh the page and confirm payment/membership state persists.

## Automatic Membership Activation Demonstration
- After demo payment completion, the UI shows payment confirmed/active state.
- Member plan, access remaining, and billing records update automatically.
- This uses server-side verification/fulfillment logic against the isolated mocked gateway.

## Administrative Payment Verification Procedure
1. Log out member (user menu -> Logout/Sign out). 
2. Log in as **Admin**.
3. Open **Payments & Billing** tab.
4. Locate the new transaction (REC-...).
5. Verify amount, status, method, and membership details.
6. Verify **Verification Provenance**/method provenance is displayed (e.g., Gateway Verified / Offline Recorded / Unverified/Legacy as applicable).

## Demonstration Mode vs Real Razorpay Payments
- **Demo mode**: DEMO_PAYMENT_MODE=true, isolated local DB mongodb://127.0.0.1:27017/gym_demo_presentation, mocked Razorpay gateway adapter, **no external payment requests, no real money charged**.
- Demo mode is blocked from production/non-isolated environments by server-side guards.
- **Real Razorpay mode** requires valid live/test merchant credentials, webhook configuration, and production-safe deployment settings. Simulated payments must **not** be presented as real-money transactions.

## Basic Troubleshooting
- **Port already in use (5000/5173/27017)**: Close old demo windows/processes, then rerun launcher.
- **MongoDB not found**: Install MongoDB Community Server or ensure mongod.exe is on PATH / in %LOCALAPPDATA%\Programs\mongodb\bin.
- **Backend unhealthy**: Check server\demo_backend.err.log and server\demo_backend.out.log (if manually launched).
- **Frontend not loading**: Check client\demo_frontend.err.log / .out.log; ensure 
pm install was run in client and server.
- **Login fails**: Confirm backend is running on http://localhost:5000/api/health and use seeded credentials above.
- **Demo payment not appearing**: Click “Check Payment Status/Verify Status” in billing if shown; refresh page.

## Safe Shutdown Procedure
1. In the launcher PowerShell window, press **Ctrl+C**.
2. Confirm frontend/backend processes stop.
3. If launcher started MongoDB for demo, it will be stopped by the launcher cleanup; if you started MongoDB manually, stop that process only.

## Known Limitations
- Local demo uses mocked payment gateway; no real Razorpay checkout/network calls.
- Production deployment, live Razorpay credentials/webhooks, and final production security hardening are separate from presentation readiness.
- Frontend dependency audit reports 2 moderate React Router advisories; route allowlist mitigation exists, but full dependency remediation should be evaluated before production.
- Automated browser checks for checkout cancellation and duplicate-submit idempotency were not fully re-executed in-browser during this closure run; backend regression tests cover related payment safety.

## 3–5 Minute Presentation Sequence
1. **Project intro (20s)**: IronForge full-stack gym management; secure payment lifecycle.
2. **Member login (20s)**: Sign in as member and show dashboard.
3. **Plan selection (30s)**: Open renew/upgrade, select plan.
4. **Five payment options (30s)**: Show Credit Card, Debit Card, UPI/QR, Netbanking, Digital Wallet; point out demo mode banner.
5. **Demo payment completion (45s)**: Complete mocked UPI payment.
6. **Automatic activation (30s)**: Show active membership and payment history/receipt; refresh to confirm persistence.
7. **Admin verification (45s)**: Login as admin, open Payments & Billing, show transaction amount/status/method/provenance.
8. **Security/recovery architecture (30s)**: Server-authoritative verification, idempotent fulfillment, webhook/recovery worker design, demo isolated from production.
