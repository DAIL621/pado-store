
## 2026-12-17 Carrier completion synchronization
- Added authenticated Delivery Tracker adapter, signed per-order callbacks, server-side recheck, atomic delivered transition and history; no Aligo sends.
- Register on shipped order edits; Vercel daily 00:00 UTC renews 48-hour webhook registrations. Failures return non-success and registration errors are logged.
- Tests: normalization/evidence/error tests passed; transaction rollback test passed for mismatched waybill and duplicate completion; anonymous/authenticated RPC execution denied; TypeScript and webpack build passed.
- Live CJ API authentication passed; known waybill remains OUT_FOR_DELIVERY. Existing website order was already delivered, and was not changed.
- Free credentials expire 2027-01-07 16:26 KST. Renewal required. End-to-end actual carrier completion remains unobserved.

