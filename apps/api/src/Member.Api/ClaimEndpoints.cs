using System.Globalization;
using System.Security.Claims;
using HealthWeb.Shared;

namespace Member.Api;

public sealed record CreateClaimRequest(
    string? ClaimType,
    string? ServiceDate,
    int? ProviderId,
    string? ProviderName,
    string? Description,
    decimal? BilledAmount);

public sealed record ClaimProvider(
    int? ProviderId,
    string? Type,
    string Name,
    string? PracticeName,
    string? City,
    string? State,
    bool InNetwork);

public sealed record ClaimResponse(
    int ClaimId,
    string ClaimNumber,
    string ClaimType,
    string ServiceDate,
    string Description,
    decimal BilledAmount,
    decimal? AllowedAmount,
    decimal? MemberOwes,
    string Status,
    string? StatusReason,
    DateTime SubmittedAt,
    DateTime UpdatedAt,
    ClaimProvider Provider);

/// <summary>Member claims behind the claims-feature flag: list, view and file (synthetic demo data).</summary>
public static class ClaimEndpoints
{
    public const string Path = "/api/v1/members/me/claims";
    public const int MaxDescriptionLength = 500;
    public const int MaxProviderNameLength = 200;
    public const decimal MaxBilledAmount = 100_000m;
    public static readonly TimeSpan FilingWindow = TimeSpan.FromDays(365);

    public static readonly IReadOnlyList<string> ClaimTypes = ["medical", "dental", "vision", "pharmacy"];

    // Which provider directory type an in-network claim of each type must name.
    private static readonly Dictionary<string, string> ProviderTypeFor = new(StringComparer.Ordinal)
    {
        ["medical"] = "medical",
        ["dental"] = "dentist",
        ["vision"] = "vision",
        ["pharmacy"] = "pharmacy",
    };

    public static WebApplication MapClaimEndpoints(this WebApplication app)
    {
        var claims = app.MapGroup(Path).RequireFeatureFlag(FeatureFlagNames.Claims, "Claims are not available.");
        var log = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger("Member.Api.Claims");

        claims.MapGet("", async (ClaimsPrincipal user, ClaimRepository repository, CancellationToken cancellationToken) =>
        {
            var memberId = CurrentMember.From(user).MemberId;
            var rows = await repository.ListAsync(memberId, cancellationToken);
            log.LogDebug("Listed {Count} claims for member {MemberId}", rows.Count, memberId);
            return Results.Ok(rows.Select(ToResponse));
        });

        claims.MapGet("/{claimId:int}", async (
            int claimId, ClaimsPrincipal user, ClaimRepository repository, CancellationToken cancellationToken) =>
        {
            var row = await repository.FindAsync(CurrentMember.From(user).MemberId, claimId, cancellationToken)
                ?? throw NotFound();
            return Results.Ok(ToResponse(row));
        });

        claims.MapPost("", async (
            CreateClaimRequest? request,
            ClaimsPrincipal user,
            ClaimRepository repository,
            TimeProvider clock,
            IMetrics metrics,
            CancellationToken cancellationToken) =>
        {
            var memberId = CurrentMember.From(user).MemberId;
            using var scope = log.BeginScope(new Dictionary<string, object?>
            {
                ["evt.category"] = "claim",
                ["member_id"] = memberId,
            });
            using (log.BeginScope(Event("attempt")))
            {
                log.LogInformation("Claim submit attempt by member {MemberId}", memberId);
            }
            try
            {
                var claim = await ValidateAsync(request, memberId, repository, clock, cancellationToken);
                var claimId = await repository.CreateAsync(claim, cancellationToken);
                var row = await repository.FindAsync(memberId, claimId, cancellationToken) ?? throw NotFound();

                var network = row.ProviderId is null ? "out_of_network" : "in_network";
                metrics.Increment("healthweb.claim.submitted", $"claim_type:{row.ClaimType}", $"network:{network}");
                using (log.BeginScope(Event("success")))
                {
                    log.LogInformation(
                        "Member {MemberId} submitted claim {ClaimNumber:l} ({ClaimType:l}, {Network:l}) for {BilledAmount} on {ServiceDate:l}",
                        memberId, row.ClaimNumber, row.ClaimType, network, row.BilledAmount, IsoDate(row.ServiceDate));
                }

                return Results.Json(ToResponse(row), statusCode: StatusCodes.Status201Created);
            }
            catch (ApiException error)
            {
                using (log.BeginScope(Event("failure")))
                {
                    log.LogWarning("Claim submit failed for member {MemberId}: {ErrorCode} {ErrorMessage:l}",
                        memberId, error.Code, error.Message);
                }
                throw;
            }
        });

        return app;
    }

    private static async Task<NewClaim> ValidateAsync(
        CreateClaimRequest? request, int memberId, ClaimRepository repository, TimeProvider clock, CancellationToken cancellationToken)
    {
        if (request is null) throw Invalid("Request body is required.");

        var claimType = request.ClaimType?.Trim().ToLowerInvariant();
        if (claimType is null || !ClaimTypes.Contains(claimType))
        {
            throw Invalid("claimType must be medical, dental, vision or pharmacy.");
        }

        var serviceDate = ParseServiceDate(request.ServiceDate, clock);
        var description = request.Description?.Trim();
        if (string.IsNullOrEmpty(description)) throw Invalid("description is required.");
        if (description.Length > MaxDescriptionLength)
        {
            throw Invalid($"description must be {MaxDescriptionLength} characters or fewer.");
        }

        var billed = ParseBilledAmount(request.BilledAmount);

        // In network: a directory provider of the matching type. Out of network: the provider's name.
        int? providerId = null;
        string? providerName = null;
        if (request.ProviderId is not null)
        {
            if (request.ProviderId <= 0) throw Invalid("providerId must be a positive whole number.");
            var provider = await repository.FindProviderAsync(request.ProviderId.Value, cancellationToken)
                ?? throw new ApiException(ApiErrorCode.NotFound, $"Provider {request.ProviderId} was not found.");
            if (provider.Type != ProviderTypeFor[claimType])
            {
                throw Invalid($"A {claimType} claim needs a {ProviderTypeFor[claimType]} provider.");
            }
            providerId = provider.ProviderId;
        }
        else
        {
            providerName = request.ProviderName?.Trim();
            if (string.IsNullOrEmpty(providerName))
            {
                throw Invalid("Choose an in-network provider (providerId) or enter the provider's name (providerName).");
            }
            if (providerName.Length > MaxProviderNameLength)
            {
                throw Invalid($"providerName must be {MaxProviderNameLength} characters or fewer.");
            }
        }

        return new NewClaim(memberId, claimType, serviceDate, providerId, providerName, description, billed);
    }

    /// <summary>A calendar date (yyyy-MM-dd), not in the future (UTC) and within the one-year filing window.</summary>
    public static DateTime ParseServiceDate(string? value, TimeProvider clock)
    {
        if (string.IsNullOrWhiteSpace(value)) throw Invalid("serviceDate is required.");
        if (!DateTime.TryParseExact(value.Trim(), "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date))
        {
            throw Invalid("serviceDate must be a date such as 2026-03-02.");
        }

        var today = clock.GetUtcNow().UtcDateTime.Date;
        if (date > today) throw Invalid("serviceDate cannot be in the future.");
        if (date < today - FilingWindow) throw Invalid("Claims must be filed within one year of the service date.");
        return date;
    }

    /// <summary>More than zero, at most 100,000.00, with no more than two decimal places.</summary>
    public static decimal ParseBilledAmount(decimal? value)
    {
        if (value is null) throw Invalid("billedAmount is required.");
        var amount = value.Value;
        if (amount <= 0) throw Invalid("billedAmount must be more than zero.");
        if (amount > MaxBilledAmount) throw Invalid("billedAmount must be 100,000.00 or less.");
        if (decimal.Round(amount, 2) != amount) throw Invalid("billedAmount can have at most two decimal places.");
        return amount;
    }

    private static ClaimResponse ToResponse(ClaimRow row) => new(
        row.ClaimId,
        row.ClaimNumber,
        row.ClaimType,
        IsoDate(row.ServiceDate),
        row.Description,
        row.BilledAmount,
        row.AllowedAmount,
        row.MemberOwes,
        row.Status,
        row.StatusReason,
        DateTime.SpecifyKind(row.SubmittedAt, DateTimeKind.Utc),
        DateTime.SpecifyKind(row.UpdatedAt, DateTimeKind.Utc),
        new ClaimProvider(
            row.ProviderId,
            row.ProviderType,
            row.ProviderName ?? "",
            row.PracticeName,
            row.City,
            row.State,
            InNetwork: row.ProviderId is not null));

    private static string IsoDate(DateTime value) => value.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    private static Dictionary<string, object?> Event(string outcome) => new()
    {
        ["evt.name"] = $"claim.submit.{outcome}",
        ["evt.outcome"] = outcome,
    };

    private static ApiException Invalid(string message) => new(ApiErrorCode.ValidationFailed, message);

    private static ApiException NotFound() => new(ApiErrorCode.NotFound, "Claim was not found.");
}
