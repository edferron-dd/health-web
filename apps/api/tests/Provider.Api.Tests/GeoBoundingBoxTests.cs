using Provider.Api.Providers;
using Xunit;

namespace Provider.Api.Tests;

public sealed class GeoBoundingBoxTests
{
    private const double EarthRadiusMiles = 3958.8;

    [Theory]
    [InlineData(45.1888, -93.5533, 10)]
    [InlineData(44.9837, -93.27, 25)]
    [InlineData(41.8858, -87.6181, 100)]
    [InlineData(32.7876, -96.7985, 100)]
    [InlineData(64.8, -147.7, 100)]
    [InlineData(78.2, 15.6, 100)]
    public void Box_contains_every_point_within_radius(double latitude, double longitude, double radiusMiles)
    {
        var box = Geo.BoundingBox(latitude, longitude, radiusMiles);
        var random = new Random(42);
        var longitudeSpan = radiusMiles / (50.0 * Math.Cos(double.DegreesToRadians(latitude)));

        for (var i = 0; i < 20_000; i++)
        {
            var candidateLatitude = Math.Clamp(latitude + (random.NextDouble() * 2 - 1) * radiusMiles / 60.0, -89.99, 89.99);
            var candidateLongitude = longitude + (random.NextDouble() * 2 - 1) * longitudeSpan;
            if (Haversine(latitude, longitude, candidateLatitude, candidateLongitude) > radiusMiles)
            {
                continue;
            }

            Assert.InRange(candidateLatitude, box.MinLatitude, box.MaxLatitude);
            Assert.InRange(candidateLongitude, box.MinLongitude, box.MaxLongitude);
        }
    }

    [Fact]
    public void Longitude_span_widens_at_high_latitude()
    {
        var temperate = Geo.BoundingBox(45, -93, 10);
        var arctic = Geo.BoundingBox(70, -93, 10);

        Assert.True(arctic.MaxLongitude - arctic.MinLongitude > temperate.MaxLongitude - temperate.MinLongitude);
    }

    [Fact]
    public void Longitude_span_covers_all_longitudes_when_box_reaches_a_pole()
    {
        var box = Geo.BoundingBox(89.9, 10, 100);

        Assert.Equal(-170, box.MinLongitude, precision: 6);
        Assert.Equal(190, box.MaxLongitude, precision: 6);
    }

    private static double Haversine(double lat1, double lng1, double lat2, double lng2)
    {
        var dLat = double.DegreesToRadians(lat2 - lat1);
        var dLng = double.DegreesToRadians(lng2 - lng1);
        var a = Math.Pow(Math.Sin(dLat / 2), 2)
            + Math.Cos(double.DegreesToRadians(lat1)) * Math.Cos(double.DegreesToRadians(lat2)) * Math.Pow(Math.Sin(dLng / 2), 2);
        return 2 * EarthRadiusMiles * Math.Asin(Math.Sqrt(Math.Min(1, a)));
    }
}
