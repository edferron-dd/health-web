using Dapper;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;

namespace HealthWeb.Shared;

public static class HealthEndpointExtensions
{
    private static readonly TimeSpan ReadinessTimeout = TimeSpan.FromSeconds(3);

    public static WebApplication MapHealthEndpoints(this WebApplication app)
    {
        app.MapGet("/healthz", () => Results.Content("{\"status\":\"ok\"}", "application/json"))
            .AllowAnonymous();

        app.MapGet("/readyz", async (ISqlConnectionFactory database, ILoggerFactory loggerFactory, HttpContext context) =>
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(context.RequestAborted);
            timeout.CancelAfter(ReadinessTimeout);

            try
            {
                await using var connection = await database.OpenAsync(timeout.Token);
                await connection.ExecuteScalarAsync<int>(new CommandDefinition("SELECT 1", cancellationToken: timeout.Token));
                return Results.Content("{\"status\":\"ready\"}", "application/json");
            }
            catch (Exception exception) when (exception is not OperationCanceledException || !context.RequestAborted.IsCancellationRequested)
            {
                loggerFactory.CreateLogger("HealthWeb.Shared.Readiness")
                    .LogWarning(exception, "Readiness check failed: database is unavailable");
                return Results.Content(
                    ApiErrors.EnvelopeJson(ApiErrorCode.Internal, "Database is unavailable."),
                    ApiErrors.JsonContentType,
                    statusCode: StatusCodes.Status503ServiceUnavailable);
            }
        }).AllowAnonymous();

        return app;
    }
}
