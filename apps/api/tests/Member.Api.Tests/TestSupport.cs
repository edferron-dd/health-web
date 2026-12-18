using System.Globalization;
using System.IdentityModel.Tokens.Jwt;
using System.Net.Http.Headers;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using HealthWeb.Shared;
using Microsoft.AspNetCore.Hosting;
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

    private readonly string _connectionString = Environment.GetEnvironmentVariable(ConnectionStringVariable)
        ?? throw new InvalidOperationException(
            $"Set {ConnectionStringVariable} to a connection string for a database loaded with db/schema.sql and db/seed/seed.sql.");

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("JWT_SIGNING_KEY", SigningKey);
        builder.UseSetting("SQL_CONNECTION_STRING", _connectionString);
        builder.ConfigureTestServices(services => services.AddSingleton<IMetrics>(Metrics));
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
