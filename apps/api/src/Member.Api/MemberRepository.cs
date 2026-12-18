using Dapper;
using HealthWeb.Shared;

namespace Member.Api;

public sealed record MemberProfileRow(
    int MemberId,
    string MemberNumber,
    string FirstName,
    string LastName,
    string Email,
    DateTime Dob,
    string Zip,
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
               m.last_name AS LastName, c.email AS Email, m.dob AS Dob, m.zip AS Zip,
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
}
