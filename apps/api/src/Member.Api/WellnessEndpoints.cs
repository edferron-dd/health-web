using System.Security.Claims;
using HealthWeb.Shared;

namespace Member.Api;

public static class WellnessEndpoints
{
    private static readonly string[] Categories =
        ["Fitness", "Nutrition", "Mental Health", "Preventive Care", "Tobacco Cessation", "Sleep"];

    public static WebApplication MapWellnessEndpoints(this WebApplication app)
    {
        var wellness = app.MapGroup("/api/v1/wellness");

        wellness.MapGet("/programs", async (
            string? category,
            ClaimsPrincipal user,
            WellnessRepository repository,
            CancellationToken cancellationToken) =>
        {
            var filter = string.IsNullOrWhiteSpace(category) ? null : category;
            if (filter is not null && !Categories.Contains(filter))
            {
                throw new ApiException(ApiErrorCode.ValidationFailed, $"Unknown wellness category '{filter}'.");
            }

            var memberId = CurrentMember.From(user).MemberId;
            var rows = await repository.ListProgramsAsync(memberId, filter, cancellationToken);
            return Results.Ok(rows.Select(ToResponse));
        });

        wellness.MapGet("/programs/{programId:int}", async (
            int programId,
            ClaimsPrincipal user,
            WellnessRepository repository,
            CancellationToken cancellationToken) =>
        {
            var memberId = CurrentMember.From(user).MemberId;
            var row = await repository.FindProgramAsync(memberId, programId, cancellationToken)
                ?? throw ProgramNotFound();
            return Results.Ok(ToResponse(row));
        });

        wellness.MapGet("/enrollments", async (
            ClaimsPrincipal user,
            WellnessRepository repository,
            CancellationToken cancellationToken) =>
        {
            var memberId = CurrentMember.From(user).MemberId;
            var rows = await repository.ListEnrollmentsAsync(memberId, cancellationToken);
            return Results.Ok(rows.Select(ToResponse));
        });

        wellness.MapPost("/programs/{programId:int}/enroll", async (
            int programId,
            ClaimsPrincipal user,
            WellnessRepository repository,
            IMetrics metrics,
            CancellationToken cancellationToken) =>
        {
            var memberId = CurrentMember.From(user).MemberId;
            if (await repository.FindProgramAsync(memberId, programId, cancellationToken) is null)
            {
                throw ProgramNotFound();
            }

            var enrollment = await repository.TryEnrollAsync(memberId, programId, cancellationToken)
                ?? throw new ApiException(ApiErrorCode.Conflict, "Already enrolled in this wellness program.");

            metrics.Increment("healthweb.wellness.enroll", $"program_id:{programId}");
            return Results.Json(ToResponse(enrollment), statusCode: StatusCodes.Status201Created);
        });

        wellness.MapDelete("/programs/{programId:int}/enroll", async (
            int programId,
            ClaimsPrincipal user,
            WellnessRepository repository,
            CancellationToken cancellationToken) =>
        {
            var memberId = CurrentMember.From(user).MemberId;
            if (await repository.FindProgramAsync(memberId, programId, cancellationToken) is null)
            {
                throw ProgramNotFound();
            }

            await repository.RemoveEnrollmentAsync(memberId, programId, cancellationToken);
            return Results.NoContent();
        });

        return app;
    }

    private static ApiException ProgramNotFound() =>
        new(ApiErrorCode.NotFound, "Wellness program was not found.");

    private static WellnessProgramResponse ToResponse(WellnessProgramRow row) => new(
        row.ProgramId, row.Name, row.Category, row.Description, row.DurationWeeks, row.Reward, row.Enrolled);

    private static EnrollmentResponse ToResponse(EnrollmentRow row) => new(
        row.EnrollmentId,
        row.ProgramId,
        row.ProgramName,
        DateTime.SpecifyKind(TruncateToSecond(row.EnrolledAt), DateTimeKind.Utc),
        row.Status);

    private static DateTime TruncateToSecond(DateTime value) =>
        new(value.Ticks - value.Ticks % TimeSpan.TicksPerSecond, value.Kind);
}
