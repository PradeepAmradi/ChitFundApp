"""Differential HTTP E2E. Starts both real hosts; never accepts a production URL/database."""
import argparse
from contextlib import ExitStack, contextmanager
from dataclasses import dataclass
from datetime import datetime
import base64
import hashlib
import hmac
import http.client
import json
import os
from pathlib import Path
import re
import secrets
import signal
import socket
import subprocess
import tempfile
import time
from urllib.parse import parse_qs, urlsplit
from uuid import UUID


ROOT = Path(__file__).resolve().parents[2]
JAR = ROOT / "backend/build/libs/chitfund-backend.jar"
FIXTURE = JAR.with_name("parity-fixture.jar")
DLL = ROOT / "backend/dotnet/bin/Release/net10.0/ChitFund.Web.dll"
SECURITY = ("x-content-type-options", "x-frame-options", "x-xss-protection", "referrer-policy",
            "permissions-policy", "content-security-policy", "x-permitted-cross-domain-policies",
            "strict-transport-security", "vary", "access-control-allow-origin",
            "access-control-allow-credentials", "access-control-allow-methods",
            "access-control-allow-headers", "access-control-max-age")
SECRET = secrets.token_hex(32)


@contextmanager
def databases(postgres):
    if not postgres:
        yield [{"DATABASE_URL": "jdbc:h2:mem:parity;DB_CLOSE_DELAY=-1"}] * 2
        return
    env = {**os.environ, "POSTGRES_PASSWORD": secrets.token_hex(24)}
    cid = subprocess.check_output(["docker", "run", "--rm", "-d", "-e", "POSTGRES_PASSWORD",
                                   "-p", "127.0.0.1::5432", "postgres:15"], env=env, text=True).strip()
    try:
        port = subprocess.check_output(["docker", "port", cid, "5432/tcp"], text=True).strip().split(":")[-1]
        # TCP readiness avoids the temporary Unix-socket server during initdb.
        for _ in range(120):
            if subprocess.run(["docker", "exec", cid, "pg_isready", "-h", "127.0.0.1", "-U", "postgres"],
                              stdout=subprocess.DEVNULL).returncode == 0:
                break
            time.sleep(.5)
        else:
            raise TimeoutError("PostgreSQL did not start")
        configs = []
        for name in ("reference", "candidate"):
            subprocess.run(["docker", "exec", cid, "createdb", "-U", "postgres", name], check=True)
            configs.append({"DATABASE_URL": f"jdbc:postgresql://127.0.0.1:{port}/{name}",
                            "DATABASE_USER": "postgres", "DATABASE_PASSWORD": env["POSTGRES_PASSWORD"],
                            "JAVA_TOOL_OPTIONS": f'-Dhikaricp.configurationFile="{ROOT / "backend/parity/hikari.properties"}"'})
        yield configs
    finally:
        subprocess.run(["docker", "stop", cid], check=True, stdout=subprocess.DEVNULL)


@dataclass
class Response:
    status: int
    body: object
    headers: dict


class Server:
    def __init__(self, port, log):
        self.port, self.log = port, log
        self.values = {}

    def request(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=15)
        try:
            if isinstance(body, dict):
                body = json.dumps(body)
            conn.request(method, path, body, {"Content-Type": "application/json", **(headers or {})})
            r = conn.getresponse()
            data = r.read()
            h = {k.lower(): v for k, v in r.getheaders()}
            if "application/json" in h.get("content-type", ""):
                data = json.loads(data)
            return Response(r.status, data, h)
        finally:
            conn.close()

    def otp(self, identity):
        match = re.findall(r"Generated OTP for " + re.escape(identity) + r": (\d{6})", self.log.read_text())
        assert match, "Development OTP was not issued"
        return match[-1]

    def resolve(self, x):
        if isinstance(x, dict):
            return {k: self.resolve(v) for k, v in x.items()}
        if isinstance(x, str):
            for k, v in self.values.items():
                x = x.replace("{" + k + "}", v)
        return x


@contextmanager
def server(kind, database, directory, **settings):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}"
    # Allowlist inherited settings so developer credentials and production configuration never leak in.
    env = {k: os.environ[k] for k in ("PATH", "HOME", "JAVA_HOME", "DOTNET_ROOT", "LANG") if k in os.environ}
    env.update(database, HOST="127.0.0.1", PORT=str(port), ASPNETCORE_URLS=url, JWT_SECRET=SECRET,
               FRONTEND_URL="https://frontend.example.test", **settings)
    log = Path(directory) / f"{kind}-{port}.log"
    command = ["java", "-jar", env.get("CHITFUND_SERVICE_JAR", str(JAR))] if kind == "Ktor" else ["dotnet", str(DLL)]
    with log.open("wb") as out:
        p = subprocess.Popen(command, cwd=ROOT, env=env, stdout=out, stderr=subprocess.STDOUT, start_new_session=True)
        host = Server(port, log)
        try:
            for _ in range(240):
                if p.poll() is not None:
                    raise RuntimeError(f"{kind} exited before readiness (exit {p.returncode})")
                try:
                    if host.request("GET", "/api").status == 200:
                        break
                except OSError:
                    pass
                time.sleep(.25)
            else:
                raise TimeoutError(f"{kind} did not start")
            yield host
        finally:
            if p.poll() is None:
                os.killpg(p.pid, signal.SIGTERM)
                try:
                    p.wait(timeout=12)
                except subprocess.TimeoutExpired:
                    os.killpg(p.pid, signal.SIGKILL)
                    p.wait()


def token(raw, subject, kind):
    head, payload, signature = raw.split(".")
    sig = hmac.new(SECRET.encode(), f"{head}.{payload}".encode(), hashlib.sha256).digest()
    assert hmac.compare_digest(base64.urlsafe_b64encode(sig).decode().rstrip("="), signature)
    claims = json.loads(base64.urlsafe_b64decode(payload + "=="))
    assert claims["sub"] == subject and claims["type"] == kind and claims["iss"] == "chitfund-app"
    assert claims["aud"] == "chitfund-users"
    assert claims["exp"] - claims["iat"] == {"access": 900, "refresh": 604800}[kind]


def canonical(data, values):
    if isinstance(data, list):
        return [canonical(v, values) for v in data]
    if isinstance(data, dict):
        out = {}
        for key, value in data.items():
            if key == "createdAt":
                datetime.fromisoformat(value)
                out[key] = "<timestamp>"
            else:
                out[key] = canonical(value, values)
        return out
    if isinstance(data, str):
        for k, v in values.items():
            if data == v:
                return "{" + k + "}"
    return data


class Compare:
    def __init__(self, servers):
        self.servers, self.count = servers, 0

    def check(self, label, method, path, status, body=None, headers=None, capture=None):
        results = []
        for host in self.servers:
            r = host.request(method, host.resolve(path), host.resolve(body), host.resolve(headers))
            assert r.status == status, f"{label}: expected {status}, got {r.status} at {host.log.stem.split('-')[0]}"
            if capture:
                capture(host, r)
            # Charset spelling and JSON indentation are not contract differences.
            media = r.headers.get("content-type", "").lower().replace(" ", "")
            if media.startswith("application/json"):
                media = "application/json"
            results.append((canonical(r.body, host.values), media, r.headers.get("location"),
                            {k: r.headers.get(k) for k in SECURITY}))
        for i, field in enumerate(("body", "media type", "redirect", "security/CORS headers")):
            if results[0][i] != results[1][i]:
                # Never include raw tokens, OTPs or database messages in failed-test output.
                detail = f": {results[0][i]} != {results[1][i]}" if i in (1, 3) else ""
                raise AssertionError(f"{label}: different {field}{detail}")
        self.count += 1
        print(f"  PASS {label} [{status}]", flush=True)


def flows(pair):
    q = pair.check
    auth = "/api/v1/auth"
    chits = "/api/v1/chits"
    profile = "/api/v1/users/profile"
    bearer = {"Authorization": "Bearer {owner.access}"}
    member = {"Authorization": "Bearer {member.access}"}
    q("API banner", "GET", "/api", 200)
    q("health wire contract", "GET", "/health", 404)
    for path in ("/", "/index.html", "/css/styles.css", "/js/app.js", "/not-a-page", "/API/v1/chits"):
        q("static " + path, "GET", path, 200)
    q("trailing slash", "GET", chits + "/", 404)
    q("wrong method", "PUT", chits, 405)
    q("not acceptable", "GET", chits, 406, headers={"Accept": "text/plain"})
    q("profile without credentials", "GET", profile, 401)
    q("invalid bearer", "GET", chits, 401, headers={"Authorization": "Bearer invalid"})
    q("create without credentials", "POST", chits, 401, {})
    for action in ("invite", "join"):
        q(action + " without credentials", "POST", chits + "/missing/" + action, 401, {})
    q("unknown ID", "GET", chits + "/00000000-0000-0000-0000-000000000000", 404)
    q("malformed ID", "GET", chits + "/invalid", 404)
    q("missing login identity", "POST", auth + "/login", 404, {})
    q("malformed JSON", "POST", auth + "/login", 404, "{")
    q("unsupported body type", "POST", auth + "/login", 404, "{}", {"Content-Type": "text/plain"})
    q("invalid mobile format", "POST", auth + "/login", 404, {"mobile": "123"})
    q("OTP not issued", "POST", auth + "/verify-otp", 400, {"email": "none@example.test", "otp": "000000"})
    q("invalid refresh", "POST", auth + "/refresh", 401, {"refreshToken": "invalid"})
    for role, ident in (("owner", {"email": "owner@example.test"}), ("member", {"mobile": "9876543210"})):
        q(role + " login", "POST", auth + "/login", 200, {**ident, "irrelevant": True})
        for host in pair.servers:
            host.values["otp"] = host.otp(next(iter(ident.values())))
        q(role + " wrong OTP", "POST", auth + "/verify-otp", 400, {**ident, "otp": "000000"})

        def session(host, response):
            user = response.body["user"]["id"]
            UUID(user)
            host.values[role] = user
            for field, kind in (("token", "access"), ("refreshToken", "refresh")):
                raw = response.body[field]
                token(raw, user, kind)
                host.values[f"{role}.{kind}"] = raw

        q(role + " verify OTP", "POST", auth + "/verify-otp", 200, {**ident, "otp": "{otp}"}, capture=session)
        q(role + " OTP replay", "POST", auth + "/verify-otp", 400, {**ident, "otp": "{otp}"})
    q("authenticated profile", "GET", profile, 200, headers=bearer)
    q("valid refresh wire contract", "POST", auth + "/refresh", 200, {"refreshToken": "{owner.refresh}"})
    q("access token cannot refresh", "POST", auth + "/refresh", 401, {"refreshToken": "{owner.access}"})
    q("empty chit list", "GET", chits, 200, headers=bearer)
    chit = {"name": "Parity chit", "fundAmount": 5000000000, "tenure": 12, "memberCount": 5,
            "startMonth": "2026-12", "payoutMethod": "VOTING"}
    q("amount below minimum", "POST", chits, 404, {**chit, "fundAmount": 9999999}, bearer)
    q("invalid payout enum", "POST", chits, 404, {**chit, "payoutMethod": "UNKNOWN"}, bearer)

    def created(host, response):
        d = response.body["data"]
        assert d["endMonth"] == "2027-11" and d["moderatorId"] == host.values["owner"]
        assert all(d[k] == v for k, v in chit.items()) and d["status"] == "OPEN"
        UUID(d["id"])
        host.values["chit"] = d["id"]

    q("create chit", "POST", chits, 201, chit, bearer, created)
    path = chits + "/{chit}"
    q("public chit detail", "GET", path, 200)
    def sees_chit(host, response):
        assert [d["id"] for d in response.body["data"]] == [host.values["chit"]]
    q("owner sees chit", "GET", chits, 200, headers=bearer, capture=sees_chit)
    join = {"chitId": "{chit}"}
    invite = {**join, "mobile": "9876543210"}
    q("uninvited join", "POST", path + "/join", 400, join, member)
    q("unknown invitee", "POST", path + "/invite", 400, {**join, "email": "absent@example.test"}, bearer)
    q("invite member", "POST", path + "/invite", 200, invite, bearer)
    q("duplicate invitation", "POST", path + "/invite", 400, invite, bearer)
    q("join chit", "POST", path + "/join", 200, join, member)
    q("duplicate join", "POST", path + "/join", 400, join, member)
    q("member sees chit", "GET", chits, 200, headers=member, capture=sees_chit)
    oauth = auth + "/oauth"
    q("disabled provider list", "GET", oauth + "/providers", 200)
    for provider in ("google", "microsoft"):
        path = oauth + "/" + provider
        q(provider + " disabled", "GET", path, 503)
        q(provider + " cancellation", "GET", path + "/callback?error=denied%21&error_description=not+now%28ok%29", 302)
        q(provider + " missing state", "GET", path + "/callback", 302)
        q(provider + " invalid state", "GET", path + "/callback?code=test&state=invalid", 302)
    q("invalid exchange", "POST", oauth + "/exchange", 401, {"code": "invalid"})
    q("malformed exchange", "POST", oauth + "/exchange", 400, {})
    q("allowed origin", "GET", "/api", 200, headers={"Origin": "http://localhost:3000"})
    q("disallowed origin", "GET", "/api", 403, headers={"Origin": "https://elsewhere.example.test"})
    q("preflight", "OPTIONS", chits, 200, headers={"Origin": "http://localhost:3000",
      "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "Authorization,Content-Type"})
    q("invalid preflight", "OPTIONS", chits, 403, headers={"Origin": "http://localhost:3000",
      "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "Other"})


def configured(pair):
    oauth = "/api/v1/auth/oauth"
    pair.check("enabled provider list", "GET", oauth + "/providers", 200)
    for provider, authority in (("google", "accounts.google.com"), ("microsoft", "login.microsoftonline.com")):
        def redirect(host, response):
            url = urlsplit(response.headers["location"])
            params = parse_qs(url.query)
            assert url.scheme == "https" and url.netloc == authority
            assert params["redirect_uri"] == ["https://backend.example.test" + oauth + "/" + provider + "/callback"]
            for k in ("state", "code_challenge"):
                val, = params[k]
                assert re.fullmatch("[A-Za-z0-9_-]{43}", val)
                host.values[k] = val
                response.headers["location"] = response.headers["location"].replace(val, "{" + k + "}")
            assert params["code_challenge_method"] == ["S256"]
        pair.check(provider + " authorization redirect", "GET", oauth + "/" + provider, 302,
                   headers={"X-Forwarded-Host": "backend.example.test", "X-Forwarded-Proto": "https"}, capture=redirect)
        other = "google" if provider == "microsoft" else "microsoft"
        pair.check(provider + " state bound to provider", "GET", oauth + "/" + other + "/callback?state={state}&code=test", 302)
        pair.check(provider + " fresh authorization", "GET", oauth + "/" + provider, 302,
                   headers={"X-Forwarded-Host": "backend.example.test", "X-Forwarded-Proto": "https"}, capture=redirect)

        def callback(host, response):
            location = response.headers["location"]
            match = re.fullmatch(r"https://frontend\.example\.test/#oauth-callback=([A-Za-z0-9_-]{43})", location)
            assert match, f"{provider} did not issue an exchange code"
            host.values["exchange"] = match[1]
            response.headers["location"] = location.replace(match[1], "{exchange}")

        pair.check(provider + " successful callback", "GET", oauth + "/" + provider + "/callback?state={state}&code={code_challenge}",
                   302, headers={"X-Forwarded-Host": "backend.example.test", "X-Forwarded-Proto": "https"}, capture=callback)

        def exchanged(host, response):
            user = response.body["user"]
            UUID(user["id"])
            assert user["email"] == "owner@example.test" and user["name"] == "Parity Owner"
            assert user["id"] == host.values.setdefault("oauthUser", user["id"])
            for field, kind in (("token", "access"), ("refreshToken", "refresh")):
                raw = response.body[field]
                token(raw, user["id"], kind)
                host.values["oauth." + kind] = raw

        pair.check(provider + " exchange and account link", "POST", oauth + "/exchange", 200,
                   {"code": "{exchange}"}, capture=exchanged)
        pair.check(provider + " exchange replay", "POST", oauth + "/exchange", 401, {"code": "{exchange}"})
        pair.check(provider + " session profile", "GET", "/api/v1/users/profile", 200,
                   headers={"Authorization": "Bearer {oauth.access}"})
    for i in range(6):
        pair.check(f"default auth rate limit request {i + 1}", "GET", oauth + "/providers", 200 if i < 4 else 429)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--postgres", action="store_true", help="use fresh PostgreSQL 15 databases instead of H2")
    args = parser.parse_args()
    if not FIXTURE.is_file() or not JAR.is_file() or not DLL.is_file():
        parser.error("Build :backend:parityFixtureJar and dotnet build backend/dotnet -c Release first")
    total = 0
    with tempfile.TemporaryDirectory() as directory, databases(args.postgres) as configs:
        with ExitStack() as stack:
            hosts = [stack.enter_context(server(kind, db, directory, RATE_LIMIT_AUTH="100", RATE_LIMIT_SENSITIVE="100"))
                     for kind, db in zip(("Ktor", ".NET"), configs)]
            pair = Compare(hosts)
            flows(pair)
            total += pair.count
            if args.postgres:
                # Run the new host against data AND tokens actually produced by the reference.
                with server(".NET", configs[0], directory) as cutover:
                    cutover.values.update(hosts[0].values)
                    switch = Compare([hosts[0], cutover])
                    switch.check("cutover profile and Ktor JWT", "GET", "/api/v1/users/profile", 200,
                                 headers={"Authorization": "Bearer {owner.access}"})
                    switch.check("cutover membership and chit", "GET", "/api/v1/chits", 200,
                                 headers={"Authorization": "Bearer {member.access}"})
                    new = cutover.request("POST", "/api/v1/chits", {"name": "After cutover", "fundAmount": 10000000,
                        "tenure": 6, "memberCount": 5, "startMonth": "2027-01", "payoutMethod": "RANDOM"},
                        cutover.resolve({"Authorization": "Bearer {owner.access}"}))
                    assert new.status == 201
                    switch.check("Ktor reads .NET write on rollback", "GET", "/api/v1/chits/" + new.body["data"]["id"], 200)
                    total += switch.count
        with ExitStack() as stack:
            settings = {f"{p}_CLIENT_{s}": "parity-fixture" for p in ("GOOGLE", "MICROSOFT") for s in ("ID", "SECRET")}
            pair = Compare([stack.enter_context(server(kind, db, directory, SSL_ENABLED="true",
                                                       CHITFUND_SERVICE_JAR=str(FIXTURE), **settings))
                            for kind, db in zip(("Ktor", ".NET"), configs)])
            configured(pair)
            total += pair.count
    print(f"PASS: {total} differential HTTP cases ({'PostgreSQL 15' if args.postgres else 'H2'})")


if __name__ == "__main__":
    main()
