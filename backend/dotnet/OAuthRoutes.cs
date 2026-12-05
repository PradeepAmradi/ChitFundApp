using System.Net;

static class OAuthRoutes
{
    public static void MapOAuth(this RouteGroupBuilder api)
    {
        var oauth = api.MapGroup("/auth/oauth");
        oauth.MapGet("/providers", (HttpContext c, ServiceWorker s) => Api.Invoke(c, s, "providers"));
        oauth.MapPost("/exchange", (HttpContext c, ServiceWorker s) => Api.Invoke(c, s, "exchange", bare: true));
        foreach (var (name, title) in new[] { ("google", "Google"), ("microsoft", "Microsoft") })
        {
            oauth.MapGet("/" + name, async (HttpContext c, ServiceWorker s) =>
            {
                var r = await s.Call(name + "Start", baseUrl: BaseUrl(c.Request), cancellation: c.RequestAborted);
                var prefix = name.ToUpperInvariant();
                return r.Kind switch
                {
                    "disabled" => Api.Error(503, $"{title} OAuth is not configured. Set {prefix}_CLIENT_ID and {prefix}_CLIENT_SECRET environment variables."),
                    "ok" => Results.Redirect(r.Value.GetString()!),
                    _ => Api.Error(500, $"Failed to initiate {title} sign-in: {r.Message}")
                };
            });
            oauth.MapGet("/" + name + "/callback", async (HttpContext c, ServiceWorker s) =>
            {
                var request = c.Request;
                var baseUrl = BaseUrl(request);
                var frontend = new[] { Environment.GetEnvironmentVariable("FRONTEND_URL"),
                    Environment.GetEnvironmentVariable("APP_BASE_URL"), baseUrl }
                    .First(url => !string.IsNullOrWhiteSpace(url))!.Trim().TrimEnd('/');
                string? Param(string k) => request.Query[k].FirstOrDefault();
                IResult Failure(string message) => Results.Redirect(frontend + "/#oauth-error=" +
                    WebUtility.UrlEncode(message).Replace("!", "%21").Replace("(", "%28").Replace(")", "%29"));
                if (Param("error") is { } error)
                    return Failure($"{title} sign-in was cancelled or failed: {(name == "microsoft" ? Param("error_description") ?? error : error)}");
                var code = Param("code");
                var state = Param("state");
                if (string.IsNullOrWhiteSpace(code) || string.IsNullOrWhiteSpace(state))
                    return Failure("Missing authorization code or state parameter");
                var r = await s.Call(name + "Callback", key: code, baseUrl: baseUrl, state: state, cancellation: c.RequestAborted);
                return r.Kind switch
                {
                    "ok" => Results.Redirect(frontend + "/#oauth-callback=" + r.Value.GetString()),
                    "denied" => Failure("Security validation failed: " + r.Message),
                    _ => Failure($"{title} sign-in failed: {r.Message}")
                };
            });
        }
    }

    private static string BaseUrl(HttpRequest request)
    {
        string First(string key, string fallback) => request.Headers[key].ToString().Split(',')[0].Trim()
            is { Length: > 0 } header ? header : fallback;
        return $"{First("X-Forwarded-Proto", request.Scheme)}://{First("X-Forwarded-Host", request.Host.ToString())}";
    }
}
