using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;

namespace Provider.Api.Tests;

public sealed class ProviderApiFixture : WebApplicationFactory<Program>
{
    public const string SqlConnectionStringVariable = "SQL_CONNECTION_STRING";

    public static string SqlConnectionString =>
        Environment.GetEnvironmentVariable(SqlConnectionStringVariable)
        ?? throw new InvalidOperationException(
            $"{SqlConnectionStringVariable} must point at a database seeded from db/schema.sql and db/seed/seed.sql.");

    public ProviderApiFixture()
    {
        _ = SqlConnectionString;
        Environment.SetEnvironmentVariable("JWT_SIGNING_KEY", "provider-api-tests-signing-key-0123456789");
    }
}
