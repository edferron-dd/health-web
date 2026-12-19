using System.Diagnostics;
using System.Net.Http.Headers;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Datadog.Trace;
using HealthWeb.Shared;

namespace Member.Api;

/// <summary>
/// WebSocket transport for the web frontend's Member API calls (profile, ID card, wellness).
/// Each text frame is one request; the gateway replays it against this service's own HTTP routes
/// (loopback), so routing, auth, validation and errors are exactly those of the HTTP API.
/// </summary>
/// <remarks>
/// Client frame: <c>{"type":"request","id":"1","method":"GET","path":"/api/v1/members/me","token":"...","headers":{"traceparent":"..."},"body":{}}</c>.
/// Server frame: <c>{"type":"response","id":"1","status":200,"body":{...}}</c>.
/// Each request gets a <c>websocket.request</c> span, continuing the trace the browser sends in
/// <c>headers</c> so the RUM resource links to it.
/// </remarks>
public static partial class MemberSocket
{
    public const string Path = "/api/v1/members/ws";
    public const string LoopbackClientName = "member-socket-loopback";

    private const int MaxFrameBytes = 64 * 1024;
    private const int MaxConcurrentRequests = 8;
    private const int MaxIdLength = 64;

    private static readonly string[] AllowedPrefixes = ["/api/v1/members/", "/api/v1/wellness/"];
    private static readonly HashSet<string> AllowedMethods = ["GET", "POST", "PUT", "DELETE"];
    private static readonly string[] TraceHeaders =
    [
        "traceparent", "tracestate", "x-datadog-trace-id", "x-datadog-parent-id",
        "x-datadog-sampling-priority", "x-datadog-origin", "x-datadog-tags",
    ];

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    public static IServiceCollection AddMemberSocket(this IServiceCollection services, IConfiguration configuration)
    {
        // ASP.NET Core in the container listens on 8080 (ASPNETCORE_HTTP_PORTS); tests swap the handler.
        var loopback = configuration["MEMBER_SOCKET_LOOPBACK_URL"] ?? "http://127.0.0.1:8080";
        services.AddHttpClient(LoopbackClientName, client =>
        {
            client.BaseAddress = new Uri(loopback);
            client.Timeout = TimeSpan.FromSeconds(15);
        });
        return services;
    }

    public static WebApplication MapMemberSocket(this WebApplication app)
    {
        app.UseWebSockets(new WebSocketOptions { KeepAliveInterval = TimeSpan.FromSeconds(30) });
        app.Map(Path, async (HttpContext context, IHttpClientFactory clients, ILoggerFactory loggers) =>
        {
            if (!context.WebSockets.IsWebSocketRequest)
            {
                await ApiErrors.WriteAsync(context, ApiErrorCode.ValidationFailed, "Expected a WebSocket upgrade request.");
                return;
            }

            using var socket = await context.WebSockets.AcceptWebSocketAsync();
            var session = new Session(socket, clients.CreateClient(LoopbackClientName), loggers.CreateLogger("Member.Api.MemberSocket"));
            await session.RunAsync(context.RequestAborted);
        })
        // Browsers cannot set headers on a WebSocket upgrade. Each frame carries its token, and the
        // loopback call it makes is authorized like any other HTTP request.
        .AllowAnonymous();
        return app;
    }

    /// <summary>True for Member API paths the socket may call: absolute, no traversal, not the socket itself.</summary>
    public static bool IsAllowedPath(string path)
    {
        if (string.IsNullOrEmpty(path) || path.Length > 512 || !path.StartsWith('/'))
        {
            return false;
        }

        var pathOnly = path.Split('?', 2)[0];
        if (pathOnly.Contains("//", StringComparison.Ordinal) || pathOnly.Contains("..", StringComparison.Ordinal)
            || pathOnly.Contains('\\') || pathOnly.Contains('%')
            || pathOnly.Equals(Path, StringComparison.OrdinalIgnoreCase))
        {
            return false;
        }

        return pathOnly.Equals("/api/v1/members/me", StringComparison.Ordinal)
            || AllowedPrefixes.Any(prefix => pathOnly.StartsWith(prefix, StringComparison.Ordinal));
    }

    /// <summary>Span resource name: numeric path segments become <c>?</c> so routes group in APM.</summary>
    public static string ResourceName(string method, string path) =>
        $"{method} {NumericSegment().Replace(path.Split('?', 2)[0], "/?")}";

    [GeneratedRegex("/[0-9]+(?=/|$)")]
    private static partial Regex NumericSegment();

    private sealed class Session(WebSocket socket, HttpClient loopback, ILogger logger)
    {
        private readonly SemaphoreSlim _sendLock = new(1, 1);
        private readonly SemaphoreSlim _inFlight = new(MaxConcurrentRequests, MaxConcurrentRequests);

        public async Task RunAsync(CancellationToken cancellationToken)
        {
            var pending = new List<Task>();
            var buffer = new byte[8 * 1024];
            try
            {
                while (socket.State == WebSocketState.Open && !cancellationToken.IsCancellationRequested)
                {
                    var frame = await ReceiveFrameAsync(buffer, cancellationToken);
                    if (frame is null)
                    {
                        break;
                    }

                    await _inFlight.WaitAsync(cancellationToken);
                    pending.RemoveAll(task => task.IsCompleted);
                    pending.Add(HandleAsync(frame, cancellationToken));
                }
            }
            catch (OperationCanceledException)
            {
            }
            catch (WebSocketException)
            {
                // The browser went away without a close handshake.
            }

            await Task.WhenAll(pending);
            if (socket.State is WebSocketState.Open or WebSocketState.CloseReceived)
            {
                await socket.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "bye", CancellationToken.None);
            }
        }

        /// <summary>Reads one whole text message, or null when the client closes or sends an oversized/binary frame.</summary>
        private async Task<string?> ReceiveFrameAsync(byte[] buffer, CancellationToken cancellationToken)
        {
            using var message = new MemoryStream();
            while (true)
            {
                var result = await socket.ReceiveAsync(buffer, cancellationToken);
                if (result.MessageType == WebSocketMessageType.Close)
                {
                    return null;
                }

                if (result.MessageType != WebSocketMessageType.Text || message.Length + result.Count > MaxFrameBytes)
                {
                    await socket.CloseOutputAsync(WebSocketCloseStatus.PolicyViolation, "text frames up to 64 KiB only", cancellationToken);
                    return null;
                }

                message.Write(buffer, 0, result.Count);
                if (result.EndOfMessage)
                {
                    return Encoding.UTF8.GetString(message.GetBuffer(), 0, (int)message.Length);
                }
            }
        }

        private async Task HandleAsync(string frame, CancellationToken cancellationToken)
        {
            try
            {
                var request = Parse(frame);
                var reply = request.Error ?? await ForwardAsync(request, cancellationToken);
                await SendAsync(reply, cancellationToken);
            }
            catch (Exception exception) when (exception is OperationCanceledException or WebSocketException)
            {
                // Connection closed mid-request; nothing left to answer.
            }
            finally
            {
                _inFlight.Release();
            }
        }

        private async Task<Reply> ForwardAsync(SocketRequest request, CancellationToken cancellationToken)
        {
            var parent = new SpanContextExtractor().Extract(
                request.Headers,
                static (headers, key) => headers.TryGetValue(key, out var value) ? [value] : []);
            using var scope = Tracer.Instance.StartActive("websocket.request", new SpanCreationSettings { Parent = parent });
            var span = scope.Span;
            span.ResourceName = ResourceName(request.Method, request.Path);
            span.Type = "web";
            span.SetTag("span.kind", "server");
            span.SetTag("component", "websocket");
            span.SetTag("http.method", request.Method);
            span.SetTag("http.url", request.Path.Split('?', 2)[0]);
            span.SetTag("websocket.message_id", request.Id);

            var stopwatch = Stopwatch.StartNew();
            Reply reply;
            try
            {
                using var message = new HttpRequestMessage(new HttpMethod(request.Method), request.Path);
                if (!string.IsNullOrEmpty(request.Token))
                {
                    message.Headers.Authorization = new AuthenticationHeaderValue("Bearer", request.Token);
                }

                if (request.Body is { } body)
                {
                    message.Content = new StringContent(body.GetRawText(), Encoding.UTF8, "application/json");
                }

                using var response = await loopback.SendAsync(message, cancellationToken);
                var text = await response.Content.ReadAsStringAsync(cancellationToken);
                reply = new Reply(request.Id, (int)response.StatusCode, ParseBody(text));
            }
            catch (HttpRequestException)
            {
                reply = ErrorReply(request.Id, ApiErrorCode.UpstreamError, "The member service is unavailable. Please try again.");
            }
            catch (TaskCanceledException) when (!cancellationToken.IsCancellationRequested)
            {
                reply = ErrorReply(request.Id, ApiErrorCode.UpstreamError, "The member service timed out. Please try again.");
            }

            span.SetTag("http.status_code", reply.Status.ToString(System.Globalization.CultureInfo.InvariantCulture));
            if (reply.Status >= 500)
            {
                span.Error = true;
            }

            // Same fields as HTTP request logs; never the token or bodies.
            logger.LogInformation(
                "WebSocket {Method} {route} responded {StatusCode} in {Elapsed:0.0} ms",
                request.Method,
                span.ResourceName,
                reply.Status,
                stopwatch.Elapsed.TotalMilliseconds);
            return reply;
        }

        private async Task SendAsync(Reply reply, CancellationToken cancellationToken)
        {
            var bytes = JsonSerializer.SerializeToUtf8Bytes(
                new ResponseFrame("response", reply.Id, reply.Status, reply.Body), JsonOptions);
            await _sendLock.WaitAsync(cancellationToken);
            try
            {
                if (socket.State == WebSocketState.Open)
                {
                    await socket.SendAsync(bytes, WebSocketMessageType.Text, endOfMessage: true, cancellationToken);
                }
            }
            finally
            {
                _sendLock.Release();
            }
        }
    }

    private static SocketRequest Parse(string frame)
    {
        JsonElement root;
        try
        {
            using var document = JsonDocument.Parse(frame);
            root = document.RootElement.Clone();
        }
        catch (JsonException)
        {
            return SocketRequest.Invalid(null, ApiErrorCode.ValidationFailed, "Frame is not valid JSON.");
        }

        if (root.ValueKind != JsonValueKind.Object)
        {
            return SocketRequest.Invalid(null, ApiErrorCode.ValidationFailed, "Frame must be a JSON object.");
        }

        var id = StringProperty(root, "id");
        if (string.IsNullOrEmpty(id) || id.Length > MaxIdLength)
        {
            return SocketRequest.Invalid(null, ApiErrorCode.ValidationFailed, "Frame needs an id of 1-64 characters.");
        }

        if (StringProperty(root, "type") != "request")
        {
            return SocketRequest.Invalid(id, ApiErrorCode.ValidationFailed, "Frame type must be \"request\".");
        }

        var method = StringProperty(root, "method")?.ToUpperInvariant() ?? "GET";
        if (!AllowedMethods.Contains(method))
        {
            return SocketRequest.Invalid(id, ApiErrorCode.ValidationFailed, "Method must be GET, POST, PUT or DELETE.");
        }

        var path = StringProperty(root, "path") ?? string.Empty;
        if (!IsAllowedPath(path))
        {
            return SocketRequest.Invalid(id, ApiErrorCode.NotFound, "Only Member API paths are available over this socket.");
        }

        var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (root.TryGetProperty("headers", out var headerElement) && headerElement.ValueKind == JsonValueKind.Object)
        {
            foreach (var name in TraceHeaders)
            {
                if (StringProperty(headerElement, name) is { Length: > 0 and <= 512 } value)
                {
                    headers[name] = value;
                }
            }
        }

        JsonElement? body = root.TryGetProperty("body", out var bodyElement) && bodyElement.ValueKind != JsonValueKind.Null
            ? bodyElement
            : null;
        return new SocketRequest(id, method, path, StringProperty(root, "token"), headers, body, null);
    }

    private static string? StringProperty(JsonElement element, string name) =>
        element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    private static JsonElement? ParseBody(string text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return null;
        }

        try
        {
            using var document = JsonDocument.Parse(text);
            return document.RootElement.Clone();
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static Reply ErrorReply(string? id, ApiErrorCode code, string message) =>
        new(id ?? string.Empty, code.DefaultStatusCode(), JsonSerializer.SerializeToElement(ApiErrors.Envelope(code, message), JsonOptions));

    private sealed record SocketRequest(
        string Id,
        string Method,
        string Path,
        string? Token,
        Dictionary<string, string> Headers,
        JsonElement? Body,
        Reply? Error)
    {
        public static SocketRequest Invalid(string? id, ApiErrorCode code, string message) =>
            new(id ?? string.Empty, "GET", string.Empty, null, [], null, ErrorReply(id, code, message));
    }

    private sealed record Reply(string Id, int Status, JsonElement? Body);

    private sealed record ResponseFrame(string Type, string Id, int Status, JsonElement? Body);
}
