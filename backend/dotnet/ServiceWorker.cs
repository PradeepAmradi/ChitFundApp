using System.Collections.Concurrent;
using System.Diagnostics;
using System.Text.Json;

// Multiplex service calls over private pipes. Never retry a write: its transaction may have committed.
sealed class ServiceWorker(IHostApplicationLifetime lifetime, ILogger<ServiceWorker> log) : IHostedService, IDisposable
{
    private readonly Process process = new();
    private readonly SemaphoreSlim writer = new(1);
    private readonly ConcurrentDictionary<long, TaskCompletionSource<Reply>> pending = new();
    private long sequence;
    private Task? reader;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public async Task StartAsync(CancellationToken cancellation)
    {
        process.StartInfo = new ProcessStartInfo("java")
        {
            UseShellExecute = false, RedirectStandardInput = true, RedirectStandardOutput = true,
            ArgumentList = { "-jar", Environment.GetEnvironmentVariable("CHITFUND_SERVICE_JAR")
                ?? Path.Combine(AppContext.BaseDirectory, "services.jar"), "--worker" }
        };
        process.Start();
        try
        {
            var ready = await process.StandardOutput.ReadLineAsync(cancellation);
            if (ready != """{"ready":true}""") throw new IOException("Service worker did not initialize");
            reader = ReadReplies();
        }
        catch
        {
            Terminate();
            throw;
        }
    }

    public async Task<Reply> Call(string operation, string body = "", string key = "", string user = "",
        string baseUrl = "", string state = "", CancellationToken cancellation = default)
    {
        long id = Interlocked.Increment(ref sequence);
        var completion = new TaskCompletionSource<Reply>(TaskCreationOptions.RunContinuationsAsynchronously);
        await writer.WaitAsync(cancellation);
        try
        {
            pending[id] = completion;
            await process.StandardInput.WriteLineAsync(JsonSerializer.Serialize(new { id, operation, body, key, user, baseUrl, state }));
        }
        catch
        {
            pending.TryRemove(id, out _);
            throw;
        }
        finally { writer.Release(); }
        return await completion.Task.WaitAsync(cancellation);
    }

    private async Task ReadReplies()
    {
        try
        {
            while (await process.StandardOutput.ReadLineAsync() is { } line)
            {
                var frame = JsonSerializer.Deserialize<Frame>(line, Json) ?? throw new IOException("Empty service reply");
                if (!pending.TryRemove(frame.Id, out var call)) throw new IOException("Unknown service reply ID");
                call.SetResult(frame.Reply);
            }
            if (!lifetime.ApplicationStopping.IsCancellationRequested) throw new IOException("Service worker exited");
        }
        catch (Exception error)
        {
            log.LogError(error, "Lost connection to service worker");
            Environment.ExitCode = 1;
            lifetime.StopApplication();
        }
        finally
        {
            Terminate();
            foreach (var call in pending.Values) call.TrySetException(new IOException("Service worker disconnected"));
        }
    }

    public async Task StopAsync(CancellationToken cancellation)
    {
        try
        {
            process.StandardInput.Close();
            if (reader != null) await reader.WaitAsync(cancellation);
        }
        finally { Terminate(); }
    }

    private void Terminate() { if (!process.HasExited) process.Kill(entireProcessTree: true); }
    public void Dispose() { process.Dispose(); writer.Dispose(); }
    private sealed record Frame(long Id, Reply Reply);
}

sealed record Reply(string Kind, JsonElement Value, string Message);
