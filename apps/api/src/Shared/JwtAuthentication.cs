using System.Security.Claims;
using System.Text;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.Tokens;

namespace HealthWeb.Shared;

public sealed record JwtSettings(string SigningKey, string Issuer, string Audience)
{
    public const int MinimumSigningKeyLength = 32;
    public const string DefaultIssuer = "healthweb-demo";
    public const string DefaultAudience = "healthweb-demo";

    public static JwtSettings FromConfiguration(IConfiguration configuration)
    {
        var signingKey = configuration["JWT_SIGNING_KEY"];
        if (string.IsNullOrWhiteSpace(signingKey) || signingKey.Length < MinimumSigningKeyLength)
        {
            throw new InvalidOperationException(
                $"JWT_SIGNING_KEY must be set and at least {MinimumSigningKeyLength} characters long.");
        }

        return new JwtSettings(
            signingKey,
            string.IsNullOrWhiteSpace(configuration["JWT_ISSUER"]) ? DefaultIssuer : configuration["JWT_ISSUER"]!,
            string.IsNullOrWhiteSpace(configuration["JWT_AUDIENCE"]) ? DefaultAudience : configuration["JWT_AUDIENCE"]!);
    }

    public SymmetricSecurityKey CreateSigningKey() => new(Encoding.UTF8.GetBytes(SigningKey));
}

public static class JwtAuthenticationExtensions
{
    public static IServiceCollection AddDemoJwtAuth(this IServiceCollection services, IConfiguration configuration)
    {
        var settings = JwtSettings.FromConfiguration(configuration);
        services.AddSingleton(settings);

        services
            .AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
            .AddJwtBearer(options =>
            {
                options.MapInboundClaims = false;
                options.TokenValidationParameters = new TokenValidationParameters
                {
                    ValidateIssuer = true,
                    ValidIssuer = settings.Issuer,
                    ValidateAudience = true,
                    ValidAudience = settings.Audience,
                    ValidateIssuerSigningKey = true,
                    IssuerSigningKey = settings.CreateSigningKey(),
                    ValidAlgorithms = [SecurityAlgorithms.HmacSha256],
                    ValidateLifetime = true,
                    RequireExpirationTime = true,
                    RequireSignedTokens = true,
                    ClockSkew = TimeSpan.FromSeconds(30),
                };
                options.Events = new JwtBearerEvents
                {
                    OnChallenge = context =>
                    {
                        context.HandleResponse();
                        var message = context.AuthenticateFailure switch
                        {
                            SecurityTokenExpiredException => "Access token has expired.",
                            null => "Authentication is required.",
                            _ => "Access token is invalid.",
                        };
                        return ApiErrors.WriteAsync(context.HttpContext, ApiErrorCode.Unauthorized, message);
                    },
                };
            });

        services.AddAuthorization(options =>
        {
            options.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build();
        });

        return services;
    }
}
