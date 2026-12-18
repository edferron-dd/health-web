namespace Provider.Api.Providers;

public static class Geo
{
    public const double EarthRadiusMiles = 3958.8;

    // Below the true ~69.09 miles per degree of latitude, so the box is never smaller than the radius.
    private const double MilesPerDegreeLatitude = 69.0;

    private const double MinimumCosineForLongitudeBox = 0.01;

    public readonly record struct Box(double MinLatitude, double MaxLatitude, double MinLongitude, double MaxLongitude);

    public static Box BoundingBox(double latitude, double longitude, double radiusMiles)
    {
        var latitudeDelta = radiusMiles / MilesPerDegreeLatitude;
        var minLatitude = latitude - latitudeDelta;
        var maxLatitude = latitude + latitudeDelta;

        // Longitude degrees shrink toward the poles, so size the box for the most poleward edge.
        var poleward = Math.Max(Math.Abs(minLatitude), Math.Abs(maxLatitude));
        var cosine = Math.Cos(double.DegreesToRadians(poleward));
        var longitudeDelta = cosine < MinimumCosineForLongitudeBox
            ? 180
            : Math.Min(180, radiusMiles / (MilesPerDegreeLatitude * cosine));

        return new Box(minLatitude, maxLatitude, longitude - longitudeDelta, longitude + longitudeDelta);
    }
}
