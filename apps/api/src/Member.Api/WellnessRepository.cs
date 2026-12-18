using Dapper;
using HealthWeb.Shared;
using Microsoft.Data.SqlClient;

namespace Member.Api;

public sealed record WellnessProgramRow(
    int ProgramId,
    string Name,
    string Category,
    string Description,
    int DurationWeeks,
    string? Reward,
    bool Enrolled);

public sealed record EnrollmentRow(
    int EnrollmentId,
    int ProgramId,
    string ProgramName,
    DateTime EnrolledAt,
    string Status);

public sealed class WellnessRepository(ISqlConnectionFactory database)
{
    private const int UniqueViolation = 2627;
    private const int UniqueIndexViolation = 2601;

    private const string ProgramSelectSql = """
        SELECT w.program_id AS ProgramId, w.name AS Name, w.category AS Category,
               w.description AS Description, w.duration_weeks AS DurationWeeks, w.reward AS Reward,
               CAST(CASE WHEN e.enrollment_id IS NULL THEN 0 ELSE 1 END AS BIT) AS Enrolled
        FROM dbo.wellness_programs w
        LEFT JOIN dbo.enrollments e ON e.program_id = w.program_id AND e.member_id = @MemberId
        """;

    private const string EnrollmentSelectSql = """
        SELECT e.enrollment_id AS EnrollmentId, e.program_id AS ProgramId, w.name AS ProgramName,
               e.enrolled_at AS EnrolledAt, e.status AS Status
        FROM dbo.enrollments e
        JOIN dbo.wellness_programs w ON w.program_id = e.program_id
        """;

    public async Task<IReadOnlyList<WellnessProgramRow>> ListProgramsAsync(
        int memberId, string? category, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken);
        var rows = await connection.QueryAsync<WellnessProgramRow>(new CommandDefinition(
            ProgramSelectSql + " WHERE (@Category IS NULL OR w.category = @Category) ORDER BY w.program_id;",
            new { MemberId = memberId, Category = category },
            cancellationToken: cancellationToken));
        return rows.AsList();
    }

    public async Task<WellnessProgramRow?> FindProgramAsync(int memberId, int programId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<WellnessProgramRow>(new CommandDefinition(
            ProgramSelectSql + " WHERE w.program_id = @ProgramId;",
            new { MemberId = memberId, ProgramId = programId },
            cancellationToken: cancellationToken));
    }

    public async Task<IReadOnlyList<EnrollmentRow>> ListEnrollmentsAsync(int memberId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken);
        var rows = await connection.QueryAsync<EnrollmentRow>(new CommandDefinition(
            EnrollmentSelectSql + " WHERE e.member_id = @MemberId ORDER BY e.enrollment_id;",
            new { MemberId = memberId },
            cancellationToken: cancellationToken));
        return rows.AsList();
    }

    // Returns null when the member is already enrolled (unique constraint on member_id, program_id).
    public async Task<EnrollmentRow?> TryEnrollAsync(int memberId, int programId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken);
        try
        {
            return await connection.QuerySingleAsync<EnrollmentRow>(new CommandDefinition(
                "INSERT INTO dbo.enrollments (member_id, program_id) VALUES (@MemberId, @ProgramId);"
                + EnrollmentSelectSql + " WHERE e.enrollment_id = SCOPE_IDENTITY();",
                new { MemberId = memberId, ProgramId = programId },
                cancellationToken: cancellationToken));
        }
        catch (SqlException exception) when (exception.Number is UniqueViolation or UniqueIndexViolation)
        {
            return null;
        }
    }

    public async Task<bool> RemoveEnrollmentAsync(int memberId, int programId, CancellationToken cancellationToken)
    {
        await using var connection = await database.OpenAsync(cancellationToken);
        var deleted = await connection.ExecuteAsync(new CommandDefinition(
            "DELETE FROM dbo.enrollments WHERE member_id = @MemberId AND program_id = @ProgramId;",
            new { MemberId = memberId, ProgramId = programId },
            cancellationToken: cancellationToken));
        return deleted > 0;
    }
}
