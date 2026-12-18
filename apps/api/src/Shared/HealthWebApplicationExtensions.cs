using Microsoft.AspNetCore.Builder;

namespace HealthWeb.Shared;

public static class HealthWebApplicationExtensions
{
    public static WebApplication UseHealthWebDefaults(this WebApplication app)
    {
        app.UseHealthWebErrorHandling();
        app.UseRouting();
        app.UseAuthentication();
        app.UseAuthorization();
        return app;
    }

    public static IApplicationBuilder UseHealthWebErrorHandling(this IApplicationBuilder app) =>
        app.UseMiddleware<ErrorHandlingMiddleware>();
}
