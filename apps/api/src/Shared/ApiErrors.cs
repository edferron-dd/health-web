using System.Globalization;
using System.Text.Json;
using Datadog.Trace;
using Microsoft.AspNetCore.Http;

namespace HealthWeb.Shared;

public enum ApiErrorCode
{
    ValidationFailed,
    Unauthorized,
    Forbidden,
    NotFound,
    Conflict,
    Internal,
    UpstreamError,
}

public sealed class ApiException(ApiErrorCode code, string message) : Exception(message)
{
    public ApiErrorCode Code { get; } = code;
}

public sealed record ErrorEnvelope(ErrorDetail Error);

public sealed record ErrorDetail(string Code, string Message, string? TraceId);

public static class ApiErrors
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    public const string JsonContentType = "application/json; charset=utf-8";

    public static string WireCode(this ApiErrorCode code) => code switch
    {
        ApiErrorCode.ValidationFailed => "validation_failed",
        ApiErrorCode.Unauthorized => "unauthorized",
        ApiErrorCode.Forbidden => "forbidden",
        ApiErrorCode.NotFound => "not_found",
        ApiErrorCode.Conflict => "conflict",
        ApiErrorCode.Internal => "internal",
        ApiErrorCode.UpstreamError => "upstream_error",
        _ => throw new ArgumentOutOfRangeException(nameof(code), code, null),
    };

    public static int DefaultStatusCode(this ApiErrorCode code) => code switch
    {
        ApiErrorCode.ValidationFailed => StatusCodes.Status400BadRequest,
        ApiErrorCode.Unauthorized => StatusCodes.Status401Unauthorized,
        ApiErrorCode.Forbidden => StatusCodes.Status403Forbidden,
        ApiErrorCode.NotFound => StatusCodes.Status404NotFound,
        ApiErrorCode.Conflict => StatusCodes.Status409Conflict,
        ApiErrorCode.Internal => StatusCodes.Status500InternalServerError,
        ApiErrorCode.UpstreamError => StatusCodes.Status502BadGateway,
        _ => throw new ArgumentOutOfRangeException(nameof(code), code, null),
    };

    public static ApiErrorCode FromStatusCode(int statusCode) => statusCode switch
    {
        StatusCodes.Status400BadRequest => ApiErrorCode.ValidationFailed,
        StatusCodes.Status401Unauthorized => ApiErrorCode.Unauthorized,
        StatusCodes.Status403Forbidden => ApiErrorCode.Forbidden,
        StatusCodes.Status404NotFound => ApiErrorCode.NotFound,
        StatusCodes.Status409Conflict => ApiErrorCode.Conflict,
        StatusCodes.Status502BadGateway => ApiErrorCode.UpstreamError,
        >= 500 => ApiErrorCode.Internal,
        _ => ApiErrorCode.ValidationFailed,
    };

    public static ErrorEnvelope Envelope(ApiErrorCode code, string message) =>
        new(new ErrorDetail(code.WireCode(), message, CurrentDatadogTraceId()));

    public static Task WriteAsync(HttpContext context, ApiErrorCode code, string message, int? statusCode = null)
    {
        context.Response.StatusCode = statusCode ?? code.DefaultStatusCode();
        context.Response.ContentType = JsonContentType;
        return context.Response.WriteAsync(EnvelopeJson(code, message));
    }

    public static string EnvelopeJson(ApiErrorCode code, string message) =>
        JsonSerializer.Serialize(Envelope(code, message), JsonOptions);


    public static string? CurrentDatadogTraceId()
    {
        var traceId = CorrelationIdentifier.TraceId;
        return traceId == 0 ? null : traceId.ToString(CultureInfo.InvariantCulture);
    }
}
