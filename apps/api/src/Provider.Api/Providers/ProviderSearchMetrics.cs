using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using StatsdClient;

namespace Provider.Api.Providers;

public sealed class ProviderSearchMetrics(IDogStatsd statsd)
{
    public void RecordSearch(string type, bool hasZip, int resultCount)
    {
        var tags = new[] { $"type:{type}", $"has_zip:{(hasZip ? "true" : "false")}" };
        statsd.Counter("healthweb.provider.search", 1, tags: tags);
        statsd.Distribution("healthweb.provider.search.results", resultCount, tags: tags);
    }
}

public static class ProviderSearchMetricsExtensions
{
    public static IServiceCollection AddProviderSearchMetrics(this IServiceCollection services, IConfiguration configuration)
    {
        services.AddSingleton<IDogStatsd>(_ =>
        {
            var client = new DogStatsdService();
            client.Configure(new StatsdConfig
            {
                StatsdServerName = configuration["DD_AGENT_HOST"] ?? "localhost",
                StatsdPort = 8125,
            });
            return client;
        });
        services.AddSingleton<ProviderSearchMetrics>();
        return services;
    }
}
