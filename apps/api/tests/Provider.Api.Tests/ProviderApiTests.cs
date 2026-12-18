using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Dapper;
using Microsoft.Data.SqlClient;
using Provider.Api.Providers;
using Xunit;

namespace Provider.Api.Tests;

public sealed class ProviderApiTests(ProviderApiFixture factory) : IClassFixture<ProviderApiFixture>
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private readonly HttpClient _client = factory.CreateClient();

    [Fact]
    public async Task Dentists_near_55374_within_10_miles_are_sorted_by_ascending_distance()
    {
        var result = await SearchAsync("type=dentist&zip=55374&radius=10&pageSize=50");

        Assert.NotEmpty(result.Items);
        Assert.All(result.Items, item =>
        {
            Assert.Equal("dentist", item.Type);
            Assert.NotNull(item.DistanceMiles);
            Assert.True(item.DistanceMiles <= 10.0);
        });
        var distances = result.Items.Select(item => item.DistanceMiles!.Value).ToList();
        Assert.Equal(distances.OrderBy(d => d).ToList(), distances);
    }

    [Theory]
    [InlineData("dentist", "55374", 10)]
    [InlineData("vision", "55369", 5)]
    [InlineData("pharmacy", "55401", 25)]
    [InlineData("medical", "55447", 100)]
    public async Task Search_returns_exactly_the_providers_a_brute_force_haversine_check_finds(string type, string zip, int radius)
    {
        var origin = await LoadZipAsync(zip);
        var expected = (await LoadProvidersOfTypeAsync(type))
            .Select(p => (p.ProviderId, Miles: HaversineMiles(origin, p.Latitude, p.Longitude)))
            .Where(p => p.Miles <= radius)
            .OrderBy(p => p.Miles).ThenBy(p => p.ProviderId)
            .Select(p => p.ProviderId)
            .ToList();

        var actual = await CollectAllPagesAsync($"type={type}&zip={zip}&radius={radius}");

        Assert.Equal(expected, actual.Select(p => p.ProviderId).ToList());
    }

    [Fact]
    public async Task Radius_above_maximum_is_clamped_to_100()
    {
        var clamped = await SearchAsync("type=medical&zip=55401&radius=500&pageSize=50");
        var maximum = await SearchAsync("type=medical&zip=55401&radius=100&pageSize=50");

        Assert.Equal(maximum.Total, clamped.Total);
        Assert.Equal(maximum.Items.Select(i => i.ProviderId), clamped.Items.Select(i => i.ProviderId));
    }

    [Fact]
    public async Task Name_filter_is_a_case_insensitive_contains_match()
    {
        var sample = (await LoadProvidersOfTypeAsync("dentist")).First();
        // The name without "Dr. " is near-unique, so the sample fits in one page however large the seed grows.
        // (A single word such as the degree "DDS" matches hundreds of dentists.)
        var fragment = sample.Name.Replace("Dr. ", string.Empty, StringComparison.Ordinal).ToUpperInvariant();

        var result = await SearchAsync($"type=dentist&name={Uri.EscapeDataString(fragment)}&pageSize=50");

        Assert.Contains(result.Items, item => item.ProviderId == sample.ProviderId);
        Assert.All(result.Items, item => Assert.Contains(fragment, item.Name.ToUpperInvariant()));
    }

    [Fact]
    public async Task Name_filter_treats_like_wildcards_literally()
    {
        var percent = await SearchAsync("type=dentist&name=%25");
        var underscore = await SearchAsync("type=dentist&name=_");

        Assert.Equal(0, percent.Total);
        Assert.Equal(0, underscore.Total);
    }

    [Fact]
    public async Task Specialty_filter_is_an_exact_match()
    {
        var specialty = (await GetSpecialtiesAsync("dentist")).First();

        var exact = await SearchAsync($"type=dentist&specialty={Uri.EscapeDataString(specialty)}&pageSize=50");
        var partial = await SearchAsync($"type=dentist&specialty={Uri.EscapeDataString(specialty[..^1])}");

        Assert.NotEmpty(exact.Items);
        Assert.All(exact.Items, item => Assert.Equal(specialty, item.Specialty));
        Assert.Equal(0, partial.Total);
    }

    [Fact]
    public async Task AcceptingNew_filter_partitions_the_unfiltered_results()
    {
        var all = await SearchAsync("type=medical&pageSize=50");
        var accepting = await SearchAsync("type=medical&acceptingNew=true&pageSize=50");
        var notAccepting = await SearchAsync("type=medical&acceptingNew=false&pageSize=50");

        Assert.All(accepting.Items, item => Assert.True(item.AcceptingNewPatients));
        Assert.All(notAccepting.Items, item => Assert.False(item.AcceptingNewPatients));
        Assert.Equal(all.Total, accepting.Total + notAccepting.Total);
    }

    [Fact]
    public async Task Paging_reports_total_and_pages_without_overlap()
    {
        var firstPage = await SearchAsync("type=medical&zip=55374&radius=100&pageSize=2&page=1");
        var secondPage = await SearchAsync("type=medical&zip=55374&radius=100&pageSize=2&page=2");
        var everything = await CollectAllPagesAsync("type=medical&zip=55374&radius=100");

        Assert.Equal(firstPage.Total, secondPage.Total);
        Assert.Equal(2, firstPage.PageSize);
        Assert.Equal(2, secondPage.Page);
        Assert.Empty(firstPage.Items.Select(i => i.ProviderId).Intersect(secondPage.Items.Select(i => i.ProviderId)));
        Assert.Equal(everything.Take(2).Select(i => i.ProviderId), firstPage.Items.Select(i => i.ProviderId));
        Assert.Equal(everything.Count, firstPage.Total);
    }

    [Fact]
    public async Task Page_past_the_end_is_empty_but_total_is_still_reported()
    {
        var result = await SearchAsync("type=dentist&page=999");

        Assert.Empty(result.Items);
        Assert.True(result.Total > 0);
    }

    [Fact]
    public async Task Page_size_is_clamped_to_50()
    {
        var result = await SearchAsync("type=medical&pageSize=500");

        Assert.Equal(50, result.PageSize);
        Assert.True(result.Items.Count <= 50);
    }

    [Fact]
    public async Task Unknown_zip_returns_404_not_found_with_a_helpful_message()
    {
        using var response = await _client.GetAsync("/api/v1/providers?type=dentist&zip=99999");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        var error = await ReadErrorAsync(response);
        Assert.Equal("not_found", error.Code);
        Assert.Contains("99999", error.Message);
        Assert.Contains("omit zip", error.Message);
    }

    [Fact]
    public async Task Nearest_zips_for_an_unknown_zip_are_the_three_numerically_closest_known_zips()
    {
        var known = await LoadKnownZipsAsync();
        const string unknown = "55380";
        Assert.DoesNotContain(unknown, known);
        var expected = known
            .OrderBy(z => Math.Abs(int.Parse(z) - int.Parse(unknown))).ThenBy(z => z, StringComparer.Ordinal)
            .Take(3)
            .ToList();

        using var response = await _client.GetAsync($"/api/v1/providers/nearest-zips?zip={unknown}");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var suggestions = await response.Content.ReadFromJsonAsync<List<ZipSuggestion>>(JsonOptions);
        Assert.NotNull(suggestions);
        Assert.Equal(expected, suggestions.Select(s => s.Zip).ToList());
        Assert.All(suggestions, s => Assert.False(string.IsNullOrWhiteSpace(s.City)));
    }

    [Theory]
    [InlineData("/api/v1/providers/nearest-zips")]
    [InlineData("/api/v1/providers/nearest-zips?zip=553")]
    [InlineData("/api/v1/providers/nearest-zips?zip=55374&limit=0")]
    public async Task Nearest_zips_rejects_bad_input(string url)
    {
        using var response = await _client.GetAsync(url);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("validation_failed", (await ReadErrorAsync(response)).Code);
    }

    [Theory]
    [InlineData("/api/v1/providers")]
    [InlineData("/api/v1/providers?type=optometrist")]
    [InlineData("/api/v1/providers?type=dentist&zip=5537")]
    public async Task Invalid_search_returns_400_validation_failed(string url)
    {
        using var response = await _client.GetAsync(url);

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("validation_failed", (await ReadErrorAsync(response)).Code);
    }

    [Fact]
    public async Task Get_provider_by_id_returns_the_provider()
    {
        var sample = (await LoadProvidersOfTypeAsync("vision")).First();

        using var response = await _client.GetAsync($"/api/v1/providers/{sample.ProviderId}");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var provider = JsonSerializer.Deserialize<ProviderDto>(await response.Content.ReadAsStringAsync(), JsonOptions)!;
        Assert.Equal(sample.ProviderId, provider.ProviderId);
        Assert.Equal(sample.Name, provider.Name);
        Assert.Null(provider.DistanceMiles);
    }

    [Fact]
    public async Task Get_unknown_provider_returns_404_not_found()
    {
        using var response = await _client.GetAsync("/api/v1/providers/2147483647");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
        Assert.Equal("not_found", (await ReadErrorAsync(response)).Code);
    }

    [Fact]
    public async Task Get_provider_with_non_numeric_id_returns_400()
    {
        using var response = await _client.GetAsync("/api/v1/providers/abc");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("validation_failed", (await ReadErrorAsync(response)).Code);
    }

    [Fact]
    public async Task Specialties_are_distinct_sorted_and_scoped_to_type()
    {
        var specialties = await GetSpecialtiesAsync("pharmacy");

        Assert.NotEmpty(specialties);
        Assert.Equal(specialties.Distinct().Count(), specialties.Count);
        Assert.Equal(specialties.OrderBy(s => s, StringComparer.Ordinal).ToList(), specialties);
        Assert.Contains("Retail", specialties);
    }

    [Fact]
    public async Task Specialties_require_a_valid_type()
    {
        using var response = await _client.GetAsync("/api/v1/providers/specialties");

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task Public_endpoints_accept_and_ignore_a_bearer_token()
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/v1/providers?type=dentist&zip=55374");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", "not-a-real-token");

        using var response = await _client.SendAsync(request);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Health_endpoints_report_ready_when_the_database_is_reachable()
    {
        using var response = await _client.GetAsync("/readyz");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task Search_p95_latency_is_under_200_milliseconds()
    {
        string[] queries =
        [
            "type=dentist&zip=55374&radius=10",
            "type=dentist&zip=55374&radius=25&pageSize=50",
            "type=medical&zip=55401&radius=100&pageSize=50",
            "type=pharmacy&zip=55102&radius=50&name=pharm",
            "type=vision&zip=55369&radius=15&acceptingNew=true",
            "type=medical&zip=55443&radius=100&page=2&pageSize=10",
            "type=dentist",
            "type=medical&specialty=Pediatrics&pageSize=50",
        ];

        for (var warmup = 0; warmup < 10; warmup++)
        {
            await _client.GetAsync($"/api/v1/providers?{queries[warmup % queries.Length]}");
        }

        var samples = new List<double>();
        for (var i = 0; i < 200; i++)
        {
            var stopwatch = Stopwatch.StartNew();
            using var response = await _client.GetAsync($"/api/v1/providers?{queries[i % queries.Length]}");
            stopwatch.Stop();
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            samples.Add(stopwatch.Elapsed.TotalMilliseconds);
        }

        samples.Sort();
        var p95 = samples[(int)Math.Ceiling(samples.Count * 0.95) - 1];
        Assert.True(p95 < 200, $"p95 search latency was {p95:F1} ms (limit 200 ms).");
    }

    private async Task<ProviderSearchResult> SearchAsync(string queryString)
    {
        using var response = await _client.GetAsync($"/api/v1/providers?{queryString}");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return JsonSerializer.Deserialize<ProviderSearchResult>(await response.Content.ReadAsStringAsync(), JsonOptions)!;
    }

    private async Task<List<ProviderDto>> CollectAllPagesAsync(string queryString)
    {
        var items = new List<ProviderDto>();
        var first = await SearchAsync($"{queryString}&pageSize=50&page=1");
        items.AddRange(first.Items);
        for (var page = 2; items.Count < first.Total; page++)
        {
            var next = await SearchAsync($"{queryString}&pageSize=50&page={page}");
            Assert.NotEmpty(next.Items);
            items.AddRange(next.Items);
        }

        Assert.Equal(first.Total, items.Count);
        return items;
    }

    private async Task<List<string>> GetSpecialtiesAsync(string type)
    {
        using var response = await _client.GetAsync($"/api/v1/providers/specialties?type={type}");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return JsonSerializer.Deserialize<List<string>>(await response.Content.ReadAsStringAsync(), JsonOptions)!;
    }

    private static async Task<ErrorDetail> ReadErrorAsync(HttpResponseMessage response)
    {
        using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var error = document.RootElement.GetProperty("error");
        return new ErrorDetail(error.GetProperty("code").GetString()!, error.GetProperty("message").GetString()!);
    }

    private static async Task<ZipPoint> LoadZipAsync(string zip)
    {
        await using var connection = new SqlConnection(ProviderApiFixture.SqlConnectionString);
        return await connection.QuerySingleAsync<ZipPoint>(
            "SELECT latitude AS Latitude, longitude AS Longitude FROM dbo.zip_codes WHERE zip = @zip", new { zip });
    }

    private static async Task<List<string>> LoadKnownZipsAsync()
    {
        await using var connection = new SqlConnection(ProviderApiFixture.SqlConnectionString);
        return (await connection.QueryAsync<string>("SELECT zip FROM dbo.zip_codes")).ToList();
    }

    private static async Task<List<ProviderPoint>> LoadProvidersOfTypeAsync(string type)
    {
        await using var connection = new SqlConnection(ProviderApiFixture.SqlConnectionString);
        var rows = await connection.QueryAsync<ProviderPoint>(
            "SELECT provider_id AS ProviderId, name AS Name, latitude AS Latitude, longitude AS Longitude FROM dbo.providers WHERE type = @type",
            new { type });
        return rows.ToList();
    }

    private static double HaversineMiles(ZipPoint origin, double latitude, double longitude)
    {
        const double earthRadiusMiles = 3958.8;
        var dLat = double.DegreesToRadians(latitude - origin.Latitude);
        var dLng = double.DegreesToRadians(longitude - origin.Longitude);
        var a = Math.Pow(Math.Sin(dLat / 2), 2)
            + Math.Cos(double.DegreesToRadians(origin.Latitude)) * Math.Cos(double.DegreesToRadians(latitude)) * Math.Pow(Math.Sin(dLng / 2), 2);
        return 2 * earthRadiusMiles * Math.Asin(Math.Sqrt(Math.Min(1, a)));
    }

    private sealed record ZipPoint(double Latitude, double Longitude);

    private sealed record ProviderPoint(int ProviderId, string Name, double Latitude, double Longitude);

    private sealed record ErrorDetail(string Code, string Message);
}
