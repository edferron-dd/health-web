using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.TestHost;
using Xunit;

namespace Member.Api.Tests;

public sealed class MemberSocketTests
{
    [Theory]
    [InlineData("/api/v1/members/me", true)]
    [InlineData("/api/v1/members/me/id-card", true)]
    [InlineData("/api/v1/wellness/programs?category=Fitness", true)]
    [InlineData("/api/v1/wellness/programs/4/enroll", true)]
    [InlineData("/api/v1/providers", false)]
    [InlineData("/api/v1/auth/login", false)]
    [InlineData("/api/v1/members/ws", false)]
    [InlineData("/api/v1/members/../auth/login", false)]
    [InlineData("/api/v1/members/%2e%2e/auth", false)]
    [InlineData("//evil.example/api/v1/members/me", false)]
    [InlineData("http://evil.example/api/v1/members/me", false)]
    [InlineData("/healthz", false)]
    [InlineData("", false)]
    public void IsAllowedPath_OnlyAllowsMemberApiRoutes(string path, bool allowed) =>
        Assert.Equal(allowed, MemberSocket.IsAllowedPath(path));

    [Fact]
    public void ResourceName_GroupsNumericIds() =>
        Assert.Equal("POST /api/v1/wellness/programs/?/enroll", MemberSocket.ResourceName("POST", "/api/v1/wellness/programs/12/enroll?x=1"));

    [Fact]
    public async Task PlainHttpRequest_IsRejected()
    {
        await using var factory = new SocketFactory();
        using var client = factory.CreateClient();

        var response = await client.GetAsync(MemberSocket.Path);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task RequestWithoutToken_ReturnsTheHttpApis401()
    {
        await using var factory = new SocketFactory();
        using var socket = await factory.Server.ConnectMemberSocketAsync();

        var reply = await socket.RequestAsync(new { type = "request", id = "a1", method = "GET", path = "/api/v1/members/me" });

        Assert.Equal("response", reply.GetProperty("type").GetString());
        Assert.Equal("a1", reply.GetProperty("id").GetString());
        Assert.Equal(401, reply.GetProperty("status").GetInt32());
    }

    [Fact]
    public async Task PathOutsideMemberApi_ReturnsNotFoundWithoutForwarding()
    {
        await using var factory = new SocketFactory();
        using var socket = await factory.Server.ConnectMemberSocketAsync();

        var reply = await socket.RequestAsync(new { type = "request", id = "b2", method = "POST", path = "/api/v1/auth/login" });

        Assert.Equal(404, reply.GetProperty("status").GetInt32());
        Assert.Equal("not_found", reply.GetProperty("body").GetProperty("error").GetProperty("code").GetString());
    }

    [Fact]
    public async Task InvalidJson_ReturnsValidationError()
    {
        await using var factory = new SocketFactory();
        using var socket = await factory.Server.ConnectMemberSocketAsync();

        var reply = await socket.SendRawAsync("not json");

        Assert.Equal(400, reply.GetProperty("status").GetInt32());
        Assert.Equal("validation_failed", reply.GetProperty("body").GetProperty("error").GetProperty("code").GetString());
    }

    private sealed class SocketFactory : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseSetting("JWT_SIGNING_KEY", MemberApiFactory.SigningKey);
            builder.UseSetting(
                "SQL_CONNECTION_STRING",
                "Server=127.0.0.1,1;Database=healthweb;User Id=unused;Password=unused;Encrypt=False;Connect Timeout=2");
            builder.ConfigureTestServices(services => services.UseTestServerForMemberSocket());
        }
    }
}

[Collection("member-database")]
public sealed class MemberSocketDatabaseTests(MemberApiFactory factory) : DatabaseTests(factory)
{
    [Fact]
    public async Task Me_OverSocket_MatchesHttpResponse()
    {
        using var http = await SendAsync(HttpMethod.Get, "/api/v1/members/me", 1);
        var expected = await ReadJsonAsync(http);
        using var socket = await Factory.Server.ConnectMemberSocketAsync();

        var reply = await socket.RequestAsync(new
        {
            type = "request",
            id = "me",
            method = "GET",
            path = "/api/v1/members/me",
            token = TestTokens.For(1),
            headers = new Dictionary<string, string> { ["traceparent"] = "00-0000000000000000000000000000abcd-000000000000beef-01" },
        });

        Assert.Equal(200, reply.GetProperty("status").GetInt32());
        Assert.Equal(expected.GetRawText(), reply.GetProperty("body").GetRawText());
    }
}
