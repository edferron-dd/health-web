using System.Globalization;
using System.Text.RegularExpressions;
using Dapper;
using HealthWeb.Shared;
using Microsoft.Data.SqlClient;

namespace Auth.Api;

public sealed class AuthService(
    ISqlConnectionFactory connections,
    AccessTokenIssuer tokens,
    IMetrics metrics,
    IConfiguration configuration,
    ILogger<AuthService> logger)
{
    private const string RegisterMetric = "healthweb.auth.register";
    private const string LoginMetric = "healthweb.auth.login";
    private const string PasswordMetric = "healthweb.auth.password_change";
    private const string Success = "result:success";
    private const string Failure = "result:failure";
    private const int DefaultPlanId = 1;
    private const int MinPasswordLength = 8;
    private const int MaxNameLength = 60;
    private const int MaxEmailLength = 200;
    private const int SqlDuplicateKey = 2601;
    private const int SqlUniqueConstraint = 2627;
    private const string InvalidCredentials = "Invalid email or password.";

    private static readonly Regex EmailPattern = new(@"^[^@\s]+@[^@\s]+\.[^@\s]+$", RegexOptions.CultureInvariant);
    private static readonly Regex ZipPattern = new(@"^\d{5}$", RegexOptions.CultureInvariant);

    private readonly bool _lenient = configuration.GetValue<bool>("DEMO_LENIENT_AUTH");

    public async Task<RegisterResponse> RegisterAsync(RegisterRequest? request)
    {
        try
        {
            var response = await RegisterCoreAsync(request);
            metrics.Increment(RegisterMetric, Success);
            return response;
        }
        catch
        {
            metrics.Increment(RegisterMetric, Failure);
            throw;
        }
    }

    public async Task<LoginResponse> LoginAsync(LoginRequest? request)
    {
        // Username is the sign-in email. The password is never logged.
        var username = request?.Email?.Trim().ToLowerInvariant() ?? "";
        using var scope = logger.BeginScope(new Dictionary<string, object?>
        {
            ["usr.name"] = username,
            ["evt.category"] = "authentication",
        });
        LogLogin(LogLevel.Information, "attempt", "Login attempt for {Username:l}", username);
        try
        {
            var response = await LoginCoreAsync(request);
            metrics.Increment(LoginMetric, Success);
            LogLogin(LogLevel.Information, "success", "Login succeeded for {Username:l} as member {MemberId}",
                username, response.Member.MemberId);
            return response;
        }
        catch (LoginRejectedException rejected)
        {
            metrics.Increment(LoginMetric, Failure);
            LogLogin(LogLevel.Warning, "failure", "Login failed for {Username:l}: {FailureReason:l}",
                username, rejected.Reason);
            throw rejected.Error;
        }
        catch (ApiException error)
        {
            metrics.Increment(LoginMetric, Failure);
            LogLogin(LogLevel.Warning, "failure", "Login failed for {Username:l}: {FailureReason:l} ({ErrorMessage:l})",
                username, "invalid_request", error.Message);
            throw;
        }
        catch (Exception error)
        {
            metrics.Increment(LoginMetric, Failure);
            using (logger.BeginScope(LoginEvent("failure")))
            {
                logger.LogError(error, "Login errored for {Username:l}", username);
            }
            throw;
        }
    }

    private void LogLogin(LogLevel level, string outcome, string message, params object?[] args)
    {
        using (logger.BeginScope(LoginEvent(outcome)))
        {
#pragma warning disable CA2254 // The templates are the constants passed by LoginAsync.
            logger.Log(level, message, args);
#pragma warning restore CA2254
        }
    }

    private static Dictionary<string, object?> LoginEvent(string outcome) => new()
    {
        ["evt.name"] = $"auth.login.{outcome}",
        ["evt.outcome"] = outcome,
    };

    /// <summary>A rejected sign-in: the API answers with <see cref="Error"/>, the logs record <see cref="Reason"/>.</summary>
    private sealed class LoginRejectedException(string reason, ApiException error) : Exception(error.Message)
    {
        public string Reason { get; } = reason;
        public ApiException Error { get; } = error;
    }

    public async Task ChangePasswordAsync(int memberId, ChangePasswordRequest? request)
    {
        try
        {
            await ChangePasswordCoreAsync(memberId, request);
            metrics.Increment(PasswordMetric, Success);
        }
        catch
        {
            metrics.Increment(PasswordMetric, Failure);
            throw;
        }
    }

    // Same leniency as login: with DEMO_LENIENT_AUTH=true the current password only has to be present.
    private async Task ChangePasswordCoreAsync(int memberId, ChangePasswordRequest? request)
    {
        if (request is null)
        {
            throw Invalid("Request body is required.");
        }
        if (string.IsNullOrEmpty(request.CurrentPassword))
        {
            throw Invalid("Current password is required.");
        }
        if (string.IsNullOrEmpty(request.NewPassword) || request.NewPassword.Length < MinPasswordLength)
        {
            throw Invalid($"New password must be at least {MinPasswordLength} characters.");
        }
        if (request.NewPassword == request.CurrentPassword)
        {
            throw Invalid("New password must be different from the current password.");
        }

        await using var connection = await connections.OpenAsync();
        var storedHash = await connection.QuerySingleOrDefaultAsync<string>(
            "SELECT password_hash FROM dbo.credentials WHERE member_id = @MemberId",
            new { MemberId = memberId })
            ?? throw new ApiException(ApiErrorCode.NotFound, "Member not found.");

        if (!_lenient && !PasswordHasher.Verify(request.CurrentPassword, storedHash))
        {
            throw new ApiException(ApiErrorCode.Forbidden, "Current password is incorrect.");
        }

        await connection.ExecuteAsync(
            "UPDATE dbo.credentials SET password_hash = @PasswordHash WHERE member_id = @MemberId",
            new { MemberId = memberId, PasswordHash = PasswordHasher.Hash(request.NewPassword) });
        logger.LogInformation("Member {MemberId} changed their password", memberId);
    }

    private async Task<RegisterResponse> RegisterCoreAsync(RegisterRequest? request)
    {
        var input = ValidateRegistration(request);

        await using var connection = await connections.OpenAsync();
        await using var transaction = await connection.BeginTransactionAsync();

        var planExists = await connection.ExecuteScalarAsync<int>(
            "SELECT COUNT(1) FROM dbo.plans WHERE plan_id = @PlanId",
            new { input.PlanId },
            transaction);
        if (planExists == 0)
        {
            throw new ApiException(ApiErrorCode.ValidationFailed, "Unknown planId.");
        }

        var emailTaken = await connection.ExecuteScalarAsync<int>(
            "SELECT COUNT(1) FROM dbo.credentials WHERE email = @Email",
            new { input.Email },
            transaction);
        if (emailTaken > 0)
        {
            throw DuplicateEmail();
        }

        var nextNumber = await connection.ExecuteScalarAsync<long>(
            """
            SELECT ISNULL(MAX(CAST(SUBSTRING(member_number, 3, 9) AS BIGINT)), 100000000) + 1
            FROM dbo.members WITH (UPDLOCK, HOLDLOCK)
            WHERE member_number LIKE 'HW[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'
            """,
            transaction: transaction);
        var memberNumber = "HW" + nextNumber.ToString("D9", CultureInfo.InvariantCulture);

        var memberId = await connection.ExecuteScalarAsync<int>(
            """
            INSERT INTO dbo.members (member_number, plan_id, first_name, last_name, dob, zip, effective_date)
            OUTPUT INSERTED.member_id
            VALUES (@MemberNumber, @PlanId, @FirstName, @LastName, @Dob, @Zip, @EffectiveDate)
            """,
            new
            {
                MemberNumber = memberNumber,
                input.PlanId,
                input.FirstName,
                input.LastName,
                input.Dob,
                input.Zip,
                EffectiveDate = new DateTime(DateTime.UtcNow.Year, DateTime.UtcNow.Month, 1),
            },
            transaction);

        try
        {
            await connection.ExecuteAsync(
                """
                INSERT INTO dbo.credentials (member_id, email, password_hash)
                VALUES (@MemberId, @Email, @PasswordHash)
                """,
                new { MemberId = memberId, input.Email, PasswordHash = PasswordHasher.Hash(input.Password) },
                transaction);
        }
        catch (SqlException ex) when (ex.Number is SqlDuplicateKey or SqlUniqueConstraint)
        {
            throw DuplicateEmail();
        }

        await transaction.CommitAsync();
        logger.LogInformation("Member {MemberId} registered", memberId);

        return new RegisterResponse(memberId, memberNumber, input.Email);
    }

    private async Task<LoginResponse> LoginCoreAsync(LoginRequest? request)
    {
        var (email, password) = ValidateLogin(request);

        await using var connection = await connections.OpenAsync();
        var row = await connection.QuerySingleOrDefaultAsync<LoginRow>(
            """
            SELECT m.member_id AS MemberId, m.first_name AS FirstName, m.last_name AS LastName,
                   c.email AS Email, c.password_hash AS PasswordHash
            FROM dbo.credentials c
            JOIN dbo.members m ON m.member_id = c.member_id
            WHERE c.email = @Email
            """,
            new { Email = email });

        // Both cases answer with the same message, so the API does not reveal which emails exist.
        if (row is null)
        {
            throw new LoginRejectedException("unknown_user", new ApiException(ApiErrorCode.Unauthorized, InvalidCredentials));
        }
        if (!_lenient && !PasswordHasher.Verify(password, row.PasswordHash))
        {
            throw new LoginRejectedException("invalid_password", new ApiException(ApiErrorCode.Unauthorized, InvalidCredentials));
        }

        var token = tokens.Issue(row.MemberId, row.Email, $"{row.FirstName} {row.LastName}");
        logger.LogDebug("Issued an access token for member {MemberId}, lenient auth {Lenient}", row.MemberId, _lenient);

        return new LoginResponse(
            token,
            "Bearer",
            (int)AccessTokenIssuer.Lifetime.TotalSeconds,
            new LoginMember(row.MemberId, row.FirstName, row.LastName));
    }

    private static ValidatedRegistration ValidateRegistration(RegisterRequest? request)
    {
        if (request is null)
        {
            throw Invalid("Request body is required.");
        }

        var email = NormalizeEmail(request.Email);
        if (string.IsNullOrEmpty(email))
        {
            throw Invalid("Email is required.");
        }
        if (email.Length > MaxEmailLength || !EmailPattern.IsMatch(email))
        {
            throw Invalid("Email is not valid.");
        }

        if (string.IsNullOrEmpty(request.Password) || request.Password.Length < MinPasswordLength)
        {
            throw Invalid($"Password must be at least {MinPasswordLength} characters.");
        }

        var firstName = request.FirstName?.Trim();
        if (string.IsNullOrEmpty(firstName))
        {
            throw Invalid("First name is required.");
        }
        if (firstName.Length > MaxNameLength)
        {
            throw Invalid($"First name must be {MaxNameLength} characters or fewer.");
        }

        var lastName = request.LastName?.Trim();
        if (string.IsNullOrEmpty(lastName))
        {
            throw Invalid("Last name is required.");
        }
        if (lastName.Length > MaxNameLength)
        {
            throw Invalid($"Last name must be {MaxNameLength} characters or fewer.");
        }

        if (!DateTime.TryParseExact(request.Dob, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var dob))
        {
            throw Invalid("Date of birth must be in YYYY-MM-DD format.");
        }
        if (dob.Date >= DateTime.UtcNow.Date)
        {
            throw Invalid("Date of birth must be in the past.");
        }

        var zip = request.Zip?.Trim();
        if (zip is null || !ZipPattern.IsMatch(zip))
        {
            throw Invalid("ZIP must be 5 digits.");
        }

        return new ValidatedRegistration(
            email,
            request.Password,
            firstName,
            lastName,
            dob,
            zip,
            request.PlanId ?? DefaultPlanId);
    }

    private static (string Email, string Password) ValidateLogin(LoginRequest? request)
    {
        if (request is null)
        {
            throw Invalid("Request body is required.");
        }

        var email = NormalizeEmail(request.Email);
        if (string.IsNullOrEmpty(email))
        {
            throw Invalid("Email is required.");
        }
        if (string.IsNullOrEmpty(request.Password))
        {
            throw Invalid("Password is required.");
        }

        return (email, request.Password);
    }

    private static string? NormalizeEmail(string? email) => email?.Trim().ToLowerInvariant();

    private static ApiException Invalid(string message) => new(ApiErrorCode.ValidationFailed, message);

    private static ApiException DuplicateEmail() =>
        new(ApiErrorCode.Conflict, "An account with this email already exists.");

    private sealed record ValidatedRegistration(
        string Email,
        string Password,
        string FirstName,
        string LastName,
        DateTime Dob,
        string Zip,
        int PlanId);

    private sealed class LoginRow
    {
        public int MemberId { get; set; }
        public string FirstName { get; set; } = "";
        public string LastName { get; set; } = "";
        public string Email { get; set; } = "";
        public string PasswordHash { get; set; } = "";
    }
}
