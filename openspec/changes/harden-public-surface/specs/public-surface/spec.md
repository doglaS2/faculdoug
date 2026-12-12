## ADDED Requirements

### Requirement: Security Response Headers

The server SHALL send `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin` and `Permissions-Policy: camera=(), microphone=(self), geolocation=()` on every response, including redirects, client errors, responses rejected by the request security checks and unhandled-error responses. Every response that is not the app page SHALL carry `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`.

#### Scenario: API response carries the headers

- **WHEN** a client sends a valid `GET /api/health`
- **THEN** the response carries every header listed above
- **AND** its `Content-Security-Policy` is `default-src 'none'; frame-ancestors 'none'`

#### Scenario: Rejected request carries the headers

- **WHEN** a request arrives with a `Host` outside the allowed list and is answered with 403
- **THEN** the 403 response carries every header listed above and `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`

#### Scenario: Google callback redirect carries the headers

- **WHEN** the browser returns to `GET /api/google/callback` without a valid student session
- **THEN** the response is a 302 to `/app/configuracoes?google=erro`
- **AND** it carries every header listed above and `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`

#### Scenario: Unhandled error carries the headers

- **WHEN** a route throws and the error handler answers 500
- **THEN** the 500 response carries every header listed above and `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`

#### Scenario: Microphone stays available to the app itself

- **WHEN** any response is served
- **THEN** its `Permissions-Policy` allows the microphone only for the same origin and blocks camera and geolocation

### Requirement: App Page Content Security Policy

The server SHALL answer `/`, `/index.html` and every SPA fallback path, including `/login`, `/admin` and `/app/*`, with the app page and the `Content-Security-Policy` `default-src 'self'; script-src 'self' <one 'sha256-…' source per inline script>; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: cid: https:; media-src blob:; font-src 'self' data:; connect-src 'self'; frame-src blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; manifest-src 'self'; worker-src 'none'`. The hashes SHALL be computed from the HTML served in that response, with CR and CRLF normalized to LF. The policy SHALL NOT allow `'unsafe-inline'` or `'unsafe-eval'` for scripts.

#### Scenario: Inline theme scripts are allowed by hash

- **WHEN** the browser loads `/app`
- **THEN** the `script-src` directive lists `'self'` and one `'sha256-…'` source per inline script of the served HTML
- **AND** the theme script runs before first paint

#### Scenario: Every SPA path gets the page policy

- **WHEN** a client fetches `/`, `/index.html`, `/login`, `/admin` or `/app/qualquer`
- **THEN** the response is 200 and its `Content-Security-Policy` equals the page policy computed from its body

#### Scenario: App navigation raises no violation

- **WHEN** any end-to-end test of the suite runs, including sign-in, sign-out, admin sign-in with TOTP, the Google connection round trip, assignment submission, reading an e-mail and opening a dialog
- **THEN** the browser console of the test session records no Content Security Policy violation other than the e-mail frame's own block of remote images before "Mostrar imagens"

#### Scenario: Attachment previews are allowed

- **WHEN** the app shows an image, audio, video or PDF preview from a `blob:` URL, or an e-mail frame with a `cid:` or `data:` image
- **THEN** the page policy allows it through `img-src`, `media-src` and `frame-src`

### Requirement: Strict Transport Security On Public Host

The server SHALL send `Strict-Transport-Security: max-age=31536000` only when a public origin is configured and the request `Host` equals the public origin host, whatever that host is. Without a public origin it SHALL NOT send that header for any host.

#### Scenario: Public host gets HSTS

- **GIVEN** the public origin `https://faculdoug.exemplo.ts.net`
- **WHEN** a request arrives with `Host: faculdoug.exemplo.ts.net`
- **THEN** the response carries `Strict-Transport-Security: max-age=31536000`

#### Scenario: Public host outside ts.net gets HSTS

- **GIVEN** the public origin `https://faculdoug.exemplo.org`
- **WHEN** a request arrives with `Host: faculdoug.exemplo.org`
- **THEN** the response carries `Strict-Transport-Security: max-age=31536000`

#### Scenario: Local host gets no HSTS

- **GIVEN** the public origin `https://faculdoug.exemplo.ts.net`
- **WHEN** a request arrives with `Host: 127.0.0.1:4317`
- **THEN** the response has no `Strict-Transport-Security` header

#### Scenario: No public origin means no HSTS

- **GIVEN** no public origin
- **WHEN** a request arrives with `Host: 127.0.0.1:4317` or `Host: faculdoug.exemplo.ts.net`
- **THEN** the response has no `Strict-Transport-Security` header

### Requirement: Link Preview Metadata

The app page SHALL carry a meta description, Open Graph title, description, type, site name and locale tags, and a `summary_large_image` Twitter card. When a public origin is configured, the server SHALL add absolute `og:url`, `og:image` and `twitter:image` tags pointing to that origin and the `og:image` type, width, height and alt tags right after `og:image`, and the image SHALL be a 1200×630 PNG served at `/og-image.png`.

#### Scenario: Preview tags with public origin

- **GIVEN** the public origin `https://faculdoug.exemplo.ts.net`
- **WHEN** a crawler fetches `/`
- **THEN** the HTML contains `og:image` with `https://faculdoug.exemplo.ts.net/og-image.png` and `og:url` with `https://faculdoug.exemplo.ts.net/`
- **AND** `/og-image.png` answers 200 with `image/png`

#### Scenario: No absolute tags without public origin

- **GIVEN** no public origin
- **WHEN** a client fetches `/`
- **THEN** the HTML equals the built `index.html`, with no `og:image`, `og:url` or `twitter:image` tag

### Requirement: Crawler Policy

The server SHALL serve `/robots.txt` as `text/plain`, allowing `/apple-touch-icon.png` and disallowing `/app`, `/api`, `/admin` and `/login` for every user agent.

#### Scenario: robots.txt is served

- **WHEN** a crawler fetches `/robots.txt`
- **THEN** the response is 200 with a `text/plain` content type
- **AND** the body allows `/apple-touch-icon.png` and disallows `/app`, `/api`, `/admin` and `/login` for `User-agent: *`
