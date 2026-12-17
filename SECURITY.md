# Security

## Reporting

Open a private security advisory on GitHub or contact the repository owner.
Do not open a public issue with exploit details.

## Production checklist

- Set `API_TOKEN` and use HTTPS in front of the gateway.
- Set `OPENCODE_SERVER_PASSWORD` for the upstream server.
- Restrict CORS with `CORS_ORIGIN`.
- Do not expose `/v1/browser/sessions/:id/evaluate` to untrusted clients.
- Run the gateway in a sandbox/container if browser sessions need isolation.
- Rate-limit at a reverse proxy.
