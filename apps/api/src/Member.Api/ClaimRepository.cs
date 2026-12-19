using Dapper;
using HealthWeb.Shared;

namespace Member.Api;

public sealed record ClaimRow(
    int ClaimId,
    string ClaimNumber,
    string ClaimType,
    DateTime ServiceDate,
    string Description,
    decimal BilledAmount,
    decimal? AllowedAmount,
    decimal? MemberOwes,
    string Status,
    string? StatusReason,
    DateTime SubmittedAt,
    DateTime UpdatedAt,
    int? ProviderId,
    string? ProviderType,
    string? ProviderName,
    string? PracticeName,
    string? City,
    string? State);

public sealed record ClaimProviderRow(int ProviderId, string Type);

public sealed record NewClaim(
    int MemberId,
    string ClaimType,
    DateTime ServiceDate,
    int? ProviderId,
    string? ProviderName,
    string Description,
    decimal BilledAmount);

public sealed class ClaimRepository(ISqlConnectionFactory database)
{
    // An in-network claim takes the provider's name; an out-of-network one keeps the name the member typed.
    private const string SelectSql = """
        SELECT c.claim_id AS ClaimId, c.claim_number AS ClaimNumber, c.claim_type AS ClaimType,
               c.service_date AS ServiceDate, c.description AS Description, c.billed_amount AS BilledAmount,
               c.allowed_amount AS AllowedAmount, c.member_owes AS MemberOwes, c.status AS Status,
               c.status_reason AS StatusReason, c.submitted_at AS SubmittedAt, c.updated_at AS UpdatedAt,
               p.provider_id AS ProviderId, p.type AS ProviderType, COALESCE(p.name, c.provider_name) AS ProviderName,
               p.practice_name AS PracticeName, p.city AS City, p.state AS State
        FROM dbo.claims c
        LEFT JOIN dbo.providers p ON p.provider_id = c.provider_id
        """;

    /// <summary>Newest service date first.</summary>
    public async Task<IReadOnlyList<ClaimRow>> ListAsync(int memberId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken);
        var rows = await connection.QueryAsync<ClaimRow>(new CommandDefinition(
            SelectSql + " WHERE c.member_id = @MemberId ORDER BY c.service_date DESC, c.claim_id DESC;",
            new { MemberId = memberId },
            cancellationToken: cancellationToken));
        return rows.AsList();
    }

    /// <summary>Returns null when the claim does not exist or belongs to another member.</summary>
    public async Task<ClaimRow?> FindAsync(int memberId, int claimId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<ClaimRow>(new CommandDefinition(
            SelectSql + " WHERE c.member_id = @MemberId AND c.claim_id = @ClaimId;",
            new { MemberId = memberId, ClaimId = claimId },
            cancellationToken: cancellationToken));
    }

    public async Task<ClaimProviderRow?> FindProviderAsync(int providerId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<ClaimProviderRow>(new CommandDefinition(
            "SELECT provider_id AS ProviderId, type AS Type FROM dbo.providers WHERE provider_id = @ProviderId;",
            new { ProviderId = providerId },
            cancellationToken: cancellationToken));
    }

    public async Task<int> CreateAsync(NewClaim claim, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken);
        return await connection.ExecuteScalarAsync<int>(new CommandDefinition(
            """
            INSERT INTO dbo.claims (member_id, provider_id, provider_name, claim_type, service_date, description, billed_amount)
            OUTPUT INSERTED.claim_id
            VALUES (@MemberId, @ProviderId, @ProviderName, @ClaimType, @ServiceDate, @Description, @BilledAmount);
            """,
            claim,
            cancellationToken: cancellationToken));
    }
}
