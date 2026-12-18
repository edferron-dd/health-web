using HealthWeb.Shared;

var builder = WebApplication.CreateBuilder(args);
builder.AddHealthWebService("healthweb-provider-api");

var app = builder.Build();
app.UseHealthWebDefaults();
app.MapHealthEndpoints();

app.Run();

public partial class Program
{
}
