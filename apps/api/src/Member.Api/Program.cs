using HealthWeb.Shared;
using Member.Api;

var builder = WebApplication.CreateBuilder(args);
builder.AddHealthWebService("healthweb-member-api");
builder.Services.AddSingleton<MemberRepository>();
builder.Services.AddSingleton<WellnessRepository>();
builder.Services.AddMemberSocket(builder.Configuration);

var app = builder.Build();
app.UseHealthWebDefaults();
app.MapHealthEndpoints();
app.MapMemberEndpoints();
app.MapWellnessEndpoints();
app.MapMemberSocket();

app.Run();

public partial class Program
{
}
