using System.Globalization;
using System.IdentityModel.Tokens.Jwt;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using HealthWeb.Shared;
using Microsoft.Data.SqlClient;
using Microsoft.IdentityModel.Tokens;
using Xunit;

namespace Auth.Api.Tests;

[Collection(SqlDatabaseCollection.Name)]
public sealed class AuthEndpointTests(SqlDatabaseFixture database)
{
    private const string SkipReason = "Set AUTH_TEST_SQL_CONNECTION_STRING to a SQL Server login with CREATE DATABASE rights.";
    private const string Password = "Correct-Horse-1";
    private const string DemoEmail = "demo.member@example.com";
    private const string DemoPassword = "Demo1234!";
    private const string RegisterPath = "/api/v1/auth/register";
    private const string LoginPath = "/api/v1/auth/login";

    [SkippableFact]
    public async Task RegisterThenLogin_ReturnsContractShapes()
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        var email = UniqueEmail();
        await using var factory = new LenientAuthFactory(database);
        using var client = factory.CreateClient();

        var register = await client.PostAsJsonAsync(RegisterPath, ValidRegistration(email));
        Assert.Equal(HttpStatusCode.Created, register.StatusCode);
        using var registered = await ReadJsonAsync(register);
        AssertPropertyNames(registered.RootElement, "memberId", "memberNumber", "email");
        var memberId = registered.RootElement.GetProperty("memberId").GetInt32();
        Assert.Matches(@"^HW\d{9}$", registered.RootElement.GetProperty("memberNumber").GetString());
        Assert.Equal(email, registered.RootElement.GetProperty("email").GetString());

        var login = await client.PostAsJsonAsync(LoginPath, new { email, password = Password });
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        using var loggedIn = await ReadJsonAsync(login);
        AssertPropertyNames(loggedIn.RootElement, "accessToken", "tokenType", "expiresIn", "member");
        Assert.Equal("Bearer", loggedIn.RootElement.GetProperty("tokenType").GetString());
        Assert.Equal(28800, loggedIn.RootElement.GetProperty("expiresIn").GetInt32());
        var member = loggedIn.RootElement.GetProperty("member");
        AssertPropertyNames(member, "memberId", "firstName", "lastName");
        Assert.Equal(memberId, member.GetProperty("memberId").GetInt32());
        Assert.Equal("Test", member.GetProperty("firstName").GetString());
        Assert.Equal("Member", member.GetProperty("lastName").GetString());
    }

    [SkippableFact]
    public async Task LoginToken_ValidatesWithSharedKeyAndCarriesClaims()
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        var email = UniqueEmail();
        await using var factory = new LenientAuthFactory(database);
        using var client = factory.CreateClient();
        var registered = await RegisterAsync(client, email);

        var login = await client.PostAsJsonAsync(LoginPath, new { email, password = Password });
        using var loggedIn = await ReadJsonAsync(login);
        var accessToken = loggedIn.RootElement.GetProperty("accessToken").GetString()!;

        var validated = new JwtSecurityTokenHandler().ValidateToken(accessToken, new TokenValidationParameters
        {
            ValidIssuer = "healthweb-demo",
            ValidAudience = "healthweb-demo",
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(AuthFactory.SigningKey)),
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateIssuerSigningKey = true,
            ValidateLifetime = true,
        }, out var securityToken);

        var jwt = Assert.IsType<JwtSecurityToken>(securityToken);
        Assert.Equal(registered.MemberId.ToString(CultureInfo.InvariantCulture), jwt.Subject);
        Assert.Equal(email, jwt.Claims.Single(c => c.Type == "email").Value);
        Assert.Equal("Test Member", jwt.Claims.Single(c => c.Type == "name").Value);
        Assert.InRange((jwt.ValidTo - jwt.IssuedAt).TotalSeconds, 28799.0, 28801.0);
        Assert.NotNull(validated);
    }

    [SkippableFact]
    public async Task RegisterDuplicateEmail_ReturnsConflict_CaseInsensitive()
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        var email = UniqueEmail();
        await using var factory = new LenientAuthFactory(database);
        using var client = factory.CreateClient();
        await RegisterAsync(client, email);

        var duplicate = await client.PostAsJsonAsync(RegisterPath, ValidRegistration(email.ToUpperInvariant()));

        var (code, _) = await ReadErrorAsync(duplicate);
        Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
        Assert.Equal("conflict", code);
    }

    [SkippableFact]
    public async Task RegisterStoresPbkdf2HashAndFirstOfMonthEffectiveDate()
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        var email = UniqueEmail();
        await using var factory = new LenientAuthFactory(database);
        using var client = factory.CreateClient();
        await RegisterAsync(client, email);

        var (hash, effectiveDate) = await ReadCredentialAsync(email);

        Assert.StartsWith("pbkdf2$sha256$100000$", hash);
        Assert.DoesNotContain(Password, hash);
        Assert.True(PasswordHasher.Verify(Password, hash));
        var today = DateTime.UtcNow;
        Assert.Equal(new DateTime(today.Year, today.Month, 1), effectiveDate);
    }

    [SkippableFact]
    public async Task SeededDemoMember_LogsInWithDemoPassword_InStrictMode()
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        await using var factory = new StrictAuthFactory(database);
        using var client = factory.CreateClient();

        var login = await client.PostAsJsonAsync(LoginPath, new { email = DemoEmail, password = DemoPassword });

        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        using var loggedIn = await ReadJsonAsync(login);
        var member = loggedIn.RootElement.GetProperty("member");
        Assert.Equal(1, member.GetProperty("memberId").GetInt32());
        Assert.Equal("Alex", member.GetProperty("firstName").GetString());
        Assert.Equal("Rivera", member.GetProperty("lastName").GetString());
    }

    [SkippableFact]
    public async Task SeededDemoMember_LogsInWithDemoPassword_InLenientMode()
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        await using var factory = new LenientAuthFactory(database);
        using var client = factory.CreateClient();

        var login = await client.PostAsJsonAsync(LoginPath, new { email = DemoEmail, password = DemoPassword });

        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
    }

    [SkippableFact]
    public async Task WrongPassword_IsAcceptedInLenientMode()
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        await using var factory = new LenientAuthFactory(database);
        using var client = factory.CreateClient();

        var login = await client.PostAsJsonAsync(LoginPath, new { email = DemoEmail, password = "not-the-password" });

        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
    }

    [SkippableFact]
    public async Task WrongPassword_FailsInStrictMode()
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        await using var factory = new StrictAuthFactory(database);
        using var client = factory.CreateClient();

        var login = await client.PostAsJsonAsync(LoginPath, new { email = DemoEmail, password = "not-the-password" });

        var (code, _) = await ReadErrorAsync(login);
        Assert.Equal(HttpStatusCode.Unauthorized, login.StatusCode);
        Assert.Equal("unauthorized", code);
    }

    [SkippableFact]
    public async Task UnknownEmail_Returns401_InLenientMode()
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        await using var factory = new LenientAuthFactory(database);
        using var client = factory.CreateClient();

        var login = await client.PostAsJsonAsync(LoginPath, new { email = UniqueEmail(), password = Password });

        var (code, _) = await ReadErrorAsync(login);
        Assert.Equal(HttpStatusCode.Unauthorized, login.StatusCode);
        Assert.Equal("unauthorized", code);
    }

    [SkippableFact]
    public async Task UnknownEmail_Returns401_InStrictMode()
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        await using var factory = new StrictAuthFactory(database);
        using var client = factory.CreateClient();

        var login = await client.PostAsJsonAsync(LoginPath, new { email = UniqueEmail(), password = Password });

        var (code, _) = await ReadErrorAsync(login);
        Assert.Equal(HttpStatusCode.Unauthorized, login.StatusCode);
        Assert.Equal("unauthorized", code);
    }

    [SkippableTheory]
    [InlineData("email", null)]
    [InlineData("email", "not-an-email")]
    [InlineData("password", "short")]
    [InlineData("firstName", "")]
    [InlineData("dob", "not-a-date")]
    [InlineData("dob", "2999-01-01")]
    [InlineData("zip", "1234")]
    [InlineData("planId", 999)]
    public async Task Register_InvalidField_ReturnsValidationFailed(string field, object? value)
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        var body = ValidRegistration(UniqueEmail());
        body[field] = value;
        await using var factory = new LenientAuthFactory(database);
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync(RegisterPath, body);

        var (code, _) = await ReadErrorAsync(response);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("validation_failed", code);
    }

    [SkippableFact]
    public async Task Register_LastNameTooLong_ReturnsValidationFailed()
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        var body = ValidRegistration(UniqueEmail());
        body["lastName"] = new string('x', 61);
        await using var factory = new LenientAuthFactory(database);
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync(RegisterPath, body);

        var (code, _) = await ReadErrorAsync(response);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("validation_failed", code);
    }

    [SkippableFact]
    public async Task Register_MalformedJson_ReturnsValidationFailed()
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        await using var factory = new LenientAuthFactory(database);
        using var client = factory.CreateClient();

        var response = await client.PostAsync(RegisterPath, new StringContent("{", Encoding.UTF8, "application/json"));

        var (code, _) = await ReadErrorAsync(response);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("validation_failed", code);
    }

    [SkippableFact]
    public async Task Login_MissingPassword_ReturnsValidationFailed()
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        await using var factory = new LenientAuthFactory(database);
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync(LoginPath, new { email = DemoEmail, password = "" });

        var (code, _) = await ReadErrorAsync(response);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("validation_failed", code);
    }

    [SkippableFact]
    public async Task ErrorBody_CarriesContractEnvelope()
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        await using var factory = new StrictAuthFactory(database);
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync(LoginPath, new { email = UniqueEmail(), password = Password });

        using var document = await ReadJsonAsync(response);
        var error = document.RootElement.GetProperty("error");
        AssertPropertyNames(error, "code", "message", "traceId");
    }

    [SkippableFact]
    public async Task Readyz_WithDatabase_Returns200()
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        await using var factory = new LenientAuthFactory(database);
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/readyz");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [SkippableFact]
    public async Task Logs_NeverContainPasswordOrToken()
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        var email = UniqueEmail();
        var secretPassword = "Log-Secret-" + Guid.NewGuid().ToString("N");
        string token = "";
        long memberId = 0;

        var logs = await CaptureConsoleAsync(async () =>
        {
            await using var factory = new LenientAuthFactory(database);
            using var client = factory.CreateClient();
            var registered = await RegisterAsync(client, email, secretPassword);
            memberId = registered.MemberId;

            var login = await client.PostAsJsonAsync(LoginPath, new { email, password = secretPassword });
            using var loggedIn = await ReadJsonAsync(login);
            token = loggedIn.RootElement.GetProperty("accessToken").GetString()!;
        });

        Assert.Contains($"Member {memberId} registered", logs);
        Assert.Contains($"as member {memberId}", logs);
        Assert.Contains("\"evt.name\":\"auth.login.attempt\"", logs);
        Assert.Contains("\"evt.name\":\"auth.login.success\"", logs);
        Assert.Contains($"\"usr.name\":\"{email.ToLowerInvariant()}\"", logs);
        Assert.DoesNotContain(secretPassword, logs);
        Assert.DoesNotContain(token, logs);
    }

    private static async Task<string> CaptureConsoleAsync(Func<Task> action)
    {
        var original = Console.Out;
        using var captured = new StringWriter();
        Console.SetOut(captured);
        try
        {
            await action();
        }
        finally
        {
            Console.SetOut(original);
        }

        return captured.ToString();
    }

    private const string PasswordPath = "/api/v1/auth/password";

    [SkippableFact]
    public async Task ChangePassword_InStrictMode_RequiresCurrentPasswordAndReplacesIt()
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        var email = UniqueEmail();
        await using var factory = new StrictAuthFactory(database);
        using var client = factory.CreateClient();
        await RegisterAsync(client, email);
        var token = await LoginTokenAsync(client, email, Password);

        using var wrong = await ChangePasswordAsync(client, token, "Not-My-Password-1", "Brand-New-Pass-2");
        Assert.Equal(HttpStatusCode.Forbidden, wrong.StatusCode);
        Assert.Equal("forbidden", (await ReadErrorAsync(wrong)).Code);

        using var changed = await ChangePasswordAsync(client, token, Password, "Brand-New-Pass-2");
        Assert.Equal(HttpStatusCode.NoContent, changed.StatusCode);

        var oldLogin = await client.PostAsJsonAsync(LoginPath, new { email, password = Password });
        Assert.Equal(HttpStatusCode.Unauthorized, oldLogin.StatusCode);
        var newLogin = await client.PostAsJsonAsync(LoginPath, new { email, password = "Brand-New-Pass-2" });
        Assert.Equal(HttpStatusCode.OK, newLogin.StatusCode);
        Assert.True(PasswordHasher.Verify("Brand-New-Pass-2", (await ReadCredentialAsync(email)).Hash));
    }

    [SkippableFact]
    public async Task ChangePassword_InLenientMode_AcceptsAnyCurrentPassword()
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        var email = UniqueEmail();
        await using var factory = new LenientAuthFactory(database);
        using var client = factory.CreateClient();
        await RegisterAsync(client, email);
        var token = await LoginTokenAsync(client, email, "anything");

        using var changed = await ChangePasswordAsync(client, token, "anything", "Brand-New-Pass-3");

        Assert.Equal(HttpStatusCode.NoContent, changed.StatusCode);
        Assert.True(PasswordHasher.Verify("Brand-New-Pass-3", (await ReadCredentialAsync(email)).Hash));
    }

    [SkippableTheory]
    [InlineData("", "Brand-New-Pass-4")]
    [InlineData(Password, "short")]
    [InlineData(Password, Password)]
    public async Task ChangePassword_InvalidInput_ReturnsValidationFailed(string current, string next)
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        var email = UniqueEmail();
        await using var factory = new StrictAuthFactory(database);
        using var client = factory.CreateClient();
        await RegisterAsync(client, email);
        var token = await LoginTokenAsync(client, email, Password);

        using var response = await ChangePasswordAsync(client, token, current, next);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("validation_failed", (await ReadErrorAsync(response)).Code);
    }

    [SkippableFact]
    public async Task ChangePassword_WithoutToken_Returns401()
    {
        Skip.IfNot(database.IsConfigured, SkipReason);
        await using var factory = new StrictAuthFactory(database);
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync(PasswordPath, new { currentPassword = Password, newPassword = "Brand-New-Pass-5" });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal("unauthorized", (await ReadErrorAsync(response)).Code);
    }

    private static async Task<string> LoginTokenAsync(HttpClient client, string email, string password)
    {
        var login = await client.PostAsJsonAsync(LoginPath, new { email, password });
        Assert.Equal(HttpStatusCode.OK, login.StatusCode);
        using var document = await ReadJsonAsync(login);
        return document.RootElement.GetProperty("accessToken").GetString()!;
    }

    private static Task<HttpResponseMessage> ChangePasswordAsync(HttpClient client, string token, string current, string next)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, PasswordPath)
        {
            Content = JsonContent.Create(new { currentPassword = current, newPassword = next }),
        };
        request.Headers.Authorization = new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token);
        return client.SendAsync(request);
    }

    private static Dictionary<string, object?> ValidRegistration(string email) => new()
    {
        ["email"] = email,
        ["password"] = Password,
        ["firstName"] = "Test",
        ["lastName"] = "Member",
        ["dob"] = "1990-02-03",
        ["zip"] = "55374",
        ["planId"] = 1,
    };

    private static async Task<(long MemberId, string MemberNumber)> RegisterAsync(
        HttpClient client,
        string email,
        string password = Password)
    {
        var body = ValidRegistration(email);
        body["password"] = password;
        var response = await client.PostAsJsonAsync(RegisterPath, body);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        using var document = await ReadJsonAsync(response);
        return (document.RootElement.GetProperty("memberId").GetInt64(),
            document.RootElement.GetProperty("memberNumber").GetString()!);
    }

    private async Task<(string Hash, DateTime EffectiveDate)> ReadCredentialAsync(string email)
    {
        await using var connection = new SqlConnection(database.DatabaseConnectionString);
        await connection.OpenAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT c.password_hash, m.effective_date
            FROM dbo.credentials c
            JOIN dbo.members m ON m.member_id = c.member_id
            WHERE c.email = @Email
            """;
        command.Parameters.AddWithValue("@Email", email);
        await using var reader = await command.ExecuteReaderAsync();
        Assert.True(await reader.ReadAsync());
        return (reader.GetString(0), reader.GetDateTime(1));
    }

    private static string UniqueEmail() => $"auth-test-{Guid.NewGuid():N}@example.com";

    private static void AssertPropertyNames(JsonElement element, params string[] expected) =>
        Assert.Equal(expected, element.EnumerateObject().Select(property => property.Name).ToArray());

    private static async Task<JsonDocument> ReadJsonAsync(HttpResponseMessage response) =>
        JsonDocument.Parse(await response.Content.ReadAsStringAsync());

    private static async Task<(string Code, string Message)> ReadErrorAsync(HttpResponseMessage response)
    {
        using var document = await ReadJsonAsync(response);
        var error = document.RootElement.GetProperty("error");
        return (error.GetProperty("code").GetString()!, error.GetProperty("message").GetString()!);
    }
}
