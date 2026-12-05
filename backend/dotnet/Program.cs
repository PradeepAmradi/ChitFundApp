using Microsoft.Extensions.FileProviders;
using Microsoft.AspNetCore.Routing.Patterns;
using Microsoft.AspNetCore.StaticFiles;
using Microsoft.Net.Http.Headers;

var builder = WebApplication.CreateBuilder(args);
var port = Environment.GetEnvironmentVariable("PORT");
if (builder.Configuration["urls"] is null && (port != null || builder.Configuration["HTTP_PORTS"] is null))
    builder.WebHost.UseUrls("http://0.0.0.0:" + (port ?? "8080"));
builder.Services.AddSingleton<ServiceWorker>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<ServiceWorker>());
var app = builder.Build();
app.UseWebPolicies();
app.MapGet("/api", () => Results.Text("Chit Fund Backend API - Version 1.0"));
// The legacy heterogeneous health map fails serialization before a status is set.
app.MapGet("/health", () => Results.NotFound());
var api = app.MapGroup("/api/v1");
api.AddEndpointFilter(async (context, next) =>
{
    var result = await next(context);
    var accept = context.HttpContext.Request.GetTypedHeaders().Accept;
    if (result is IValueHttpResult && accept is { Count: > 0 } &&
        !accept.Any(range => MediaTypeHeaderValue.Parse("application/json").IsSubsetOf(range)))
        return Results.StatusCode(406);
    return result;
});
api.MapPost("/auth/login", (HttpContext c, ServiceWorker s) => Api.Invoke(c, s, "login", message: true));
api.MapPost("/auth/verify-otp", (HttpContext c, ServiceWorker s) => Api.Invoke(c, s, "verifyOtp", bare: true));
api.MapPost("/auth/refresh", (HttpContext c, ServiceWorker s) => Api.Invoke(c, s, "refresh", error: 401));
api.MapGet("/users/profile", (HttpContext c, ServiceWorker s) => Api.Invoke(c, s, "profile", auth: true, error: 404));
api.MapGet("/chits", (HttpContext c, ServiceWorker s) => Api.Invoke(c, s, "list", auth: true));
api.MapGet("/chits/{id}", (string id, HttpContext c, ServiceWorker s) => Api.Invoke(c, s, "get", id, error: 404));
api.MapPost("/chits", (HttpContext c, ServiceWorker s) => Api.Invoke(c, s, "create", auth: true, success: 201));
api.MapPost("/chits/{id}/invite", (string id, HttpContext c, ServiceWorker s) =>
    Api.Invoke(c, s, "invite", id, auth: true, successMessage: "Invitation sent"));
api.MapPost("/chits/{id}/join", (string id, HttpContext c, ServiceWorker s) =>
    Api.Invoke(c, s, "join", id, auth: true, successMessage: "Joined chit successfully"));
api.MapOAuth();
var files = new PhysicalFileProvider(Path.Combine(AppContext.BaseDirectory, "web"));
var types = new FileExtensionContentTypeProvider();
types.Mappings[".html"] = "text/html; charset=UTF-8";
types.Mappings[".css"] = "text/css; charset=UTF-8";
types.Mappings[".js"] = "application/javascript";
types.Mappings[".py"] = "text/x-script.python; charset=UTF-8";
types.Mappings[".md"] = "application/octet-stream";
app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files });
app.UseWhen(c => HttpMethods.IsGet(c.Request.Method),
    branch => branch.UseStaticFiles(new StaticFileOptions { FileProvider = files, ContentTypeProvider = types }));
app.UseRouting();
app.Use(async (c, next) =>
{
    // Ktor's route literals are case-sensitive, and staticFiles defaults missing GETs to index.html.
    string path = c.Request.Path.Value ?? "/";
    if (path.Length > 1 && path.EndsWith('/')) { c.Response.StatusCode = 404; return; }
    var endpoint = c.GetEndpoint();
    bool matches = endpoint is RouteEndpoint route && route.RoutePattern.PathSegments
        .Zip(path.TrimStart('/').Split('/')).All(pair => pair.First.Parts[0] is not RoutePatternLiteralPart literal
            || literal.Content == pair.Second);
    if (!matches && HttpMethods.IsGet(c.Request.Method))
        await Results.File(Path.Combine(AppContext.BaseDirectory, "web", "index.html"), "text/html; charset=UTF-8").ExecuteAsync(c);
    else if (!matches && endpoint is RouteEndpoint) c.Response.StatusCode = 404;
    else await next();
});
app.Run();

static class Api
{
    internal static IResult Error(int status, string message) =>
        Results.Json(new { success = false, message }, statusCode: status);

    internal static async Task<IResult> Invoke(HttpContext context, ServiceWorker service, string operation,
        string key = "", bool auth = false, int success = 200, int error = 400, bool message = false,
        bool bare = false, string? successMessage = null)
    {
        var cancel = context.RequestAborted;
        string user = "";
        if (auth)
        {
            string token = context.Request.Headers.Authorization.ToString();
            if (token.StartsWith("Bearer ", StringComparison.Ordinal)) token = token[7..];
            if (string.IsNullOrWhiteSpace(token)) return Error(401, "Authentication required");
            var verified = await service.Call("verifyToken", key: token.Trim(), cancellation: cancel);
            if (verified.Value.ValueKind != System.Text.Json.JsonValueKind.String) return Error(401, "Authentication required");
            user = verified.Value.GetString()!;
        }
        string body = "";
        if (HttpMethods.IsPost(context.Request.Method))
        {
            if (!context.Request.HasJsonContentType())
                return operation == "exchange" ? Error(400, "Invalid request body") : Results.NotFound();
            using var input = new StreamReader(context.Request.Body);
            body = await input.ReadToEndAsync(cancel);
        }
        var r = await service.Call(operation, body, key, user, cancellation: cancel);
        return r.Kind switch
        {
            // Ktor sets 200 before failing to serialize its non-serializable TokenPair.
            "ok" when operation == "refresh" => Results.Ok(),
            "ok" when bare => Results.Json(r.Value, statusCode: success),
            "ok" when message || successMessage != null => Results.Json(new { success = true,
                message = successMessage ?? r.Value.GetString() }, statusCode: success),
            "ok" => Results.Json(new { success = true, data = r.Value }, statusCode: success),
            "error" => Error(error, r.Message),
            "denied" => Error(401, r.Message),
            "invalidBody" when operation == "exchange" => Error(400, "Invalid request body"),
            "invalidInput" or "invalidBody" => Results.NotFound(),
            "failed" when operation == "exchange" => Error(500, $"OAuth exchange failed: {r.Message}"),
            _ => Results.StatusCode(500)
        };
    }
}
