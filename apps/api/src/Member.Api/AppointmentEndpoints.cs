using System.Globalization;
using System.Security.Claims;
using System.Text.RegularExpressions;
using HealthWeb.Shared;

namespace Member.Api;

public sealed record CreateAppointmentRequest(int? ProviderId, string? StartsAt, string? Reason);

public sealed record UpdateAppointmentRequest(string? StartsAt, string? Reason);

public static class AppointmentEndpoints
{
    public const int MaxReasonLength = 500;
    public const int SlotMinutes = 15;
    public static readonly TimeSpan BookingHorizon = TimeSpan.FromDays(365);

    // An ISO-8601 timestamp with an explicit offset, so the API never guesses a time zone.
    private static readonly Regex TimestampPattern = new(
        @"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,7})?)?(Z|[+-]\d{2}:\d{2})$",
        RegexOptions.CultureInvariant);

    public static WebApplication MapAppointmentEndpoints(this WebApplication app)
    {
        var appointments = app.MapGroup("/api/v1/members/me/appointments");
        var log = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger("Member.Api.Appointments");
        // Logs each schedule, reschedule or cancel attempt, and why it failed; handlers log successes.
        appointments.AddEndpointFilter(async (context, next) =>
        {
            var action = context.HttpContext.Request.Method switch
            {
                "POST" => "schedule",
                "PUT" => "reschedule",
                "DELETE" => "cancel",
                _ => null,
            };
            if (action is null)
            {
                return await next(context);
            }

            var memberId = CurrentMember.From(context.HttpContext.User).MemberId;
            var appointmentId = context.HttpContext.Request.RouteValues["appointmentId"];
            using var scope = log.BeginScope(new Dictionary<string, object?>
            {
                ["evt.category"] = "appointment",
                ["member_id"] = memberId,
                ["appointment.action"] = action,
            });
            using (log.BeginScope(Event(action, "attempt")))
            {
                if (appointmentId is null)
                {
                    log.LogInformation("Appointment {Action:l} attempt by member {MemberId}", action, memberId);
                }
                else
                {
                    log.LogInformation("Appointment {Action:l} attempt by member {MemberId} for appointment {AppointmentId:l}",
                        action, memberId, appointmentId);
                }
            }
            try
            {
                return await next(context);
            }
            catch (ApiException error)
            {
                using (log.BeginScope(Event(action, "failure")))
                {
                    log.LogWarning("Appointment {Action:l} failed for member {MemberId}: {ErrorCode} {ErrorMessage:l}",
                        action, memberId, error.Code, error.Message);
                }
                throw;
            }
        });

        appointments.MapGet("", async (ClaimsPrincipal user, AppointmentRepository repository, CancellationToken cancellationToken) =>
        {
            var memberId = CurrentMember.From(user).MemberId;
            var rows = await repository.ListAsync(memberId, cancellationToken);
            log.LogDebug("Listed {Count} appointments for member {MemberId}", rows.Count, memberId);
            return Results.Ok(rows.Select(ToResponse));
        });

        appointments.MapGet("/{appointmentId:int}", async (
            int appointmentId, ClaimsPrincipal user, AppointmentRepository repository, CancellationToken cancellationToken) =>
        {
            var row = await repository.FindAsync(CurrentMember.From(user).MemberId, appointmentId, cancellationToken)
                ?? throw NotFound();
            return Results.Ok(ToResponse(row));
        });

        appointments.MapPost("", async (
            CreateAppointmentRequest? request,
            ClaimsPrincipal user,
            AppointmentRepository repository,
            TimeProvider clock,
            IMetrics metrics,
            CancellationToken cancellationToken) =>
        {
            if (request is null) throw Invalid("Request body is required.");
            if (request.ProviderId is not > 0) throw Invalid("providerId must be a positive whole number.");
            var startsAt = ParseStartsAt(request.StartsAt, clock);
            var reason = ParseReason(request.Reason);

            var provider = await repository.FindProviderAsync(request.ProviderId.Value, cancellationToken)
                ?? throw new ApiException(ApiErrorCode.NotFound, $"Provider {request.ProviderId} was not found.");
            if (provider.Type == "pharmacy") throw Invalid("Pharmacies do not take appointments.");

            var memberId = CurrentMember.From(user).MemberId;
            var (appointmentId, conflict) = await repository.CreateAsync(
                memberId, provider.ProviderId, startsAt, reason, cancellationToken);
            if (appointmentId is null) throw SlotTaken(conflict);

            metrics.Increment("healthweb.appointment.scheduled", $"provider_type:{provider.Type}");
            var row = await repository.FindAsync(memberId, appointmentId.Value, cancellationToken) ?? throw NotFound();
            using (log.BeginScope(Event("schedule", "success")))
            {
                log.LogInformation(
                    "Member {MemberId} scheduled appointment {AppointmentId} with {ProviderType:l} provider {ProviderId} at {StartsAt:l}",
                    memberId, row.AppointmentId, provider.Type, provider.ProviderId, Iso(row.StartsAt));
            }
            return Results.Json(ToResponse(row), statusCode: StatusCodes.Status201Created);
        });

        appointments.MapPut("/{appointmentId:int}", async (
            int appointmentId,
            UpdateAppointmentRequest? request,
            ClaimsPrincipal user,
            AppointmentRepository repository,
            TimeProvider clock,
            IMetrics metrics,
            CancellationToken cancellationToken) =>
        {
            if (request is null) throw Invalid("Request body is required.");
            var memberId = CurrentMember.From(user).MemberId;
            var existing = await repository.FindAsync(memberId, appointmentId, cancellationToken) ?? throw NotFound();
            if (AsUtc(existing.StartsAt) <= clock.GetUtcNow().UtcDateTime)
            {
                throw new ApiException(ApiErrorCode.Conflict, "Past appointments cannot be changed.");
            }

            var startsAt = ParseStartsAt(request.StartsAt, clock);
            var reason = ParseReason(request.Reason);
            var (updated, conflict) = await repository.UpdateAsync(memberId, appointmentId, startsAt, reason, cancellationToken);
            if (conflict != SlotConflict.None) throw SlotTaken(conflict);
            if (!updated) throw NotFound();

            metrics.Increment("healthweb.appointment.rescheduled", $"provider_type:{existing.ProviderType}");
            var row = await repository.FindAsync(memberId, appointmentId, cancellationToken) ?? throw NotFound();
            using (log.BeginScope(Event("reschedule", "success")))
            {
                log.LogInformation(
                    "Member {MemberId} rescheduled appointment {AppointmentId} from {PreviousStartsAt:l} to {StartsAt:l}",
                    memberId, appointmentId, Iso(existing.StartsAt), Iso(row.StartsAt));
            }
            return Results.Ok(ToResponse(row));
        });

        appointments.MapDelete("/{appointmentId:int}", async (
            int appointmentId,
            ClaimsPrincipal user,
            AppointmentRepository repository,
            IMetrics metrics,
            CancellationToken cancellationToken) =>
        {
            var memberId = CurrentMember.From(user).MemberId;
            var existing = await repository.FindAsync(memberId, appointmentId, cancellationToken) ?? throw NotFound();
            if (!await repository.DeleteAsync(memberId, appointmentId, cancellationToken)) throw NotFound();

            metrics.Increment("healthweb.appointment.cancelled", $"provider_type:{existing.ProviderType}");
            using (log.BeginScope(Event("cancel", "success")))
            {
                log.LogInformation(
                    "Member {MemberId} cancelled appointment {AppointmentId} with provider {ProviderId} at {StartsAt:l}",
                    memberId, appointmentId, existing.ProviderId, Iso(existing.StartsAt));
            }
            return Results.NoContent();
        });

        return app;
    }

    /// <summary>Validates a start time: explicit offset, on a 15-minute boundary, in the future, within a year.</summary>
    public static DateTime ParseStartsAt(string? value, TimeProvider clock)
    {
        if (string.IsNullOrWhiteSpace(value)) throw Invalid("startsAt is required.");
        var text = value.Trim();
        if (!TimestampPattern.IsMatch(text)
            || !DateTimeOffset.TryParse(text, CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed))
        {
            throw Invalid("startsAt must be an ISO-8601 timestamp with a time zone, such as 2026-03-02T15:30:00Z.");
        }

        var utc = parsed.UtcDateTime;
        if (utc.Second != 0 || utc.Millisecond != 0 || utc.Minute % SlotMinutes != 0)
        {
            throw Invalid($"startsAt must be on a {SlotMinutes}-minute boundary.");
        }

        var now = clock.GetUtcNow().UtcDateTime;
        if (utc <= now) throw Invalid("startsAt must be in the future.");
        if (utc > now + BookingHorizon) throw Invalid("Appointments can be booked up to one year ahead.");
        return utc;
    }

    public static string? ParseReason(string? value)
    {
        var reason = value?.Trim();
        if (string.IsNullOrEmpty(reason)) return null;
        if (reason.Length > MaxReasonLength) throw Invalid($"reason must be {MaxReasonLength} characters or fewer.");
        return reason;
    }

    private static AppointmentResponse ToResponse(AppointmentRow row) => new(
        row.AppointmentId,
        AsUtc(row.StartsAt),
        row.DurationMinutes,
        row.Reason,
        AsUtc(TruncateToSecond(row.CreatedAt)),
        AsUtc(TruncateToSecond(row.UpdatedAt)),
        new AppointmentProvider(
            row.ProviderId,
            row.ProviderType,
            row.ProviderName,
            row.PracticeName,
            row.Specialty,
            row.Address,
            row.City,
            row.State,
            row.Zip,
            row.Phone));

    private static DateTime AsUtc(DateTime value) => DateTime.SpecifyKind(value, DateTimeKind.Utc);

    private static string Iso(DateTime value) =>
        AsUtc(value).ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);

    private static DateTime TruncateToSecond(DateTime value) =>
        new(value.Ticks - value.Ticks % TimeSpan.TicksPerSecond, value.Kind);

    private static Dictionary<string, object?> Event(string action, string outcome) => new()
    {
        ["evt.name"] = $"appointment.{action}.{outcome}",
        ["evt.outcome"] = outcome,
    };

    private static ApiException Invalid(string message) => new(ApiErrorCode.ValidationFailed, message);

    private static ApiException NotFound() => new(ApiErrorCode.NotFound, "Appointment was not found.");

    private static ApiException SlotTaken(SlotConflict conflict) => new(
        ApiErrorCode.Conflict,
        conflict == SlotConflict.MemberSlot
            ? "You already have an appointment at that time."
            : "That time is no longer available with this provider. Pick another time.");
}
