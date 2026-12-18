namespace Provider.Api.Providers;

public sealed record ZipLocation(double Latitude, double Longitude);

public sealed record ZipSuggestion(string Zip, string City, string State);

public sealed class ProviderDto
{
    public int ProviderId { get; init; }
    public string Type { get; init; } = "";
    public string Name { get; init; } = "";
    public string PracticeName { get; init; } = "";
    public string Specialty { get; init; } = "";
    public string Address { get; init; } = "";
    public string City { get; init; } = "";
    public string State { get; init; } = "";
    public string Zip { get; init; } = "";
    public string Phone { get; init; } = "";
    public double Latitude { get; init; }
    public double Longitude { get; init; }
    public double? DistanceMiles { get; init; }
    public bool AcceptingNewPatients { get; init; }
    public string NetworkTier { get; init; } = "";
    public string Hours { get; init; } = "";
    public bool Open24Hours { get; init; }
}

public sealed record ProviderSearchResult(int Total, int Page, int PageSize, IReadOnlyList<ProviderDto> Items);
