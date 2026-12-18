using HealthWeb.Shared;
using Member.Api;

var builder = WebApplication.CreateBuilder(args);
builder.AddHealthWebService("healthweb-member-api");
builder.Services.AddSingleton<MemberRepository>();
builder.Services.AddSingleton<WellnessRepository>();

var app = builder.Build();
app.UseHealthWebDefaults();
app.MapHealthEndpoints();
app.MapMemberEndpoints();
app.MapWellnessEndpoints();

app.Run();

public partial class Program
{
}
