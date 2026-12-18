using System.Net;
using System.Text.Json;
using HealthWeb.Shared;
using Microsoft.AspNetCore.TestHost;
using Xunit;

namespace Shared.Tests;

public sealed class AuthenticationTests
{
    [Fact]
    public async Task MissingToken_Returns401WithContractBody()
    {
        await using var app = await TestHost.StartAsync();
        using var client = app.GetTestClient();

        var response = await client.GetAsync("/secure");
        var (status, error) = await TestHost.ReadErrorAsync(response);

        Assert.Equal(HttpStatusCode.Unauthorized, status);
        Assert.Equal("unauthorized", error.GetProperty("code").GetString());
        Assert.Equal("Authentication is required.", error.GetProperty("message").GetString());
        Assert.True(error.TryGetProperty("traceId", out _));
    }

    [Fact]
    public async Task ExpiredToken_Returns401WithExpiredMessage()
    {
        await using var app = await TestHost.StartAsync();
        using var client = app.GetTestClient();
        var token = TestHost.CreateToken(
            notBefore: DateTime.UtcNow.AddHours(-2),
            expires: DateTime.UtcNow.AddHours(-1));

        var response = await client.SendAsync(TestHost.WithBearer(new HttpRequestMessage(HttpMethod.Get, "/secure"), token));
        var (status, error) = await TestHost.ReadErrorAsync(response);

        Assert.Equal(HttpStatusCode.Unauthorized, status);
        Assert.Equal("unauthorized", error.GetProperty("code").GetString());
        Assert.Equal("Access token has expired.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task TokenSignedWithWrongKey_Returns401WithInvalidMessage()
    {
        await using var app = await TestHost.StartAsync();
        using var client = app.GetTestClient();
        var token = TestHost.CreateToken(signingKey: "a-different-signing-key-abcdefghijk");

        var response = await client.SendAsync(TestHost.WithBearer(new HttpRequestMessage(HttpMethod.Get, "/secure"), token));
        var (status, error) = await TestHost.ReadErrorAsync(response);

        Assert.Equal(HttpStatusCode.Unauthorized, status);
        Assert.Equal("unauthorized", error.GetProperty("code").GetString());
        Assert.Equal("Access token is invalid.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task TokenWithWrongAudience_Returns401()
    {
        await using var app = await TestHost.StartAsync();
        using var client = app.GetTestClient();
        var token = TestHost.CreateToken(audience: "someone-else");

        var response = await client.SendAsync(TestHost.WithBearer(new HttpRequestMessage(HttpMethod.Get, "/secure"), token));
        var (status, _) = await TestHost.ReadErrorAsync(response);

        Assert.Equal(HttpStatusCode.Unauthorized, status);
    }

    [Fact]
    public async Task ValidToken_ReachesEndpointWithMemberIdFromSubClaim()
    {
        await using var app = await TestHost.StartAsync();
        using var client = app.GetTestClient();
        var token = TestHost.CreateToken(subject: "42");

        var response = await client.SendAsync(TestHost.WithBearer(new HttpRequestMessage(HttpMethod.Get, "/secure"), token));

        response.EnsureSuccessStatusCode();
        Assert.Equal("42", await response.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task TokenWithNonNumericSubject_Returns401()
    {
        await using var app = await TestHost.StartAsync();
        using var client = app.GetTestClient();
        var token = TestHost.CreateToken(subject: "not-a-member");

        var response = await client.SendAsync(TestHost.WithBearer(new HttpRequestMessage(HttpMethod.Get, "/secure"), token));
        var (status, error) = await TestHost.ReadErrorAsync(response);

        Assert.Equal(HttpStatusCode.Unauthorized, status);
        Assert.Equal("Access token does not identify a member.", error.GetProperty("message").GetString());
    }
}

public sealed class ErrorContractTests
{
    [Fact]
    public async Task ApiException_IsMappedToContractEnvelope()
    {
        await using var app = await TestHost.StartAsync();
        using var client = app.GetTestClient();

        var response = await client.GetAsync("/boom");
        var (status, error) = await TestHost.ReadErrorAsync(response);

        Assert.Equal(HttpStatusCode.NotFound, status);
        Assert.Equal("not_found", error.GetProperty("code").GetString());
        Assert.Equal("Member not found.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task UnknownRoute_WithValidToken_Returns404WithContractBody()
    {
        await using var app = await TestHost.StartAsync();
        using var client = app.GetTestClient();
        var token = TestHost.CreateToken();

        var response = await client.SendAsync(TestHost.WithBearer(new HttpRequestMessage(HttpMethod.Get, "/does-not-exist"), token));
        var (status, error) = await TestHost.ReadErrorAsync(response);

        Assert.Equal(HttpStatusCode.NotFound, status);
        Assert.Equal("not_found", error.GetProperty("code").GetString());
        Assert.Equal("The requested resource was not found.", error.GetProperty("message").GetString());
    }

    [Fact]
    public async Task UnknownRoute_WithoutToken_Returns401SoRouteExistenceIsNotLeaked()
    {
        await using var app = await TestHost.StartAsync();
        using var client = app.GetTestClient();

        var response = await client.GetAsync("/does-not-exist");
        var (status, error) = await TestHost.ReadErrorAsync(response);

        Assert.Equal(HttpStatusCode.Unauthorized, status);
        Assert.Equal("unauthorized", error.GetProperty("code").GetString());
    }

    [Theory]
    [InlineData(ApiErrorCode.ValidationFailed, "validation_failed", 400)]
    [InlineData(ApiErrorCode.Unauthorized, "unauthorized", 401)]
    [InlineData(ApiErrorCode.Forbidden, "forbidden", 403)]
    [InlineData(ApiErrorCode.NotFound, "not_found", 404)]
    [InlineData(ApiErrorCode.Conflict, "conflict", 409)]
    [InlineData(ApiErrorCode.Internal, "internal", 500)]
    [InlineData(ApiErrorCode.UpstreamError, "upstream_error", 502)]
    public void ErrorCodes_MatchContractWireValuesAndStatuses(ApiErrorCode code, string wire, int status)
    {
        Assert.Equal(wire, code.WireCode());
        Assert.Equal(status, code.DefaultStatusCode());
    }
}

public sealed class CurrentMemberTests
{
    [Fact]
    public void From_ReadsSubClaimAsMemberId()
    {
        var principal = new System.Security.Claims.ClaimsPrincipal(
            new System.Security.Claims.ClaimsIdentity([new System.Security.Claims.Claim("sub", "7")], "test"));

        Assert.Equal(7, CurrentMember.From(principal).MemberId);
    }

    [Theory]
    [InlineData("0")]
    [InlineData("-3")]
    [InlineData("abc")]
    public void From_RejectsSubjectsThatAreNotPositiveIntegers(string subject)
    {
        var principal = new System.Security.Claims.ClaimsPrincipal(
            new System.Security.Claims.ClaimsIdentity([new System.Security.Claims.Claim("sub", subject)], "test"));

        var exception = Assert.Throws<ApiException>(() => CurrentMember.From(principal));
        Assert.Equal(ApiErrorCode.Unauthorized, exception.Code);
    }

    [Fact]
    public void From_RejectsPrincipalWithoutSubject()
    {
        var principal = new System.Security.Claims.ClaimsPrincipal(new System.Security.Claims.ClaimsIdentity("test"));

        var exception = Assert.Throws<ApiException>(() => CurrentMember.From(principal));
        Assert.Equal(ApiErrorCode.Unauthorized, exception.Code);
    }
}
