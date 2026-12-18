using System.Data.Common;
using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Headers;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using HealthWeb.Shared;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.Tokens;

namespace Shared.Tests;

public static class TestHost
{
    public const string SigningKey = "shared-tests-signing-key-0123456789";
    public const string Issuer = "healthweb-demo";
    public const string Audience = "healthweb-demo";

    public static async Task<WebApplication> StartAsync(Func<CancellationToken, Task<DbConnection>>? open = null)
    {
        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Host.UseDatadogLogging(new DatadogSettings("healthweb-shared-tests", "test", "0.0.0", "127.0.0.1"));
        builder.Configuration["JWT_SIGNING_KEY"] = SigningKey;
        builder.Services.AddDemoJwtAuth(builder.Configuration);
        builder.Services.AddSingleton<ISqlConnectionFactory>(
            new FakeSqlConnectionFactory(open ?? (_ => throw new InvalidOperationException("Database is down."))));

        var app = builder.Build();
        app.UseHealthWebDefaults();
        app.MapHealthEndpoints();

        app.MapGet("/secure", (HttpContext context) => Results.Text(CurrentMember.From(context.User).MemberId.ToString()));
        app.MapGet("/boom", () => { throw new ApiException(ApiErrorCode.NotFound, "Member not found."); }).AllowAnonymous();

        await app.StartAsync();
        return app;
    }

    public static string CreateToken(
        string signingKey = SigningKey,
        string issuer = Issuer,
        string audience = Audience,
        string subject = "1",
        DateTime? notBefore = null,
        DateTime? expires = null)
    {
        var credentials = new SigningCredentials(
            new SymmetricSecurityKey(Encoding.UTF8.GetBytes(signingKey)),
            SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(
            issuer,
            audience,
            [new Claim("sub", subject)],
            notBefore ?? DateTime.UtcNow.AddMinutes(-1),
            expires ?? DateTime.UtcNow.AddHours(1),
            credentials);
        return new JwtSecurityTokenHandler().WriteToken(token);
    }

    public static HttpRequestMessage WithBearer(HttpRequestMessage request, string token)
    {
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        return request;
    }

    public static async Task<(HttpStatusCode Status, JsonElement Error)> ReadErrorAsync(HttpResponseMessage response)
    {
        using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        return (response.StatusCode, document.RootElement.GetProperty("error").Clone());
    }
}
