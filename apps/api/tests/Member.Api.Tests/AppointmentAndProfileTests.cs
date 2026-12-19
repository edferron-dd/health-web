using System.Globalization;
using System.Net;
using System.Text.Json;
using HealthWeb.Shared;
using Microsoft.Data.SqlClient;
using Xunit;

namespace Member.Api.Tests;

public sealed class AppointmentValidationTests
{
    private static readonly FixedClock Clock = new(new DateTimeOffset(2026, 3, 1, 12, 0, 0, TimeSpan.Zero));

    [Theory]
    [InlineData("2026-03-02T15:30:00Z", "2026-03-02T15:30:00")]
    [InlineData("2026-03-02T09:45-06:00", "2026-03-02T15:45:00")]
    [InlineData("2027-03-01T12:00:00.000Z", "2027-03-01T12:00:00")]
    public void StartsAt_AcceptsFutureTimesOnAQuarterHour(string input, string expectedUtc)
    {
        var parsed = AppointmentEndpoints.ParseStartsAt(input, Clock);

        Assert.Equal(DateTime.Parse(expectedUtc, CultureInfo.InvariantCulture), parsed);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("2026-03-02T15:30:00")]
    [InlineData("2026-03-02")]
    [InlineData("next tuesday")]
    [InlineData("2026-03-02T15:20:00Z")]
    [InlineData("2026-03-02T15:30:30Z")]
    [InlineData("2026-03-01T12:00:00Z")]
    [InlineData("2026-02-28T15:00:00Z")]
    [InlineData("2027-03-01T12:15:00Z")]
    public void StartsAt_RejectsMissingZoneOffSlotPastAndTooFar(string? input)
    {
        var error = Assert.Throws<ApiException>(() => AppointmentEndpoints.ParseStartsAt(input, Clock));

        Assert.Equal(ApiErrorCode.ValidationFailed, error.Code);
    }

    [Fact]
    public void Reason_IsTrimmedAndBlankBecomesNull()
    {
        Assert.Equal("Checkup", AppointmentEndpoints.ParseReason("  Checkup "));
        Assert.Null(AppointmentEndpoints.ParseReason("   "));
        Assert.Throws<ApiException>(() => AppointmentEndpoints.ParseReason(new string('x', 501)));
    }

    [Fact]
    public void Profile_NormalizesEmailAndBlankPhone()
    {
        var update = MemberEndpoints.ValidateProfile(new UpdateProfileRequest(" Alex ", "Rivera", " Alex@Example.COM ", "55374", " "));

        Assert.Equal("Alex", update.FirstName);
        Assert.Equal("alex@example.com", update.Email);
        Assert.Null(update.Phone);
    }

    [Theory]
    [InlineData("", "Rivera", "a@example.com", "55374", null)]
    [InlineData("Alex", "Rivera", "not-an-email", "55374", null)]
    [InlineData("Alex", "Rivera", "a@example.com", "5537", null)]
    [InlineData("Alex", "Rivera", "a@example.com", "55374", "12345")]
    [InlineData("Alex", "Rivera", "a@example.com", "55374", "call me maybe")]
    public void Profile_RejectsInvalidFields(string first, string last, string email, string zip, string? phone)
    {
        var error = Assert.Throws<ApiException>(() =>
            MemberEndpoints.ValidateProfile(new UpdateProfileRequest(first, last, email, zip, phone)));

        Assert.Equal(ApiErrorCode.ValidationFailed, error.Code);
    }

    private sealed class FixedClock(DateTimeOffset now) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => now;
    }
}

[Collection("member-database")]
public sealed class AppointmentTests(MemberApiFactory factory) : DatabaseTests(factory)
{
    private const string Path = "/api/v1/members/me/appointments";
    private const int Member = 9;
    private const int OtherMember = 10;

    [Fact]
    public async Task SeededDemoMember_HasUpcomingAppointmentsWithProviderDetails()
    {
        using var response = await SendAsync(HttpMethod.Get, Path, 1);
        var body = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.True(body.GetArrayLength() >= 2);
        var first = body[0];
        AssertProperties(first, "appointmentId", "startsAt", "durationMinutes", "reason", "createdAt", "updatedAt", "provider");
        AssertProperties(
            first.GetProperty("provider"),
            "providerId", "type", "name", "practiceName", "specialty", "address", "city", "state", "zip", "phone");
        Assert.EndsWith("Z", first.GetProperty("startsAt").GetString());
    }

    [Fact]
    public async Task Appointment_CanBeScheduledViewedRescheduledAndDeleted()
    {
        var providerId = await FirstProviderAsync("dentist");
        var startsAt = UniqueSlot();

        using var created = await SendAsync(HttpMethod.Post, Path, Member,
            JsonBody(Json(new { providerId, startsAt = Iso(startsAt), reason = "  Cleaning " })));
        var appointment = await ReadJsonAsync(created);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        var id = appointment.GetProperty("appointmentId").GetInt32();
        Assert.Equal(Iso(startsAt), appointment.GetProperty("startsAt").GetString());
        Assert.Equal("Cleaning", appointment.GetProperty("reason").GetString());
        Assert.Equal(30, appointment.GetProperty("durationMinutes").GetInt32());
        Assert.Equal(providerId, appointment.GetProperty("provider").GetProperty("providerId").GetInt32());

        try
        {
            using var list = await SendAsync(HttpMethod.Get, Path, Member);
            Assert.Contains(id, (await ReadJsonAsync(list)).EnumerateArray().Select(a => a.GetProperty("appointmentId").GetInt32()));

            using var otherMemberView = await SendAsync(HttpMethod.Get, $"{Path}/{id}", OtherMember);
            Assert.Equal(HttpStatusCode.NotFound, otherMemberView.StatusCode);

            using var taken = await SendAsync(HttpMethod.Post, Path, OtherMember,
                JsonBody(Json(new { providerId, startsAt = Iso(startsAt) })));
            Assert.Equal(HttpStatusCode.Conflict, taken.StatusCode);
            AssertError(await ReadJsonAsync(taken), "conflict");

            var moved = startsAt.AddMinutes(45);
            using var updated = await SendAsync(HttpMethod.Put, $"{Path}/{id}", Member,
                JsonBody(Json(new { startsAt = Iso(moved), reason = (string?)null })));
            var updatedBody = await ReadJsonAsync(updated);
            Assert.Equal(HttpStatusCode.OK, updated.StatusCode);
            Assert.Equal(Iso(moved), updatedBody.GetProperty("startsAt").GetString());
            Assert.Equal(JsonValueKind.Null, updatedBody.GetProperty("reason").ValueKind);

            using var otherMemberDelete = await SendAsync(HttpMethod.Delete, $"{Path}/{id}", OtherMember);
            Assert.Equal(HttpStatusCode.NotFound, otherMemberDelete.StatusCode);
        }
        finally
        {
            using var deleted = await SendAsync(HttpMethod.Delete, $"{Path}/{id}", Member);
            Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        }

        using var gone = await SendAsync(HttpMethod.Get, $"{Path}/{id}", Member);
        Assert.Equal(HttpStatusCode.NotFound, gone.StatusCode);
    }

    [Fact]
    public async Task Pharmacy_CannotBeBooked()
    {
        var providerId = await FirstProviderAsync("pharmacy");

        using var response = await SendAsync(HttpMethod.Post, Path, Member,
            JsonBody(Json(new { providerId, startsAt = Iso(UniqueSlot()) })));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        AssertError(await ReadJsonAsync(response), "validation_failed");
    }

    [Fact]
    public async Task UnknownProvider_Returns404()
    {
        using var response = await SendAsync(HttpMethod.Post, Path, Member,
            JsonBody(Json(new { providerId = 999_999, startsAt = Iso(UniqueSlot()) })));

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Reschedule_WorksOverTheMemberSocket()
    {
        var providerId = await FirstProviderAsync("medical");
        var startsAt = UniqueSlot();
        using var created = await SendAsync(HttpMethod.Post, Path, Member,
            JsonBody(Json(new { providerId, startsAt = Iso(startsAt) })));
        var id = (await ReadJsonAsync(created)).GetProperty("appointmentId").GetInt32();

        try
        {
            using var socket = await Factory.Server.ConnectMemberSocketAsync();
            var reply = await socket.RequestAsync(new
            {
                type = "request",
                id = "put-1",
                method = "PUT",
                path = $"{Path}/{id}",
                token = TestTokens.For(Member),
                body = new { startsAt = Iso(startsAt.AddMinutes(15)), reason = "Follow-up" },
            });

            Assert.Equal(200, reply.GetProperty("status").GetInt32());
            Assert.Equal("Follow-up", reply.GetProperty("body").GetProperty("reason").GetString());
        }
        finally
        {
            using var _ = await SendAsync(HttpMethod.Delete, $"{Path}/{id}", Member);
        }
    }

    private static readonly Random Slots = new();

    // A quarter-hour slot 60 to 300 days out, so reruns against the same database rarely collide.
    [Fact]
    public async Task Scheduling_LogsAttemptsSuccessesAndFailures()
    {
        var providerId = await FirstProviderAsync("medical");
        var pharmacyId = await FirstProviderAsync("pharmacy");
        var id = 0;

        var original = Console.Out;
        using var captured = new StringWriter();
        Console.SetOut(captured);
        try
        {
            using var created = await SendAsync(HttpMethod.Post, Path, Member,
                JsonBody(Json(new { providerId, startsAt = Iso(UniqueSlot()) })));
            Assert.Equal(HttpStatusCode.Created, created.StatusCode);
            id = (await ReadJsonAsync(created)).GetProperty("appointmentId").GetInt32();

            using var rejected = await SendAsync(HttpMethod.Post, Path, Member,
                JsonBody(Json(new { providerId = pharmacyId, startsAt = Iso(UniqueSlot()) })));
            Assert.Equal(HttpStatusCode.BadRequest, rejected.StatusCode);

            using var deleted = await SendAsync(HttpMethod.Delete, $"{Path}/{id}", Member);
            Assert.Equal(HttpStatusCode.NoContent, deleted.StatusCode);
        }
        finally
        {
            Console.SetOut(original);
        }

        var logs = captured.ToString();
        Assert.Contains("\"evt.name\":\"appointment.schedule.attempt\"", logs);
        Assert.Contains("\"evt.name\":\"appointment.schedule.success\"", logs);
        Assert.Contains("\"evt.name\":\"appointment.schedule.failure\"", logs);
        Assert.Contains("\"evt.name\":\"appointment.cancel.success\"", logs);
        Assert.Contains($"scheduled appointment {id}", logs);
        Assert.Contains("Pharmacies do not take appointments.", logs);
    }

    private static DateTime UniqueSlot()
    {
        var day = DateTime.UtcNow.Date.AddDays(Slots.Next(60, 300));
        return day.AddMinutes(Slots.Next(0, 96) * 15);
    }

    private static string Iso(DateTime utc) => utc.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);

    private static string Json(object value) => JsonSerializer.Serialize(value);

    private static async Task<int> FirstProviderAsync(string type)
    {
        await using var connection = new SqlConnection(
            Environment.GetEnvironmentVariable(MemberApiFactory.ConnectionStringVariable));
        await connection.OpenAsync();
        await using var command = new SqlCommand(
            "SELECT TOP 1 provider_id FROM dbo.providers WHERE type = @type ORDER BY provider_id", connection);
        command.Parameters.AddWithValue("@type", type);
        return (int)(await command.ExecuteScalarAsync())!;
    }
}

[Collection("member-database")]
public sealed class ProfileUpdateTests(MemberApiFactory factory) : DatabaseTests(factory)
{
    private const int Member = 11;

    [Fact]
    public async Task Profile_UpdateChangesNameZipPhoneAndEmail_ThenRestores()
    {
        using var before = await SendAsync(HttpMethod.Get, "/api/v1/members/me", Member);
        var original = await ReadJsonAsync(before);

        try
        {
            using var updated = await SendAsync(HttpMethod.Put, "/api/v1/members/me", Member, JsonBody(JsonSerializer.Serialize(new
            {
                firstName = "Jordan",
                lastName = "Lee",
                email = "Jordan.Lee.Profile@Example.com",
                zip = "55369",
                phone = "763-555-0142",
            })));
            var body = await ReadJsonAsync(updated);

            Assert.Equal(HttpStatusCode.OK, updated.StatusCode);
            Assert.Equal("Jordan", body.GetProperty("firstName").GetString());
            Assert.Equal("jordan.lee.profile@example.com", body.GetProperty("email").GetString());
            Assert.Equal("55369", body.GetProperty("zip").GetString());
            Assert.Equal("763-555-0142", body.GetProperty("phone").GetString());
            Assert.Equal(original.GetProperty("memberNumber").GetString(), body.GetProperty("memberNumber").GetString());
        }
        finally
        {
            using var restored = await SendAsync(HttpMethod.Put, "/api/v1/members/me", Member, JsonBody(JsonSerializer.Serialize(new
            {
                firstName = original.GetProperty("firstName").GetString(),
                lastName = original.GetProperty("lastName").GetString(),
                email = original.GetProperty("email").GetString(),
                zip = original.GetProperty("zip").GetString(),
                phone = (string?)null,
            })));
            Assert.Equal(HttpStatusCode.OK, restored.StatusCode);
        }
    }

    [Fact]
    public async Task Profile_EmailUsedByAnotherMember_Returns409()
    {
        using var response = await SendAsync(HttpMethod.Put, "/api/v1/members/me", Member, JsonBody(JsonSerializer.Serialize(new
        {
            firstName = "Someone",
            lastName = "Else",
            email = "demo.member@example.com",
            zip = "55374",
        })));

        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        AssertError(await ReadJsonAsync(response), "conflict");
    }
}
