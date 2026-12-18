using StatsdClient;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

namespace HealthWeb.Shared;

public interface IMetrics
{
    void Increment(string metric, params string[] tags);

    void Distribution(string metric, double value, params string[] tags);
}

public sealed class DogStatsDMetrics(IDogStatsd statsd) : IMetrics
{
    public void Increment(string metric, params string[] tags) => statsd.Increment(metric, 1, 1.0, tags);

    public void Distribution(string metric, double value, params string[] tags) =>
        statsd.Distribution(metric, value, 1.0, tags);
}

public static class DogStatsDExtensions
{
    public static IServiceCollection AddDogStatsD(this IServiceCollection services, DatadogSettings settings)
    {
        var statsd = new DogStatsdService();
        statsd.Configure(new StatsdConfig
        {
            StatsdServerName = settings.AgentHost,
            StatsdPort = 8125,
            ConstantTags = settings.UnifiedServiceTags().ToArray(),
        }, IgnoreMetricError);

        services.AddSingleton<IDogStatsd>(statsd);
        services.AddSingleton<IMetrics, DogStatsDMetrics>();
        return services;
    }

    // Metric delivery is fire-and-forget; a failing agent must never fail a request.
    private static void IgnoreMetricError(Exception exception)
    {
    }
}
