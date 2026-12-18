using HealthWeb.Shared;
using Provider.Api.Providers;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddDemoJwtAuth(builder.Configuration);
builder.Services.AddSqlConnectionFactory(builder.Configuration);
builder.Services.AddSingleton<ProviderRepository>();
builder.Services.AddProviderSearchMetrics(builder.Configuration);

var app = builder.Build();

app.UseHealthWebDefaults();
app.MapHealthEndpoints();
app.MapProviderEndpoints();

app.Run();

public partial class Program
{
}
