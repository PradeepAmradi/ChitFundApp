# Backend HTTP parity report

**Verdict (2026-12-05): all 17 named API method/path combinations matched in the exercised scenarios.** The [differential suite](./test_http.py) passed **84/84 cases on H2** and **87/87 on PostgreSQL 15**. The PostgreSQL result uses the same explicit pool setting on both hosts; the default pool did not reliably pass. Parity here means matching observable responses, not that every legacy endpoint works as intended.

| Evidence | Result |
| --- | --- |
| Independent Ktor and ASP.NET Core processes, isolated H2 databases | `PASS: 84 differential HTTP cases (H2)` |
| Independent hosts, separate fresh PostgreSQL databases | Same 84 cases passed |
| PostgreSQL cutover and rollback, using the **same** database | 3 additional cases passed: .NET accepted a Ktor-issued JWT and read its user profile; .NET read the member's existing chit; Ktor read a new chit written by .NET |
| Build and packaging | Backend/shared JVM tests passed. .NET Release build: zero warnings and errors. The final Docker image served `/api` and the worker-backed OAuth provider list. |
| Not part of the passing result | Live identity-provider accounts, Azure deployment, browser UI automation, load testing and long-duration expiry. The repository-wide Gradle build/lint requires an Android SDK, which was unavailable in this environment. |

## What changed

The [ASP.NET Core host](../dotnet/Program.cs) owns HTTP routing, status codes, response envelopes, redirects, CORS, security headers, rate limits and static files. It calls a [JVM service worker](../src/jvmMain/kotlin/com/chitfund/backend/worker/ServiceWorker.kt) over private process pipes. The worker does **not** start an HTTP listener. The [Ktor routes](../src/jvmMain/kotlin/com/chitfund/backend/routes) are still independently runnable for comparison or rollback.

No new database, SQL implementation, schema, migration, seed, or data copy was introduced. Both hosts use the original [Exposed tables](../src/jvmMain/kotlin/com/chitfund/backend/db/Schema.kt), [database initialization](../src/jvmMain/kotlin/com/chitfund/backend/plugins/Databases.kt), JDBC drivers, Hikari pool and service transactions. The existing OAuth account transaction and request validators were made callable by both hosts. OTPs and pending OAuth states/codes remain process-local, as before: finish pending logins or restart them after a cutover. Persisted accounts, chits and memberships do not need migration; retain the same `JWT_SECRET`.

## Endpoint matrix

Paths beginning with `/auth`, `/users` or `/chits` below are relative to `/api/v1`. Each row was exercised against both servers.

| Method | Path | Compared behavior |
| --- | --- | --- |
| GET | `/api` (absolute) | `200`, identical plain-text version banner |
| GET | `/health` (absolute) | `404`, empty body under the default request headers; see below |
| POST | `/auth/login` | Email and mobile login `200`; missing identity, invalid mobile, malformed JSON and unsupported request media type return empty `404` |
| POST | `/auth/verify-otp` | Valid OTP `200` with user and signed tokens; wrong, missing-from-store or replayed OTP `400` |
| POST | `/auth/refresh` | Invalid token or access token `401`; valid refresh token `200` **without a token body** |
| GET | `/auth/oauth/providers` | `200` with provider order, flags and optional authorization URLs; default limit returns `429` |
| GET | `/auth/oauth/google` | Disabled `503`; enabled `302` with correct callback, state and S256 challenge |
| GET | `/auth/oauth/google/callback` | Cancellation, missing/invalid state and provider mismatch redirect to an error; successful callback redirects with a one-time code |
| GET | `/auth/oauth/microsoft` | Disabled `503`; enabled `302` with Microsoft scopes, callback and PKCE parameters |
| GET | `/auth/oauth/microsoft/callback` | Error-description handling, missing/invalid state, provider mismatch and successful one-time code redirect |
| POST | `/auth/oauth/exchange` | Malformed body `400`; invalid or reused code `401`; valid code `200`, linked account and usable JWT for each provider |
| GET | `/users/profile` | Missing credentials `401`; valid session returns the stored profile `200`, including after cutover |
| GET | `/chits` | Invalid credentials `401`; empty list, moderator's list and joined member's list `200` |
| POST | `/chits` | Unauthenticated `401`; rejected amount/enum `404`; valid chit `201`, including 64-bit amount, payout method and computed end month |
| GET | `/chits/{id}` | Public detail `200`; absent or malformed ID `404` with error envelope |
| POST | `/chits/{id}/invite` | Unauthenticated `401`; unknown user/duplicate `400`; successful invitation `200` |
| POST | `/chits/{id}/join` | Unauthenticated `401`; no invitation/duplicate join `400`; successful join `200` and visible in member's list |

The suite also compares the HTML, CSS and JavaScript bytes, static fallback, path case, trailing slash, wrong method, response content negotiation, allowed/denied origins and preflights, security headers and optional HSTS. It compares JSON objects/arrays rather than whitespace. Generated UUIDs are validated and bound across subsequent requests; JWT signatures, subjects, issuer, audience, type and expiry intervals are checked. Creation timestamps are parsed rather than compared across runs. Transport-specific headers (e.g. `Server`, `Date`, ETags), header ordering and JSON indentation are not part of the verdict.

## Findings that matter before rollout

1. **Use `/api`, not `/health`, to identify a running HTTP host.** The reference health handler cannot serialize its mixed string/integer map. Ktor returns an empty `404`; the port preserves it. Neither endpoint proves database readiness.
2. **Successful refresh does not return replacement tokens.** Ktor selects `200` before serialization of the token pair fails. The port preserves the empty response rather than silently changing the client contract. Similarly, several request-deserialization and validation errors surface as `404` rather than `400`. Fixing these behaviors should be a separate, explicit contract change.
3. **Default PostgreSQL pool behavior is not certified.** Before applying any test override, both hosts independently produced `Cannot change transaction isolation level in the middle of a transaction.` The existing non-autocommit pool validates a connection using `SELECT 1`; an open internal transaction can prevent Exposed from setting the isolation level. In one paired run the missing-chit requests returned different error bodies depending on connection timing. The passing PostgreSQL run sets `isolateInternalQueries=true` using Hikari's supported `-Dhikaricp.configurationFile=...` option on **both** JVMs ([test properties](./hikari.properties)). This was **not** applied to production code or Compose. Evaluate the pool configuration on the target database before rollout.
4. **OAuth verification was offline.** Both apps ran the real PKCE/state, callback, account-linking, code-consumption and JWT paths. Only Google's and Microsoft's token/user-info responses used a [test-only transport](../src/jvmTest/kotlin/com/chitfund/backend/parity/ProviderFixture.kt), which checks the submitted verifier against the authorization challenge. The fixture is not in the production JAR or image. Real tenant credentials, consent and registered public callback URLs still require deployment verification.

## Reproduce

From the repository root, with JDK 17 on `PATH` and in `JAVA_HOME`, .NET SDK 10, Python 3 and (for PostgreSQL) Docker:

```bash
./gradlew :backend:parityFixtureJar :backend:jvmTest :shared:jvmTest
dotnet build backend/dotnet -c Release
python3 backend/parity/test_http.py
python3 backend/parity/test_http.py --postgres
```

The runner starts its own loopback hosts and disposable databases, reads only its own development OTP logs, and tears everything down. It does not accept a production URL or run against a developer's existing database. The longer login/chit scenario raises the auth and sensitive-operation limits identically; a separate run exercises the default auth limit. Rebuild the .NET project after modifying web assets so both hosts serve the same revision.
