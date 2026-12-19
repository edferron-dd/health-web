using System.Globalization;
using System.Net.WebSockets;
using System.IdentityModel.Tokens.Jwt;
using System.Net.Http.Headers;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using HealthWeb.Shared;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.Tokens;
using Xunit;

namespace Member.Api.Tests;

public sealed class MemberApiFactory : WebApplicationFactory<Program>
{
    public const string SigningKey = "member-api-tests-signing-key-0123456789";
    public const string ConnectionStringVariable = "MEMBER_API_TEST_SQL_CONNECTION_STRING";

    public RecordingMetrics Metrics { get; } = new();

    /// <summary>Feature flags for the tests; claims-feature starts on.</summary>
    public ToggleFeatureFlags Flags { get; } = new(FeatureFlagNames.Claims);

    private readonly string _connectionString = Environment.GetEnvironmentVariable(ConnectionStringVariable)
        ?? throw new InvalidOperationException(
            $"Set {ConnectionStringVariable} to a connection string for a database loaded with db/schema.sql and db/seed/seed.sql.");

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("JWT_SIGNING_KEY", SigningKey);
        builder.UseSetting("SQL_CONNECTION_STRING", _connectionString);
        // Keeps the Datadog provider out of the test host; the toggle below decides each flag.
        builder.UseSetting(FeatureFlagExtensions.SourceVariable, "static");
        builder.ConfigureTestServices(services =>
        {
            services.AddSingleton<IMetrics>(Metrics);
            services.AddSingleton<IFeatureFlags>(Flags);
            services.UseTestServerForMemberSocket();
        });
    }
}

public static class MemberSocketTestSupport
{
    /// <summary>Sends the socket's loopback calls into the in-memory TestServer instead of 127.0.0.1:8080.</summary>
    public static IServiceCollection UseTestServerForMemberSocket(this IServiceCollection services)
    {
        services.AddHttpClient(MemberSocket.LoopbackClientName)
            .ConfigureHttpClient(client => client.BaseAddress = new Uri("http://localhost"))
            .ConfigurePrimaryHttpMessageHandler(provider => ((TestServer)provider.GetRequiredService<IServer>()).CreateHandler());
        return services;
    }

    public static Task<WebSocket> ConnectMemberSocketAsync(this TestServer server) =>
        server.CreateWebSocketClient().ConnectAsync(new Uri("ws://localhost" + MemberSocket.Path), CancellationToken.None);

    /// <summary>Sends one request frame and returns the matching response frame.</summary>
    public static async Task<JsonElement> RequestAsync(this WebSocket socket, object frame)
    {
        var bytes = JsonSerializer.SerializeToUtf8Bytes(frame);
        await socket.SendAsync(bytes, WebSocketMessageType.Text, endOfMessage: true, CancellationToken.None);
        return await ReceiveJsonAsync(socket);
    }

    public static async Task<JsonElement> SendRawAsync(this WebSocket socket, string text)
    {
        await socket.SendAsync(Encoding.UTF8.GetBytes(text), WebSocketMessageType.Text, endOfMessage: true, CancellationToken.None);
        return await ReceiveJsonAsync(socket);
    }

    private static async Task<JsonElement> ReceiveJsonAsync(WebSocket socket)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(10));
        using var message = new MemoryStream();
        var buffer = new byte[4096];
        WebSocketReceiveResult result;
        do
        {
            result = await socket.ReceiveAsync(buffer, timeout.Token);
            message.Write(buffer, 0, result.Count);
        }
        while (!result.EndOfMessage);

        using var document = JsonDocument.Parse(message.ToArray());
        return document.RootElement.Clone();
    }
}

public sealed class RecordingMetrics : IMetrics
{
    public List<(string Metric, string[] Tags)> Increments { get; } = [];

    public void Increment(string metric, params string[] tags) => Increments.Add((metric, tags));

    public void Distribution(string metric, double value, params string[] tags)
    {
    }
}

public static class TestTokens
{
    public static string For(int memberId) => Create(memberId.ToString(CultureInfo.InvariantCulture));

    public static string ForSubject(string subject) => Create(subject);

    public static string Expired(int memberId) => Create(
        memberId.ToString(CultureInfo.InvariantCulture),
        notBefore: DateTime.UtcNow.AddHours(-2),
        expires: DateTime.UtcNow.AddHours(-1));

    public static string SignedWithWrongKey(int memberId) => Create(
        memberId.ToString(CultureInfo.InvariantCulture),
        signingKey: "a-different-signing-key-that-is-long-enough");

    private static string Create(
        string subject,
        string signingKey = MemberApiFactory.SigningKey,
        DateTime? notBefore = null,
        DateTime? expires = null)
    {
        var credentials = new SigningCredentials(
            new SymmetricSecurityKey(Encoding.UTF8.GetBytes(signingKey)),
            SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(
            "healthweb-demo",
            "healthweb-demo",
            [new Claim("sub", subject)],
            notBefore ?? DateTime.UtcNow.AddMinutes(-1),
            expires ?? DateTime.UtcNow.AddHours(1),
            credentials);
        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}

public abstract class DatabaseTests(MemberApiFactory factory) : IClassFixture<MemberApiFactory>
{
    protected MemberApiFactory Factory { get; } = factory;

    protected Task<HttpResponseMessage> SendAsync(HttpMethod method, string path, int memberId, HttpContent? content = null) =>
        SendWithAuthorizationAsync(method, path, new AuthenticationHeaderValue("Bearer", TestTokens.For(memberId)), content);

    protected Task<HttpResponseMessage> SendWithAuthorizationAsync(
        HttpMethod method, string path, AuthenticationHeaderValue? authorization, HttpContent? content = null)
    {
        var client = Factory.CreateClient();
        var request = new HttpRequestMessage(method, path) { Content = content };
        request.Headers.Authorization = authorization;
        return client.SendAsync(request);
    }

    protected static async Task<JsonElement> ReadJsonAsync(HttpResponseMessage response)
    {
        using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return document.RootElement.Clone();
    }

    protected static void AssertProperties(JsonElement element, params string[] expected)
    {
        var actual = element.EnumerateObject().Select(property => property.Name).Order(StringComparer.Ordinal);
        Assert.Equal(expected.Order(StringComparer.Ordinal), actual);
    }

    protected static void AssertError(JsonElement body, string code)
    {
        Assert.Equal(code, body.GetProperty("error").GetProperty("code").GetString());
    }

    protected static int[] ProgramIds(JsonElement list) =>
        list.EnumerateArray().Select(item => item.GetProperty("programId").GetInt32()).ToArray();

    protected static StringContent JsonBody(string json) => new(json, Encoding.UTF8, "application/json");
}

/// <summary>Flags a test can switch on and off while the host runs.</summary>
public sealed class ToggleFeatureFlags(params string[] enabled) : IFeatureFlags
{
    private readonly HashSet<string> _enabled = new(enabled, StringComparer.Ordinal);

    public void Set(string flag, bool enabled)
    {
        lock (_enabled)
        {
            if (enabled) _enabled.Add(flag);
            else _enabled.Remove(flag);
        }
    }

    public Task<bool> IsEnabledAsync(string flag, ClaimsPrincipal user, CancellationToken cancellationToken = default)
    {
        lock (_enabled)
        {
            return Task.FromResult(_enabled.Contains(flag));
        }
    }
}
