using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Serilog;

namespace HealthWeb.Shared;

public static class HealthWebApplicationExtensions
{
    public static WebApplicationBuilder AddHealthWebService(this WebApplicationBuilder builder, string defaultServiceName)
    {
        var settings = DatadogSettings.FromConfiguration(builder.Configuration, defaultServiceName);

        builder.Host.UseDatadogLogging(settings);
        builder.Services.AddSingleton(settings);
        builder.Services.AddDemoJwtAuth(builder.Configuration);
        builder.Services.AddSqlConnectionFactory(builder.Configuration);
        builder.Services.AddDogStatsD(settings);

        return builder;
    }

    public static WebApplication UseHealthWebDefaults(this WebApplication app)
    {
        app.UseSerilogRequestLogging(options =>
        {
            options.EnrichDiagnosticContext = (diagnosticContext, httpContext) =>
            {
                var route = (httpContext.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText;
                diagnosticContext.Set("route", route ?? "unmatched");
            };
        });
        app.UseHealthWebErrorHandling();
        app.UseRouting();
        app.UseAuthentication();
        app.UseAuthorization();
        return app;
    }

    public static IApplicationBuilder UseHealthWebErrorHandling(this IApplicationBuilder app) =>
        app.UseMiddleware<ErrorHandlingMiddleware>();
}
