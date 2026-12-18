using System.Diagnostics;
using System.Net;
using System.Text.Json;
using HealthWeb.Shared;
using Microsoft.AspNetCore.TestHost;
using Xunit;

namespace Shared.Tests;

public sealed class HealthEndpointTests
{
    [Fact]
    public async Task Healthz_ReturnsOkWithoutToken()
    {
        await using var app = await TestHost.StartAsync();
        using var client = app.GetTestClient();

        var response = await client.GetAsync("/healthz");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("ok", JsonDocument.Parse(await response.Content.ReadAsStringAsync()).RootElement.GetProperty("status").GetString());
    }

    [Fact]
    public async Task Readyz_WhenDatabaseFails_Returns503WithContractBody()
    {
        await using var app = await TestHost.StartAsync(_ => throw new InvalidOperationException("Login failed."));
        using var client = app.GetTestClient();

        var response = await client.GetAsync("/readyz");
        var (status, error) = await TestHost.ReadErrorAsync(response);

        Assert.Equal(HttpStatusCode.ServiceUnavailable, status);
        Assert.Equal("internal", error.GetProperty("code").GetString());
        Assert.Equal("Database is unavailable.", error.GetProperty("message").GetString());
        Assert.True(error.TryGetProperty("traceId", out _));
    }

    [Fact]
    public async Task Readyz_WhenDatabaseHangs_Returns503AfterThreeSeconds()
    {
        await using var app = await TestHost.StartAsync(async ct =>
        {
            await Task.Delay(TimeSpan.FromSeconds(30), ct);
            throw new InvalidOperationException("unreachable");
        });
        using var client = app.GetTestClient();
        var stopwatch = Stopwatch.StartNew();

        var response = await client.GetAsync("/readyz");
        stopwatch.Stop();

        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.InRange(stopwatch.Elapsed, TimeSpan.FromSeconds(2.5), TimeSpan.FromSeconds(15));
    }
}
