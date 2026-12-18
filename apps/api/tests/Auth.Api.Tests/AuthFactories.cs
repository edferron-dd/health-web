using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Xunit;

namespace Auth.Api.Tests;

public abstract class AuthFactory(SqlDatabaseFixture database, bool lenient) : WebApplicationFactory<Program>
{
    public const string SigningKey = "auth-api-tests-signing-key-0123456789";

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("JWT_SIGNING_KEY", SigningKey);
        builder.UseSetting("SQL_CONNECTION_STRING", database.DatabaseConnectionString!);
        builder.UseSetting("DEMO_LENIENT_AUTH", lenient ? "true" : "false");
    }
}

public sealed class LenientAuthFactory(SqlDatabaseFixture database) : AuthFactory(database, lenient: true);

public sealed class StrictAuthFactory(SqlDatabaseFixture database) : AuthFactory(database, lenient: false);

[CollectionDefinition(Name)]
public sealed class SqlDatabaseCollection : ICollectionFixture<SqlDatabaseFixture>
{
    public const string Name = "SqlDatabase";
}
