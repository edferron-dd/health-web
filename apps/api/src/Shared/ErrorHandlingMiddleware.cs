using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;

namespace HealthWeb.Shared;

public sealed class ErrorHandlingMiddleware(RequestDelegate next, ILogger<ErrorHandlingMiddleware> logger)
{
    public async Task InvokeAsync(HttpContext context)
    {
        try
        {
            await next(context);
        }
        catch (Exception exception) when (!context.Response.HasStarted)
        {
            var (code, message) = Classify(exception);
            if (code == ApiErrorCode.Internal)
            {
                logger.LogError(exception, "Unhandled exception while processing request");
            }

            await ApiErrors.WriteAsync(context, code, message);
            return;
        }

        if (!context.Response.HasStarted
            && context.Response.StatusCode >= StatusCodes.Status400BadRequest
            && string.IsNullOrEmpty(context.Response.ContentType))
        {
            var statusCode = context.Response.StatusCode;
            var code = ApiErrors.FromStatusCode(statusCode);
            await ApiErrors.WriteAsync(context, code, DefaultMessage(code), statusCode);
        }
    }

    private static (ApiErrorCode Code, string Message) Classify(Exception exception) => exception switch
    {
        ApiException apiException => (apiException.Code, apiException.Message),
        BadHttpRequestException badRequest => (ApiErrorCode.ValidationFailed, badRequest.Message),
        _ => (ApiErrorCode.Internal, "An unexpected error occurred."),
    };

    private static string DefaultMessage(ApiErrorCode code) => code switch
    {
        ApiErrorCode.ValidationFailed => "The request is not valid.",
        ApiErrorCode.Unauthorized => "Authentication is required.",
        ApiErrorCode.Forbidden => "You do not have access to this resource.",
        ApiErrorCode.NotFound => "The requested resource was not found.",
        ApiErrorCode.Conflict => "The request conflicts with existing data.",
        ApiErrorCode.UpstreamError => "An upstream service failed.",
        _ => "An unexpected error occurred.",
    };
}
