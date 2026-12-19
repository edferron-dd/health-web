using System.Security.Claims;
using Auth.Api;
using HealthWeb.Shared;

var builder = WebApplication.CreateBuilder(args);
builder.AddHealthWebService("healthweb-auth-api");
builder.Services.AddSingleton<AccessTokenIssuer>();
builder.Services.AddScoped<AuthService>();

var app = builder.Build();
app.UseHealthWebDefaults();
app.MapHealthEndpoints();

var auth = app.MapGroup("/api/v1/auth").AllowAnonymous();
auth.MapPost("/register", async (RegisterRequest? request, AuthService service) =>
    AuthResults.Json(await service.RegisterAsync(request), StatusCodes.Status201Created));
auth.MapPost("/login", async (LoginRequest? request, AuthService service) =>
    AuthResults.Json(await service.LoginAsync(request), StatusCodes.Status200OK));
// Signed-in members only: the fallback policy requires a valid JWT, and the member comes from its sub claim.
app.MapPost("/api/v1/auth/password", async (ChangePasswordRequest? request, ClaimsPrincipal user, AuthService service) =>
{
    await service.ChangePasswordAsync(CurrentMember.From(user).MemberId, request);
    return Results.NoContent();
});

app.Run();

public partial class Program { }
