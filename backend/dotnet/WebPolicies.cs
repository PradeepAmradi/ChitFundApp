using Microsoft.Extensions.Caching.Memory;

static class WebPolicies
{
    private static readonly HashSet<string> Origins = new(StringComparer.OrdinalIgnoreCase)
    {
        "http://localhost:3000", "http://localhost:8080", "http://127.0.0.1:8080", "http://127.0.0.1:3000",
        "https://chitfund-webapp.azurewebsites.net", "https://app.chitfund.com", "https://chitfund-app.com"
    };

    public static void UseWebPolicies(this WebApplication app)
    {
        var counters = new MemoryCache(new MemoryCacheOptions());
        app.Lifetime.ApplicationStopped.Register(counters.Dispose);
        var global = Limit("GLOBAL", 100);
        var auth = Limit("AUTH", 5);
        var api = Limit("API", 50);
        var sensitive = Limit("SENSITIVE", 3);
        var ssl = bool.TryParse(Environment.GetEnvironmentVariable("SSL_ENABLED"), out var enabled) && enabled;
        app.Use(async (c, next) =>
        {
            var h = c.Response.Headers;
            h["X-Content-Type-Options"] = "nosniff";
            h["X-Frame-Options"] = "DENY";
            h["X-XSS-Protection"] = "1; mode=block";
            h["Referrer-Policy"] = "strict-origin-when-cross-origin";
            h["Permissions-Policy"] = "geolocation=(), microphone=(), camera=()";
            h["X-Permitted-Cross-Domain-Policies"] = "none";
            h["Content-Security-Policy"] = "default-src 'self'; script-src 'self' 'unsafe-inline' cdnjs.cloudflare.com; "
                + "style-src 'self' 'unsafe-inline' cdnjs.cloudflare.com fonts.googleapis.com; img-src 'self' data: https:; "
                + "connect-src 'self' localhost:8080 chitfund-webapp.azurewebsites.net; font-src 'self' cdnjs.cloudflare.com fonts.gstatic.com; "
                + "form-action 'self' accounts.google.com login.microsoftonline.com; object-src 'none'; base-uri 'self'";
            if (ssl) h["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains; preload";
            h.Vary = "Origin";
            var origin = c.Request.Headers.Origin.ToString();
            if (origin.Length > 0 && origin != $"{c.Request.Scheme}://{c.Request.Host}")
            {
                if (!Origins.Contains(origin)) { c.Response.StatusCode = 403; return; }
                if (HttpMethods.IsOptions(c.Request.Method))
                {
                    var method = c.Request.Headers.AccessControlRequestMethod.ToString();
                    var headers = c.Request.Headers.AccessControlRequestHeaders.ToString().Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
                    if (method is not ("GET" or "POST" or "HEAD" or "PUT" or "DELETE" or "PATCH" or "OPTIONS")
                        || headers.Any(k => !AllowedHeaders.Contains(k))) { c.Response.StatusCode = 403; return; }
                    h.AccessControlAllowMethods = "DELETE, OPTIONS, PATCH, PUT";
                    h.AccessControlAllowHeaders = "Authorization, Content-Type";
                    h.AccessControlMaxAge = "86400";
                    h.AccessControlAllowOrigin = origin;
                    h.AccessControlAllowCredentials = "true";
                    return;
                }
                h.AccessControlAllowOrigin = origin;
                h.AccessControlAllowCredentials = "true";
            }
            var path = c.Request.Path.Value ?? "/";
            if (path is not ("/health" or "/api") && !path.StartsWith("/static", StringComparison.Ordinal))
            {
                bool versioned = path.StartsWith("/api/v1", StringComparison.Ordinal);
                var limit = path.StartsWith("/api/v1/auth", StringComparison.Ordinal) ? auth :
                    path.StartsWith("/api/v1/chits", StringComparison.Ordinal) && c.Request.Method == "POST" ? sensitive :
                    versioned ? api : global;
                var ip = c.Request.Headers["X-Forwarded-For"].FirstOrDefault()?.Split(',')[0].Trim()
                    ?? c.Request.Headers["X-Real-IP"].FirstOrDefault() ?? c.Connection.RemoteIpAddress?.ToString();
                var key = (ip, path);
                bool allowed;
                lock (counters)
                {
                    if (!counters.TryGetValue(key, out Counter? count) || count == null)
                    {
                        counters.Set(key, new Counter(), TimeSpan.FromHours(versioned ? 1 : 24));
                        allowed = true;
                    }
                    else
                    {
                        allowed = count.Requests < limit;
                        if (allowed) count.Requests++;
                    }
                }
                if (!allowed)
                {
                    c.Response.StatusCode = 429;
                    await c.Response.WriteAsJsonAsync(new { error = "Rate limit exceeded", message = "Too many requests. Please try again later." });
                    return;
                }
            }
            await next();
        });
    }

    private sealed class Counter { public int Requests = 1; }
    private static int Limit(string name, int fallback) =>
        int.TryParse(Environment.GetEnvironmentVariable("RATE_LIMIT_" + name), out int value) ? value : fallback;
    private static readonly HashSet<string> AllowedHeaders = new(StringComparer.OrdinalIgnoreCase)
        { "Authorization", "Content-Type", "Accept", "Accept-Language", "Content-Language" };
}
