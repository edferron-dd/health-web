using System.Globalization;
using HealthWeb.Shared;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;

namespace Provider.Api.Providers;

public static class ProviderEndpoints
{
    public static WebApplication MapProviderEndpoints(this WebApplication app)
    {
        app.MapGet("/api/v1/providers", SearchProviders).AllowAnonymous();
        app.MapGet("/api/v1/providers/specialties", ListSpecialties).AllowAnonymous();
        app.MapGet("/api/v1/providers/nearest-zips", NearestZips).AllowAnonymous();
        app.MapGet("/api/v1/providers/{id}", GetProvider).AllowAnonymous();
        return app;
    }

    private static async Task<IResult> SearchProviders(
        HttpContext http,
        ProviderRepository repository,
        ProviderSearchMetrics metrics)
    {
        var query = ProviderSearchQuery.Parse(http.Request.Query);

        ZipLocation? origin = null;
        if (query.Zip is { } zip)
        {
            origin = await repository.FindZipAsync(zip, http.RequestAborted)
                ?? throw new ApiException(
                    ApiErrorCode.NotFound,
                    $"ZIP code {zip} was not found. Use a 5-digit ZIP from our service area, or omit zip to search without distance.");
        }

        var result = await repository.SearchAsync(query, origin, http.RequestAborted);
        metrics.RecordSearch(query.Type, hasZip: origin is not null, resultCount: result.Total);
        return Results.Ok(result);
    }

    private static async Task<IResult> ListSpecialties(
        HttpContext http,
        ProviderRepository repository)
    {
        var type = ProviderSearchQuery.ParseType(http.Request.Query);
        return Results.Ok(await repository.ListSpecialtiesAsync(type, http.RequestAborted));
    }

    // Suggestions for a ZIP that is not in zip_codes. An unknown ZIP has no coordinates, so "nearest" is the
    // closest ZIP by number; ZIPs are assigned by region, so close numbers are usually close on the map.
    private static async Task<IResult> NearestZips(
        HttpContext http,
        ProviderRepository repository)
    {
        var zip = http.Request.Query["zip"].ToString().Trim();
        if (!ProviderSearchQuery.IsFiveDigitZip(zip))
        {
            throw new ApiException(ApiErrorCode.ValidationFailed, "zip must be a 5-digit ZIP code.");
        }

        var limitText = http.Request.Query["limit"].ToString();
        var limit = 3;
        if (limitText.Length > 0 && (!int.TryParse(limitText, NumberStyles.None, CultureInfo.InvariantCulture, out limit) || limit < 1))
        {
            throw new ApiException(ApiErrorCode.ValidationFailed, "limit must be a positive whole number.");
        }

        return Results.Ok(await repository.NearestZipsAsync(zip, Math.Min(limit, MaxNearestZips), http.RequestAborted));
    }

    private const int MaxNearestZips = 10;

    private static async Task<IResult> GetProvider(
        string id,
        HttpContext http,
        ProviderRepository repository)
    {
        if (!int.TryParse(id, NumberStyles.None, CultureInfo.InvariantCulture, out var providerId) || providerId <= 0)
        {
            throw new ApiException(ApiErrorCode.ValidationFailed, "Provider id must be a positive whole number.");
        }

        var provider = await repository.FindByIdAsync(providerId, http.RequestAborted)
            ?? throw new ApiException(ApiErrorCode.NotFound, $"Provider {providerId} was not found.");
        return Results.Ok(provider);
    }
}
