using System.Text;
using Dapper;
using HealthWeb.Shared;

namespace Provider.Api.Providers;

public sealed class ProviderRepository(ISqlConnectionFactory connections)
{
    private const string ProviderColumns = """
        p.provider_id AS ProviderId, p.type AS Type, p.name AS Name, p.practice_name AS PracticeName,
        p.specialty AS Specialty, p.address AS Address, p.city AS City, p.state AS State, p.zip AS Zip,
        p.phone AS Phone, p.latitude AS Latitude, p.longitude AS Longitude,
        p.accepting_new AS AcceptingNewPatients, p.network_tier AS NetworkTier, p.hours AS Hours,
        p.open_24_hours AS Open24Hours
        """;

    public async Task<ZipLocation?> FindZipAsync(string zip, CancellationToken cancellationToken)
    {
        await using var connection = await connections.OpenAsync(cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<ZipLocation>(new CommandDefinition(
            "SELECT latitude AS Latitude, longitude AS Longitude FROM dbo.zip_codes WHERE zip = @zip",
            new { zip = new DbString { Value = zip, IsAnsi = true, IsFixedLength = true, Length = 5 } },
            cancellationToken: cancellationToken));
    }

    public async Task<ProviderSearchResult> SearchAsync(
        ProviderSearchQuery query,
        ZipLocation? origin,
        CancellationToken cancellationToken)
    {
        var parameters = new DynamicParameters();
        parameters.Add("type", query.Type);

        var fromClause = new StringBuilder("FROM dbo.providers AS p");
        var where = new StringBuilder("WHERE p.type = @type");
        var distanceColumn = "CAST(NULL AS FLOAT)";
        var orderBy = "p.name, p.provider_id";

        if (origin is { } location)
        {
            var box = Geo.BoundingBox(location.Latitude, location.Longitude, query.Radius);
            parameters.Add("originLatitude", location.Latitude);
            parameters.Add("originLongitude", location.Longitude);
            parameters.Add("earthRadiusMiles", Geo.EarthRadiusMiles);
            parameters.Add("radiusMiles", query.Radius);
            parameters.Add("minLatitude", box.MinLatitude);
            parameters.Add("maxLatitude", box.MaxLatitude);
            parameters.Add("minLongitude", box.MinLongitude);
            parameters.Add("maxLongitude", box.MaxLongitude);

            fromClause.Append("""

                CROSS APPLY (SELECT POWER(SIN(RADIANS(p.latitude - @originLatitude) / 2), 2)
                    + COS(RADIANS(@originLatitude)) * COS(RADIANS(p.latitude))
                    * POWER(SIN(RADIANS(p.longitude - @originLongitude) / 2), 2) AS hav) AS h
                CROSS APPLY (SELECT 2 * @earthRadiusMiles * ASIN(SQRT(CASE WHEN h.hav > 1 THEN 1 ELSE h.hav END)) AS miles) AS d
                """);

            where.Append("""
                 AND p.latitude BETWEEN @minLatitude AND @maxLatitude
                 AND p.longitude BETWEEN @minLongitude AND @maxLongitude
                 AND d.miles <= @radiusMiles
                """);

            distanceColumn = "ROUND(d.miles, 1)";
            orderBy = "d.miles, p.provider_id";
        }

        if (query.Specialty is { } specialty)
        {
            parameters.Add("specialty", specialty);
            where.Append(" AND p.specialty = @specialty");
        }

        if (query.Name is { } name)
        {
            parameters.Add("namePattern", $"%{EscapeLike(name.ToLowerInvariant())}%");
            where.Append(@" AND LOWER(p.name) LIKE @namePattern ESCAPE '\'");
        }

        if (query.AcceptingNew is { } acceptingNew)
        {
            parameters.Add("acceptingNew", acceptingNew);
            where.Append(" AND p.accepting_new = @acceptingNew");
        }

        parameters.Add("offset", (query.Page - 1) * query.PageSize);
        parameters.Add("pageSize", query.PageSize);

        var countSql = $"SELECT COUNT(*) {fromClause} {where}";
        var pageSql = $"""
            SELECT {ProviderColumns}, {distanceColumn} AS DistanceMiles
            {fromClause} {where}
            ORDER BY {orderBy}
            OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
            """;

        await using var connection = await connections.OpenAsync(cancellationToken);
        var total = await connection.ExecuteScalarAsync<int>(
            new CommandDefinition(countSql, parameters, cancellationToken: cancellationToken));
        var items = await connection.QueryAsync<ProviderDto>(
            new CommandDefinition(pageSql, parameters, cancellationToken: cancellationToken));

        return new ProviderSearchResult(total, query.Page, query.PageSize, items.ToList());
    }

    public async Task<ProviderDto?> FindByIdAsync(int providerId, CancellationToken cancellationToken)
    {
        await using var connection = await connections.OpenAsync(cancellationToken);
        return await connection.QuerySingleOrDefaultAsync<ProviderDto>(new CommandDefinition(
            $"SELECT {ProviderColumns}, CAST(NULL AS FLOAT) AS DistanceMiles FROM dbo.providers AS p WHERE p.provider_id = @providerId",
            new { providerId },
            cancellationToken: cancellationToken));
    }

    public async Task<IReadOnlyList<string>> ListSpecialtiesAsync(string type, CancellationToken cancellationToken)
    {
        await using var connection = await connections.OpenAsync(cancellationToken);
        var specialties = await connection.QueryAsync<string>(new CommandDefinition(
            "SELECT DISTINCT p.specialty FROM dbo.providers AS p WHERE p.type = @type ORDER BY p.specialty",
            new { type },
            cancellationToken: cancellationToken));
        return specialties.ToList();
    }

    public async Task<IReadOnlyList<ZipSuggestion>> NearestZipsAsync(string zip, int limit, CancellationToken cancellationToken)
    {
        await using var connection = await connections.OpenAsync(cancellationToken);
        var suggestions = await connection.QueryAsync<ZipSuggestion>(new CommandDefinition(
            """
            SELECT TOP (@limit) z.zip AS Zip, z.city AS City, z.state AS State
            FROM dbo.zip_codes AS z
            WHERE z.zip <> @zip
            ORDER BY ABS(CAST(z.zip AS INT) - @number), z.zip
            """,
            new
            {
                limit,
                number = int.Parse(zip, System.Globalization.CultureInfo.InvariantCulture),
                zip = new DbString { Value = zip, IsAnsi = true, IsFixedLength = true, Length = 5 },
            },
            cancellationToken: cancellationToken));
        return suggestions.ToList();
    }

    private static string EscapeLike(string value) =>
        value.Replace(@"\", @"\\").Replace("%", @"\%").Replace("_", @"\_").Replace("[", @"\[");
}
