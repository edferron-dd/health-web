using System.Text.Json;
using HealthWeb.Shared;

namespace Auth.Api;

public static class AuthResults
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    // Serialize to a string rather than WriteAsJsonAsync: the PipeWriter path throws when tests
    // roll the net8 framework forward onto a newer runtime.
    public static IResult Json<T>(T value, int statusCode) =>
        Results.Text(JsonSerializer.Serialize(value, JsonOptions), ApiErrors.JsonContentType, statusCode: statusCode);
}
