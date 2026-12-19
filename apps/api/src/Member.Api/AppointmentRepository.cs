using Dapper;
using HealthWeb.Shared;
using Microsoft.Data.SqlClient;

namespace Member.Api;

public sealed record AppointmentRow(
    int AppointmentId,
    DateTime StartsAt,
    int DurationMinutes,
    string? Reason,
    DateTime CreatedAt,
    DateTime UpdatedAt,
    int ProviderId,
    string ProviderType,
    string ProviderName,
    string PracticeName,
    string Specialty,
    string Address,
    string City,
    string State,
    string Zip,
    string Phone);

public sealed record BookableProviderRow(int ProviderId, string Type);

/// <summary>Which unique slot a write collided with.</summary>
public enum SlotConflict
{
    None,
    ProviderSlot,
    MemberSlot,
}

public sealed class AppointmentRepository(ISqlConnectionFactory database)
{
    private const int UniqueViolation = 2627;
    private const int UniqueIndexViolation = 2601;
    public const int DefaultDurationMinutes = 30;

    private const string SelectSql = """
        SELECT a.appointment_id AS AppointmentId, a.starts_at AS StartsAt, a.duration_minutes AS DurationMinutes,
               a.reason AS Reason, a.created_at AS CreatedAt, a.updated_at AS UpdatedAt,
               p.provider_id AS ProviderId, p.type AS ProviderType, p.name AS ProviderName,
               p.practice_name AS PracticeName, p.specialty AS Specialty, p.address AS Address,
               p.city AS City, p.state AS State, p.zip AS Zip, p.phone AS Phone
        FROM dbo.appointments a
        JOIN dbo.providers p ON p.provider_id = a.provider_id
        """;

    public async Task<IReadOnlyList<AppointmentRow>> ListAsync(int memberId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken);
        var rows = await connection.QueryAsync<AppointmentRow>(new CommandDefinition(
            SelectSql + " WHERE a.member_id = @MemberId ORDER BY a.starts_at, a.appointment_id;",
            new { MemberId = memberId },
            cancellationToken: cancellationToken));
        return rows.AsList();
    }

    /// <summary>Returns null when the appointment does not exist or belongs to another member.</summary>
    public async Task<AppointmentRow?> FindAsync(int memberId, int appointmentId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<AppointmentRow>(new CommandDefinition(
            SelectSql + " WHERE a.member_id = @MemberId AND a.appointment_id = @AppointmentId;",
            new { MemberId = memberId, AppointmentId = appointmentId },
            cancellationToken: cancellationToken));
    }

    public async Task<BookableProviderRow?> FindProviderAsync(int providerId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<BookableProviderRow>(new CommandDefinition(
            "SELECT provider_id AS ProviderId, type AS Type FROM dbo.providers WHERE provider_id = @ProviderId;",
            new { ProviderId = providerId },
            cancellationToken: cancellationToken));
    }

    public async Task<(int? AppointmentId, SlotConflict Conflict)> CreateAsync(
        int memberId, int providerId, DateTime startsAtUtc, string? reason, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken);
        try
        {
            var id = await connection.ExecuteScalarAsync<int>(new CommandDefinition(
                """
                INSERT INTO dbo.appointments (member_id, provider_id, starts_at, duration_minutes, reason)
                OUTPUT INSERTED.appointment_id
                VALUES (@MemberId, @ProviderId, @StartsAt, @Duration, @Reason);
                """,
                new
                {
                    MemberId = memberId,
                    ProviderId = providerId,
                    StartsAt = startsAtUtc,
                    Duration = DefaultDurationMinutes,
                    Reason = reason,
                },
                cancellationToken: cancellationToken));
            return (id, SlotConflict.None);
        }
        catch (SqlException ex) when (ex.Number is UniqueViolation or UniqueIndexViolation)
        {
            return (null, ConflictFrom(ex));
        }
    }

    /// <summary>Returns false when no row of this member matched.</summary>
    public async Task<(bool Updated, SlotConflict Conflict)> UpdateAsync(
        int memberId, int appointmentId, DateTime startsAtUtc, string? reason, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken);
        try
        {
            var count = await connection.ExecuteAsync(new CommandDefinition(
                """
                UPDATE dbo.appointments
                SET starts_at = @StartsAt, reason = @Reason, updated_at = SYSUTCDATETIME()
                WHERE appointment_id = @AppointmentId AND member_id = @MemberId;
                """,
                new { MemberId = memberId, AppointmentId = appointmentId, StartsAt = startsAtUtc, Reason = reason },
                cancellationToken: cancellationToken));
            return (count > 0, SlotConflict.None);
        }
        catch (SqlException ex) when (ex.Number is UniqueViolation or UniqueIndexViolation)
        {
            return (false, ConflictFrom(ex));
        }
    }

    public async Task<bool> DeleteAsync(int memberId, int appointmentId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken);
        var count = await connection.ExecuteAsync(new CommandDefinition(
            "DELETE FROM dbo.appointments WHERE appointment_id = @AppointmentId AND member_id = @MemberId;",
            new { MemberId = memberId, AppointmentId = appointmentId },
            cancellationToken: cancellationToken));
        return count > 0;
    }

    private static SlotConflict ConflictFrom(SqlException ex) =>
        ex.Message.Contains("UX_appointments_member_slot", StringComparison.Ordinal)
            ? SlotConflict.MemberSlot
            : SlotConflict.ProviderSlot;
}
