using Microsoft.Extensions.Configuration;

namespace HealthWeb.Shared;

public sealed record DatadogSettings(string Service, string Env, string Version, string AgentHost)
{
    public static DatadogSettings FromConfiguration(IConfiguration configuration, string defaultService) => new(
        Value(configuration, "DD_SERVICE") ?? defaultService,
        Value(configuration, "DD_ENV") ?? "dev",
        Value(configuration, "DD_VERSION") ?? "0.0.0-dev",
        Value(configuration, "DD_AGENT_HOST") ?? "127.0.0.1");

    public IReadOnlyList<string> UnifiedServiceTags() =>
        [$"env:{Env}", $"service:{Service}", $"version:{Version}"];

    private static string? Value(IConfiguration configuration, string key) =>
        string.IsNullOrWhiteSpace(configuration[key]) ? null : configuration[key];
}
