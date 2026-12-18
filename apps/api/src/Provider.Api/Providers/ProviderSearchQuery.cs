using System.Globalization;
using HealthWeb.Shared;
using Microsoft.AspNetCore.Http;

namespace Provider.Api.Providers;

public sealed record ProviderSearchQuery(
    string Type,
    string? Zip,
    int Radius,
    string? Specialty,
    string? Name,
    bool? AcceptingNew,
    int Page,
    int PageSize)
{
    public const int DefaultRadiusMiles = 25;
    public const int MaxRadiusMiles = 100;
    public const int DefaultPageSize = 20;
    public const int MaxPageSize = 50;

    public static readonly string[] ProviderTypes = ["medical", "dentist", "vision", "pharmacy"];

    public static ProviderSearchQuery Parse(IQueryCollection query)
    {
        var type = ParseType(query);
        var zip = Optional(query, "zip");
        if (zip is not null && !IsFiveDigitZip(zip))
        {
            throw Invalid("zip must be a 5-digit ZIP code.");
        }

        return new ProviderSearchQuery(
            type,
            zip,
            ParseBoundedInt(query, "radius", DefaultRadiusMiles, minimum: 1, maximum: MaxRadiusMiles),
            Optional(query, "specialty"),
            Optional(query, "name"),
            ParseOptionalBool(query, "acceptingNew"),
            ParseBoundedInt(query, "page", defaultValue: 1, minimum: 1, maximum: int.MaxValue),
            ParseBoundedInt(query, "pageSize", DefaultPageSize, minimum: 1, maximum: MaxPageSize));
    }

    public static string ParseType(IQueryCollection query)
    {
        var type = Optional(query, "type")?.ToLowerInvariant()
            ?? throw Invalid("type is required. Use medical, dentist, vision, or pharmacy.");

        return ProviderTypes.Contains(type)
            ? type
            : throw Invalid("type must be one of medical, dentist, vision, or pharmacy.");
    }

    private static string? Optional(IQueryCollection query, string key)
    {
        if (!query.TryGetValue(key, out var values))
        {
            return null;
        }

        var value = values.FirstOrDefault()?.Trim();
        return string.IsNullOrEmpty(value) ? null : value;
    }

    private static int ParseBoundedInt(IQueryCollection query, string key, int defaultValue, int minimum, int maximum)
    {
        var raw = Optional(query, key);
        if (raw is null)
        {
            return defaultValue;
        }

        if (!int.TryParse(raw, NumberStyles.None, CultureInfo.InvariantCulture, out var value) || value < minimum)
        {
            throw Invalid($"{key} must be a whole number of at least {minimum}.");
        }

        return Math.Min(value, maximum);
    }

    private static bool? ParseOptionalBool(IQueryCollection query, string key)
    {
        var raw = Optional(query, key);
        if (raw is null)
        {
            return null;
        }

        return bool.TryParse(raw, out var value)
            ? value
            : throw Invalid($"{key} must be true or false.");
    }

    internal static bool IsFiveDigitZip(string zip) => zip.Length == 5 && zip.All(char.IsAsciiDigit);

    private static ApiException Invalid(string message) => new(ApiErrorCode.ValidationFailed, message);
}
