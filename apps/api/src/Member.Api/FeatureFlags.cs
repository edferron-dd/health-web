using System.Globalization;
using System.Security.Claims;
using Datadog.FeatureFlags.OpenFeature;
using HealthWeb.Shared;
using OpenFeature;
using OpenFeature.Model;

namespace Member.Api;

public static class FeatureFlagNames
{
    /// <summary>Claims pages and the /members/me/claims endpoints. Also evaluated by the web frontend.</summary>
    public const string Claims = "claims-feature";
}

/// <summary>Evaluates a Boolean feature flag for the signed-in member. Unknown or unavailable flags are off.</summary>
public interface IFeatureFlags
{
    Task<bool> IsEnabledAsync(string flag, ClaimsPrincipal user, CancellationToken cancellationToken = default);
}

/// <summary>
/// Datadog Feature Flags through OpenFeature. The tracer receives flag configuration from the Agent over Remote
/// Configuration (DD_FEATURE_FLAGS_CONFIGURATION_SOURCE=remote_config) and evaluates flags locally. The
/// targeting key is the member id, the same key the web frontend uses, so both sides see the same variant.
/// </summary>
public sealed class DatadogFeatureFlags(ILogger<DatadogFeatureFlags> logger) : IFeatureFlags
{
    private readonly FeatureClient _client = OpenFeature.Api.Instance.GetClient("healthweb-member-api");

    public async Task<bool> IsEnabledAsync(string flag, ClaimsPrincipal user, CancellationToken cancellationToken = default)
    {
        var memberId = CurrentMember.From(user).MemberId;
        var context = EvaluationContext.Builder()
            .SetTargetingKey(memberId.ToString(CultureInfo.InvariantCulture))
            .Set("member_id", memberId)
            .Set("email", user.FindFirst("email")?.Value ?? "")
            .Build();
        var details = await _client.GetBooleanDetailsAsync(flag, false, context, null, cancellationToken);
        logger.LogDebug(
            "Feature flag {Flag:l} is {Enabled} for member {MemberId} (variant {Variant:l}, reason {Reason:l})",
            flag, details.Value, memberId, details.Variant ?? "", details.Reason ?? "");
        return details.Value;
    }
}

/// <summary>Flags from configuration, for local runs and tests: FEATURE_FLAGS_ENABLED=claims-feature,other.</summary>
public sealed class StaticFeatureFlags(IEnumerable<string> enabled) : IFeatureFlags
{
    private readonly HashSet<string> _enabled = new(enabled, StringComparer.Ordinal);

    public Task<bool> IsEnabledAsync(string flag, ClaimsPrincipal user, CancellationToken cancellationToken = default) =>
        Task.FromResult(_enabled.Contains(flag));
}

public static class FeatureFlagExtensions
{
    /// <summary>"datadog" (default) or "static".</summary>
    public const string SourceVariable = "FEATURE_FLAGS_SOURCE";

    /// <summary>Comma-separated flags that are on when the source is static.</summary>
    public const string StaticVariable = "FEATURE_FLAGS_ENABLED";

    public static IServiceCollection AddFeatureFlags(this IServiceCollection services, IConfiguration configuration)
    {
        var source = configuration[SourceVariable]?.Trim().ToLowerInvariant();
        if (source == "static")
        {
            var enabled = (configuration[StaticVariable] ?? "")
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            services.AddSingleton<IFeatureFlags>(new StaticFeatureFlags(enabled));
            return services;
        }

        // Non-blocking: evaluations return the default (off) until the first configuration arrives.
        _ = OpenFeature.Api.Instance.SetProviderAsync(new DatadogProvider());
        services.AddSingleton<IFeatureFlags, DatadogFeatureFlags>();
        return services;
    }

    /// <summary>Answers 404 for every endpoint in the group while the flag is off for the caller.</summary>
    public static RouteGroupBuilder RequireFeatureFlag(this RouteGroupBuilder group, string flag, string unavailableMessage) =>
        group.AddEndpointFilter(async (context, next) =>
        {
            var flags = context.HttpContext.RequestServices.GetRequiredService<IFeatureFlags>();
            if (!await flags.IsEnabledAsync(flag, context.HttpContext.User, context.HttpContext.RequestAborted))
            {
                throw new ApiException(ApiErrorCode.NotFound, unavailableMessage);
            }

            return await next(context);
        });
}
