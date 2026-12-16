# Production Security Checklist

**Application:** TransitIQ  
**Status:** Baseline initialized in Phase 1.

- [ ] `ENVIRONMENT=production` and `DEBUG=False` enforced
- [ ] Non-default `SECRET_KEY`, `POSTGRES_PASSWORD`, `MENDIX_API_KEY` configured
- [ ] `COOKIE_SECURE=True` and HTTPS/TLS termination configured
- [ ] `ALLOWED_ORIGINS` and `ALLOWED_HOSTS` restricted to production domains (no wildcards)
- [ ] `NOTIFICATION_CALLBACK_SECRET` configured for provider delivery callbacks
- [ ] Phase 2–13 security assessment findings reviewed and P0/P1 items remediated
