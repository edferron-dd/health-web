using System.Globalization;
using System.Net;
using System.Text.Json;
using Microsoft.Data.SqlClient;
using Xunit;

namespace Member.Api.Tests;

public sealed class ClaimValidationTests
{
    private static readonly FixedClock Clock = new(new DateTimeOffset(2026, 3, 1, 12, 0, 0, TimeSpan.Zero));

    [Theory]
    [InlineData("2026-03-01")]
    [InlineData("2025-03-01")]
    [InlineData(" 2026-02-14 ")]
    public void ServiceDate_AcceptsTodayAndTheFilingWindow(string input) =>
        Assert.Equal(DateTime.Parse(input.Trim(), CultureInfo.InvariantCulture), ClaimEndpoints.ParseServiceDate(input, Clock));

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("03/01/2026")]
    [InlineData("2026-02-30")]
    [InlineData("2026-03-02")]
    [InlineData("2025-02-28")]
    public void ServiceDate_RejectsMissingMalformedFutureAndStaleDates(string? input) =>
        Assert.Throws<HealthWeb.Shared.ApiException>(() => ClaimEndpoints.ParseServiceDate(input, Clock));

    [Theory]
    [InlineData("0.01")]
    [InlineData("125.50")]
    [InlineData("100000")]
    public void BilledAmount_AcceptsPositiveAmountsInCents(string input)
    {
        var amount = decimal.Parse(input, CultureInfo.InvariantCulture);
        Assert.Equal(amount, ClaimEndpoints.ParseBilledAmount(amount));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("0")]
    [InlineData("-5")]
    [InlineData("100000.01")]
    [InlineData("12.345")]
    public void BilledAmount_RejectsMissingNonPositiveTooLargeAndFractionalCents(string? input) =>
        Assert.Throws<HealthWeb.Shared.ApiException>(() =>
            ClaimEndpoints.ParseBilledAmount(input is null ? null : decimal.Parse(input, CultureInfo.InvariantCulture)));

    private sealed class FixedClock(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }
}

[Collection("member-database")]
public sealed class ClaimTests(MemberApiFactory factory) : DatabaseTests(factory)
{
    private const string Path = ClaimEndpoints.Path;
    private const int DemoMember = 1;
    private const int Member = 8;

    [Fact]
    public async Task SeededDemoMember_HasClaimsInEveryStatusNewestFirst()
    {
        using var response = await SendAsync(HttpMethod.Get, Path, DemoMember);
        var body = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var claims = body.EnumerateArray().ToList();
        Assert.True(claims.Count >= 5);
        AssertProperties(claims[0],
            "claimId", "claimNumber", "claimType", "serviceDate", "description", "billedAmount", "allowedAmount",
            "memberOwes", "status", "statusReason", "submittedAt", "updatedAt", "provider");
        AssertProperties(claims[0].GetProperty("provider"),
            "providerId", "type", "name", "practiceName", "city", "state", "inNetwork");

        var statuses = claims.Select(c => c.GetProperty("status").GetString()).ToHashSet();
        Assert.Superset(new HashSet<string?> { "submitted", "in_review", "approved", "denied", "paid" }, statuses);
        var dates = claims.Select(c => c.GetProperty("serviceDate").GetString()!).ToList();
        Assert.Equal(dates.OrderByDescending(d => d, StringComparer.Ordinal), dates);

        var denied = claims.First(c => c.GetProperty("status").GetString() == "denied");
        Assert.False(denied.GetProperty("provider").GetProperty("inNetwork").GetBoolean());
        Assert.False(string.IsNullOrEmpty(denied.GetProperty("statusReason").GetString()));
        Assert.StartsWith("CLM-", denied.GetProperty("claimNumber").GetString());
    }

    [Fact]
    public async Task InNetworkClaim_CanBeFiledAndViewed_ButNotByAnotherMember()
    {
        var providerId = await ProviderAsync("dentist");
        var serviceDate = Today(-5);

        using var created = await SendAsync(HttpMethod.Post, Path, Member, JsonBody(Json(new
        {
            claimType = "Dental",
            serviceDate,
            providerId,
            description = "  Filling  ",
            billedAmount = 180.25m,
        })));
        var claim = await ReadJsonAsync(created);

        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var id = claim.GetProperty("claimId").GetInt32();
        Assert.Equal($"CLM-{id:D7}", claim.GetProperty("claimNumber").GetString());
        Assert.Equal("dental", claim.GetProperty("claimType").GetString());
        Assert.Equal(serviceDate, claim.GetProperty("serviceDate").GetString());
        Assert.Equal("Filling", claim.GetProperty("description").GetString());
        Assert.Equal(180.25m, claim.GetProperty("billedAmount").GetDecimal());
        Assert.Equal("submitted", claim.GetProperty("status").GetString());
        Assert.Equal(JsonValueKind.Null, claim.GetProperty("allowedAmount").ValueKind);
        Assert.True(claim.GetProperty("provider").GetProperty("inNetwork").GetBoolean());
        Assert.Equal(providerId, claim.GetProperty("provider").GetProperty("providerId").GetInt32());
        Assert.Contains(Factory.Metrics.Increments, m =>
            m.Metric == "healthweb.claim.submitted" && m.Tags.Contains("claim_type:dental") && m.Tags.Contains("network:in_network"));

        using var view = await SendAsync(HttpMethod.Get, $"{Path}/{id}", Member);
        Assert.Equal(HttpStatusCode.OK, view.StatusCode);

        using var list = await SendAsync(HttpMethod.Get, Path, Member);
        Assert.Contains(id, (await ReadJsonAsync(list)).EnumerateArray().Select(c => c.GetProperty("claimId").GetInt32()));

        using var otherMember = await SendAsync(HttpMethod.Get, $"{Path}/{id}", DemoMember);
        Assert.Equal(HttpStatusCode.NotFound, otherMember.StatusCode);
    }

    [Fact]
    public async Task OutOfNetworkClaim_KeepsTheProviderName_AndWorksOverTheSocket()
    {
        using var socket = await Factory.Server.ConnectMemberSocketAsync();
        var reply = await socket.RequestAsync(new
        {
            type = "request",
            id = "claim-1",
            method = "POST",
            path = Path,
            token = TestTokens.For(Member),
            body = new
            {
                claimType = "vision",
                serviceDate = Today(-30),
                providerName = "Northside Eye Care",
                description = "Contact lens fitting",
                billedAmount = 95m,
            },
        });

        Assert.Equal(201, reply.GetProperty("status").GetInt32());
        var provider = reply.GetProperty("body").GetProperty("provider");
        Assert.Equal("Northside Eye Care", provider.GetProperty("name").GetString());
        Assert.False(provider.GetProperty("inNetwork").GetBoolean());
        Assert.Equal(JsonValueKind.Null, provider.GetProperty("providerId").ValueKind);
    }

    public static TheoryData<string> InvalidClaims() => new()
    {
        Json(new { serviceDate = Today(-1), providerName = "X", description = "d", billedAmount = 10 }),
        Json(new { claimType = "chiropractic", serviceDate = Today(-1), providerName = "X", description = "d", billedAmount = 10 }),
        Json(new { claimType = "medical", serviceDate = Today(1), providerName = "X", description = "d", billedAmount = 10 }),
        Json(new { claimType = "medical", serviceDate = Today(-400), providerName = "X", description = "d", billedAmount = 10 }),
        Json(new { claimType = "medical", serviceDate = Today(-1), description = "d", billedAmount = 10 }),
        Json(new { claimType = "medical", serviceDate = Today(-1), providerName = "X", description = "  ", billedAmount = 10 }),
        Json(new { claimType = "medical", serviceDate = Today(-1), providerName = "X", description = "d", billedAmount = 0 }),
        Json(new { claimType = "medical", serviceDate = Today(-1), providerName = "X", description = new string('a', 501), billedAmount = 10 }),
    };

    [Theory]
    [MemberData(nameof(InvalidClaims))]
    public async Task InvalidClaims_Return400(string body)
    {
        using var response = await SendAsync(HttpMethod.Post, Path, Member, JsonBody(body));
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        AssertError(await ReadJsonAsync(response), "validation_failed");
    }

    [Fact]
    public async Task ProviderMustExistAndMatchTheClaimType()
    {
        using var unknown = await SendAsync(HttpMethod.Post, Path, Member, JsonBody(Json(new
        {
            claimType = "medical", serviceDate = Today(-2), providerId = 999_999, description = "Visit", billedAmount = 50,
        })));
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);

        var pharmacy = await ProviderAsync("pharmacy");
        using var mismatch = await SendAsync(HttpMethod.Post, Path, Member, JsonBody(Json(new
        {
            claimType = "medical", serviceDate = Today(-2), providerId = pharmacy, description = "Visit", billedAmount = 50,
        })));
        Assert.Equal(HttpStatusCode.BadRequest, mismatch.StatusCode);
        AssertError(await ReadJsonAsync(mismatch), "validation_failed");
    }

    [Fact]
    public async Task WithTheFlagOff_ClaimsEndpointsAnswer404()
    {
        Factory.Flags.Set(FeatureFlagNames.Claims, false);
        try
        {
            using var list = await SendAsync(HttpMethod.Get, Path, DemoMember);
            Assert.Equal(HttpStatusCode.NotFound, list.StatusCode);
            AssertError(await ReadJsonAsync(list), "not_found");

            using var create = await SendAsync(HttpMethod.Post, Path, Member, JsonBody(Json(new
            {
                claimType = "medical", serviceDate = Today(-1), providerName = "X", description = "d", billedAmount = 10,
            })));
            Assert.Equal(HttpStatusCode.NotFound, create.StatusCode);
        }
        finally
        {
            Factory.Flags.Set(FeatureFlagNames.Claims, true);
        }
    }

    [Fact]
    public async Task ClaimsRequireSignIn()
    {
        using var client = Factory.CreateClient();
        using var response = await client.GetAsync(Path);
        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    private static async Task<int> ProviderAsync(string type)
    {
        await using var connection = new SqlConnection(
            Environment.GetEnvironmentVariable(MemberApiFactory.ConnectionStringVariable));
        await connection.OpenAsync();
        await using var command = new SqlCommand(
            "SELECT TOP 1 provider_id FROM dbo.providers WHERE type = @type ORDER BY provider_id", connection);
        command.Parameters.AddWithValue("@type", type);
        return (int)(await command.ExecuteScalarAsync())!;
    }

    private static string Today(int days) =>
        DateTime.UtcNow.Date.AddDays(days).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static string Json(object value) => JsonSerializer.Serialize(value);
}
