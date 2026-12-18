using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace Provider.Api.Tests;

public sealed class ServiceSmokeTests
{
    [Fact]
    public async Task Healthz_ReturnsOk()
    {
        await using var factory = new ServiceFactory();
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/healthz");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Readyz_WhenDatabaseUnreachable_Returns503ContractBody()
    {
        await using var factory = new ServiceFactory();
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/readyz");
        using var body = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var error = body.RootElement.GetProperty("error");

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Equal("internal", error.GetProperty("code").GetString());
        Assert.Equal("Database is unavailable.", error.GetProperty("message").GetString());
    }
}

public sealed class ServiceFactory : WebApplicationFactory<Program>
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("JWT_SIGNING_KEY", "service-smoke-signing-key-0123456789abcdef");
        builder.UseSetting(
            "SQL_CONNECTION_STRING",
            "Server=127.0.0.1,1;Database=healthweb;User Id=unused;Password=unused;Encrypt=False;Connect Timeout=2");
    }
}
