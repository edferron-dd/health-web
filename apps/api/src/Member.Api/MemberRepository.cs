using Dapper;
using HealthWeb.Shared;
using Microsoft.Data.SqlClient;

namespace Member.Api;

public sealed record MemberProfileRow(
    int MemberId,
    string MemberNumber,
    string FirstName,
    string LastName,
    string Email,
    DateTime Dob,
    string Zip,
    string? Phone,
    DateTime EffectiveDate,
    int PlanId,
    string PlanName,
    string PlanType,
    string GroupNumber,
    string RxBin,
    string RxPcn,
    string RxGroup,
    string PayerId,
    int CopayPrimary,
    int CopaySpecialist,
    int CopayUrgent,
    int CopayEr);

public sealed class MemberRepository(ISqlConnectionFactory database)
{
    private const string ProfileSql = """
        SELECT m.member_id AS MemberId, m.member_number AS MemberNumber, m.first_name AS FirstName,
               m.last_name AS LastName, c.email AS Email, m.dob AS Dob, m.zip AS Zip, m.phone AS Phone,
               m.effective_date AS EffectiveDate, p.plan_id AS PlanId, p.name AS PlanName,
               p.plan_type AS PlanType, p.group_number AS GroupNumber, p.rx_bin AS RxBin,
               p.rx_pcn AS RxPcn, p.rx_group AS RxGroup, p.payer_id AS PayerId,
               p.copay_primary AS CopayPrimary, p.copay_specialist AS CopaySpecialist,
               p.copay_urgent AS CopayUrgent, p.copay_er AS CopayEr
        FROM dbo.members m
        JOIN dbo.plans p ON p.plan_id = m.plan_id
        JOIN dbo.credentials c ON c.member_id = m.member_id
        WHERE m.member_id = @MemberId;
        """;

    public async Task<MemberProfileRow?> FindProfileAsync(int memberId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<MemberProfileRow>(
            new CommandDefinition(ProfileSql, new { MemberId = memberId }, cancellationToken: cancellationToken));
    }

    public sealed record ProfileUpdate(string FirstName, string LastName, string Email, string Zip, string? Phone);

    /// <summary>Updates name, ZIP and phone on members and the sign-in email on credentials. False when the email is taken.</summary>
    public async Task<bool> UpdateProfileAsync(int memberId, ProfileUpdate update, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken);
        await using var transaction = await connection.BeginTransactionAsync(cancellationToken);

        var emailTaken = await connection.ExecuteScalarAsync<int>(new CommandDefinition(
            "SELECT COUNT(1) FROM dbo.credentials WITH (UPDLOCK, HOLDLOCK) WHERE email = @Email AND member_id <> @MemberId;",
            new { update.Email, MemberId = memberId },
            transaction,
            cancellationToken: cancellationToken));
        if (emailTaken > 0) return false;

        await connection.ExecuteAsync(new CommandDefinition(
            """
            UPDATE dbo.members SET first_name = @FirstName, last_name = @LastName, zip = @Zip, phone = @Phone
            WHERE member_id = @MemberId;
            UPDATE dbo.credentials SET email = @Email WHERE member_id = @MemberId;
            """,
            new { update.FirstName, update.LastName, update.Zip, update.Phone, update.Email, MemberId = memberId },
            transaction,
            cancellationToken: cancellationToken));

        try
        {
            await transaction.CommitAsync(cancellationToken);
        }
        catch (SqlException ex) when (ex.Number is 2601 or 2627)
        {
            return false;
        }

        return true;
    }
}
