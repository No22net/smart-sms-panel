# Security

Report vulnerabilities privately through github.com/No22net (security advisory or direct message), not in public issues.
Design guarantees worth testing: server-side coupon validation, atomic one-time redemption, consent + sticky opt-out, no raw IP/user-agent storage, secrets only in environment variables, constant-time comparison for cron/webhook secrets, API keys never present in error text, admin API denied by default until `authorizeAdmin` is implemented.
