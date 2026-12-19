using System.Net;
using System.Net.Http.Headers;
using System.Text.RegularExpressions;
using Xunit;

namespace Member.Api.Tests;

[Collection("member-database")]
public sealed class MemberProfileTests(MemberApiFactory factory) : DatabaseTests(factory)
{
    [Fact]
    public async Task Me_ReturnsSeededMemberInContractShape()
    {
        using var response = await SendAsync(HttpMethod.Get, "/api/v1/members/me", 1);
        var body = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        AssertProperties(body, "memberId", "memberNumber", "firstName", "lastName", "email", "dob", "zip", "phone", "plan");
        Assert.Equal(1, body.GetProperty("memberId").GetInt32());
        Assert.Equal("HW100000001", body.GetProperty("memberNumber").GetString());
        Assert.Equal("Alex", body.GetProperty("firstName").GetString());
        Assert.Equal("Rivera", body.GetProperty("lastName").GetString());
        Assert.Equal("demo.member@example.com", body.GetProperty("email").GetString());
        Assert.Equal("1985-04-12", body.GetProperty("dob").GetString());
        Assert.Equal("55374", body.GetProperty("zip").GetString());

        var plan = body.GetProperty("plan");
        AssertProperties(plan, "planId", "name", "type");
        Assert.Equal(1, plan.GetProperty("planId").GetInt32());
        Assert.Equal("Choice PPO Gold", plan.GetProperty("name").GetString());
        Assert.Equal("PPO", plan.GetProperty("type").GetString());
    }

    [Fact]
    public async Task IdCard_ReturnsSeededPlanValuesForMemberOne()
    {
        using var response = await SendAsync(HttpMethod.Get, "/api/v1/members/me/id-card", 1);
        var body = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        AssertProperties(
            body,
            "memberId", "memberNumber", "memberName", "groupNumber", "planName", "planType", "effectiveDate",
            "rxBin", "rxPcn", "rxGroup", "copays", "payerId", "memberServicesPhone", "providerServicesPhone");
        Assert.Equal(1, body.GetProperty("memberId").GetInt32());
        Assert.Equal("HW100000001", body.GetProperty("memberNumber").GetString());
        Assert.Equal("Alex Rivera", body.GetProperty("memberName").GetString());
        Assert.Equal("GRP-88421", body.GetProperty("groupNumber").GetString());
        Assert.Equal("Choice PPO Gold", body.GetProperty("planName").GetString());
        Assert.Equal("PPO", body.GetProperty("planType").GetString());
        Assert.Equal("2025-01-01", body.GetProperty("effectiveDate").GetString());
        Assert.Equal("610279", body.GetProperty("rxBin").GetString());
        Assert.Equal("9999", body.GetProperty("rxPcn").GetString());
        Assert.Equal("HWRX01", body.GetProperty("rxGroup").GetString());
        Assert.Equal("87726", body.GetProperty("payerId").GetString());

        var copays = body.GetProperty("copays");
        AssertProperties(copays, "primaryCare", "specialist", "urgentCare", "emergencyRoom");
        Assert.Equal(20, copays.GetProperty("primaryCare").GetInt32());
        Assert.Equal(40, copays.GetProperty("specialist").GetInt32());
        Assert.Equal(60, copays.GetProperty("urgentCare").GetInt32());
        Assert.Equal(250, copays.GetProperty("emergencyRoom").GetInt32());
    }

    [Fact]
    public async Task Me_WithoutToken_Returns401ContractError()
    {
        using var response = await SendWithAuthorizationAsync(HttpMethod.Get, "/api/v1/members/me", authorization: null);
        var body = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        AssertError(body, "unauthorized");
    }

    [Fact]
    public async Task IdCard_WithExpiredToken_Returns401ContractError()
    {
        using var response = await SendWithAuthorizationAsync(
            HttpMethod.Get, "/api/v1/members/me/id-card", new AuthenticationHeaderValue("Bearer", TestTokens.Expired(1)));
        var body = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        AssertError(body, "unauthorized");
    }

    [Fact]
    public async Task Me_WithTokenForUnknownMember_Returns404()
    {
        using var response = await SendAsync(HttpMethod.Get, "/api/v1/members/me", 999999);
        var body = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        AssertError(body, "not_found");
    }

    [Fact]
    public async Task Me_IgnoresMemberIdInQueryString()
    {
        using var response = await SendAsync(HttpMethod.Get, "/api/v1/members/me?memberId=2", 1);
        var body = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(1, body.GetProperty("memberId").GetInt32());
    }
}

[Collection("member-database")]
public sealed class WellnessTests(MemberApiFactory factory) : DatabaseTests(factory)
{
    private static readonly Regex UtcSecondsTimestamp = new(@"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$");

    private int EnrollMetricCount() => Factory.Metrics.Increments.Count(increment => increment.Metric == "healthweb.wellness.enroll");

    [Fact]
    public async Task ListPrograms_ReturnsAllProgramsWithEnrolledFlagForCaller()
    {
        using var response = await SendAsync(HttpMethod.Get, "/api/v1/wellness/programs", 1);
        var body = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal(10, body.GetArrayLength());

        var first = body[0];
        AssertProperties(first, "programId", "name", "category", "description", "durationWeeks", "reward", "enrolled");

        var enrolledIds = body.EnumerateArray()
            .Where(item => item.GetProperty("enrolled").GetBoolean())
            .Select(item => item.GetProperty("programId").GetInt32());
        Assert.Equal([1, 4], enrolledIds);
    }

    [Fact]
    public async Task ListPrograms_FiltersByCategory()
    {
        using var response = await SendAsync(HttpMethod.Get, "/api/v1/wellness/programs?category=Fitness", 1);
        var body = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal([1, 2, 9], ProgramIds(body));
        Assert.All(body.EnumerateArray(), item => Assert.Equal("Fitness", item.GetProperty("category").GetString()));
    }

    [Fact]
    public async Task ListPrograms_UnknownCategory_Returns400()
    {
        using var response = await SendAsync(HttpMethod.Get, "/api/v1/wellness/programs?category=Cooking", 1);
        var body = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        AssertError(body, "validation_failed");
    }

    [Fact]
    public async Task GetProgram_ReturnsEnrolledFlagForCaller()
    {
        using var enrolledResponse = await SendAsync(HttpMethod.Get, "/api/v1/wellness/programs/4", 1);
        var enrolled = await ReadJsonAsync(enrolledResponse);

        using var notEnrolledResponse = await SendAsync(HttpMethod.Get, "/api/v1/wellness/programs/3", 1);
        var notEnrolled = await ReadJsonAsync(notEnrolledResponse);

        Assert.Equal(HttpStatusCode.OK, enrolledResponse.StatusCode);
        AssertProperties(enrolled, "programId", "name", "category", "description", "durationWeeks", "reward", "enrolled");
        Assert.Equal("Mindful Minutes", enrolled.GetProperty("name").GetString());
        Assert.Equal("Mental Health", enrolled.GetProperty("category").GetString());
        Assert.True(enrolled.GetProperty("enrolled").GetBoolean());
        Assert.False(notEnrolled.GetProperty("enrolled").GetBoolean());
    }

    [Fact]
    public async Task GetProgram_Unknown_Returns404()
    {
        using var response = await SendAsync(HttpMethod.Get, "/api/v1/wellness/programs/9999", 1);
        var body = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        AssertError(body, "not_found");
    }

    [Fact]
    public async Task ListEnrollments_ReturnsCallersEnrollmentsInContractShape()
    {
        using var response = await SendAsync(HttpMethod.Get, "/api/v1/wellness/enrollments", 1);
        var body = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal([1, 4], ProgramIds(body));

        var enrollment = body[0];
        AssertProperties(enrollment, "enrollmentId", "programId", "programName", "enrolledAt", "status");
        Assert.Equal("Walk 10K Challenge", enrollment.GetProperty("programName").GetString());
        Assert.Equal("active", enrollment.GetProperty("status").GetString());
        Assert.Matches(UtcSecondsTimestamp, enrollment.GetProperty("enrolledAt").GetString()!);
    }

    [Fact]
    public async Task EnrollAndUnenroll_RoundTripUpdatesEnrolledFlag()
    {
        const int memberId = 2;
        const int programId = 1;

        try
        {
            using var enrollResponse = await SendAsync(
                HttpMethod.Post,
                $"/api/v1/wellness/programs/{programId}/enroll",
                memberId,
                JsonBody("{\"memberId\":1,\"programId\":9}"));
            var enrollment = await ReadJsonAsync(enrollResponse);

            Assert.Equal(HttpStatusCode.Created, enrollResponse.StatusCode);
            AssertProperties(enrollment, "enrollmentId", "programId", "programName", "enrolledAt", "status");
            Assert.Equal(programId, enrollment.GetProperty("programId").GetInt32());
            Assert.Equal("Walk 10K Challenge", enrollment.GetProperty("programName").GetString());
            Assert.Equal("active", enrollment.GetProperty("status").GetString());
            Assert.Matches(UtcSecondsTimestamp, enrollment.GetProperty("enrolledAt").GetString()!);

            using var afterEnroll = await SendAsync(HttpMethod.Get, $"/api/v1/wellness/programs/{programId}", memberId);
            Assert.True((await ReadJsonAsync(afterEnroll)).GetProperty("enrolled").GetBoolean());

            using var duplicate = await SendAsync(HttpMethod.Post, $"/api/v1/wellness/programs/{programId}/enroll", memberId);
            Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
            AssertError(await ReadJsonAsync(duplicate), "conflict");

            using var listed = await SendAsync(HttpMethod.Get, "/api/v1/wellness/enrollments", memberId);
            Assert.Contains(programId, ProgramIds(await ReadJsonAsync(listed)));

            using var unenroll = await SendAsync(HttpMethod.Delete, $"/api/v1/wellness/programs/{programId}/enroll", memberId);
            Assert.Equal(HttpStatusCode.NoContent, unenroll.StatusCode);

            using var unenrollAgain = await SendAsync(HttpMethod.Delete, $"/api/v1/wellness/programs/{programId}/enroll", memberId);
            Assert.Equal(HttpStatusCode.NoContent, unenrollAgain.StatusCode);

            using var afterUnenroll = await SendAsync(HttpMethod.Get, $"/api/v1/wellness/programs/{programId}", memberId);
            Assert.False((await ReadJsonAsync(afterUnenroll)).GetProperty("enrolled").GetBoolean());
        }
        finally
        {
            using var cleanup = await SendAsync(HttpMethod.Delete, $"/api/v1/wellness/programs/{programId}/enroll", memberId);
        }
    }

    [Fact]
    public async Task Enroll_RecordsMetricOnlyOnSuccess()
    {
        const int memberId = 2;
        const int programId = 1;

        try
        {
            var before = EnrollMetricCount();

            using var first = await SendAsync(HttpMethod.Post, $"/api/v1/wellness/programs/{programId}/enroll", memberId);
            using var second = await SendAsync(HttpMethod.Post, $"/api/v1/wellness/programs/{programId}/enroll", memberId);

            Assert.Equal(HttpStatusCode.Created, first.StatusCode);
            Assert.Equal(HttpStatusCode.Conflict, second.StatusCode);
            Assert.Equal(before + 1, EnrollMetricCount());
            Assert.Contains(Factory.Metrics.Increments, increment =>
                increment.Metric == "healthweb.wellness.enroll" && increment.Tags.SequenceEqual(["program_id:1"]));
        }
        finally
        {
            using var cleanup = await SendAsync(HttpMethod.Delete, $"/api/v1/wellness/programs/{programId}/enroll", memberId);
        }
    }

    [Fact]
    public async Task Enroll_UnknownProgram_Returns404()
    {
        using var response = await SendAsync(HttpMethod.Post, "/api/v1/wellness/programs/9999/enroll", 2);
        var body = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        AssertError(body, "not_found");
    }

    [Fact]
    public async Task Unenroll_UnknownProgram_Returns404()
    {
        using var response = await SendAsync(HttpMethod.Delete, "/api/v1/wellness/programs/9999/enroll", 2);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Enrollments_WithoutToken_Returns401()
    {
        using var response = await SendWithAuthorizationAsync(HttpMethod.Get, "/api/v1/wellness/enrollments", authorization: null);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }
}

[Collection("member-database")]
public sealed class MemberIsolationTests(MemberApiFactory factory) : DatabaseTests(factory)
{
    [Fact]
    public async Task Profile_NeverReturnsAnotherMembersRecord()
    {
        using var profileResponse = await SendAsync(HttpMethod.Get, "/api/v1/members/me?memberId=1", 2);
        var profile = await ReadJsonAsync(profileResponse);

        using var cardResponse = await SendAsync(HttpMethod.Get, "/api/v1/members/me/id-card?memberId=1", 2);
        var card = await ReadJsonAsync(cardResponse);

        Assert.Equal(2, profile.GetProperty("memberId").GetInt32());
        Assert.Equal("Tariq", profile.GetProperty("firstName").GetString());
        Assert.Equal("HW100000002", profile.GetProperty("memberNumber").GetString());
        Assert.Equal(2, card.GetProperty("memberId").GetInt32());
        Assert.Equal("Tariq Brooks", card.GetProperty("memberName").GetString());
        Assert.DoesNotContain("HW100000001", card.GetRawText());
        Assert.DoesNotContain("Rivera", profile.GetRawText());
    }

    [Fact]
    public async Task Enrollments_ListOnlyCallersRows()
    {
        using var memberTwo = await SendAsync(HttpMethod.Get, "/api/v1/wellness/enrollments", 2);
        using var memberOne = await SendAsync(HttpMethod.Get, "/api/v1/wellness/enrollments", 1);

        Assert.Equal(new[] { 3 }, ProgramIds(await ReadJsonAsync(memberTwo)));
        Assert.Equal(new[] { 1, 4 }, ProgramIds(await ReadJsonAsync(memberOne)));
    }

    [Fact]
    public async Task Unenroll_DoesNotRemoveOtherMembersEnrollmentInSameProgram()
    {
        const int programId = 1;

        try
        {
            using var enroll = await SendAsync(HttpMethod.Post, $"/api/v1/wellness/programs/{programId}/enroll", 2);
            Assert.Equal(HttpStatusCode.Created, enroll.StatusCode);

            using var unenroll = await SendAsync(HttpMethod.Delete, $"/api/v1/wellness/programs/{programId}/enroll", 2);
            Assert.Equal(HttpStatusCode.NoContent, unenroll.StatusCode);

            using var memberOne = await SendAsync(HttpMethod.Get, "/api/v1/wellness/enrollments", 1);
            using var memberThree = await SendAsync(HttpMethod.Get, "/api/v1/wellness/enrollments", 3);
            using var memberTwo = await SendAsync(HttpMethod.Get, "/api/v1/wellness/enrollments", 2);

            Assert.Contains(programId, ProgramIds(await ReadJsonAsync(memberOne)));
            Assert.Equal(new[] { programId }, ProgramIds(await ReadJsonAsync(memberThree)));
            Assert.DoesNotContain(programId, ProgramIds(await ReadJsonAsync(memberTwo)));
        }
        finally
        {
            using var cleanup = await SendAsync(HttpMethod.Delete, $"/api/v1/wellness/programs/{programId}/enroll", 2);
        }
    }

    [Fact]
    public async Task Token_WithNonNumericSubject_Returns401()
    {
        using var response = await SendWithAuthorizationAsync(
            HttpMethod.Get, "/api/v1/members/me", new AuthenticationHeaderValue("Bearer", TestTokens.ForSubject("member-one")));
        var body = await ReadJsonAsync(response);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        AssertError(body, "unauthorized");
    }

    [Fact]
    public async Task Token_SignedWithWrongKey_Returns401()
    {
        using var response = await SendWithAuthorizationAsync(
            HttpMethod.Get, "/api/v1/wellness/enrollments", new AuthenticationHeaderValue("Bearer", TestTokens.SignedWithWrongKey(1)));

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }
}
