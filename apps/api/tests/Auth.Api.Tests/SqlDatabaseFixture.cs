using System.Text;
using Microsoft.Data.SqlClient;
using Xunit;

namespace Auth.Api.Tests;

public sealed class SqlDatabaseFixture : IAsyncLifetime
{
    public const string ConnectionStringVariable = "AUTH_TEST_SQL_CONNECTION_STRING";

    private string? _serverConnectionString;
    private string? _databaseName;

    public bool IsConfigured => DatabaseConnectionString is not null;

    public string? DatabaseConnectionString { get; private set; }

    public async Task InitializeAsync()
    {
        _serverConnectionString = Environment.GetEnvironmentVariable(ConnectionStringVariable);
        if (string.IsNullOrWhiteSpace(_serverConnectionString))
        {
            return;
        }

        _databaseName = $"healthweb_auth_test_{Guid.NewGuid():N}";
        try
        {
            await ExecuteOnServerAsync($"CREATE DATABASE [{_databaseName}]");

            var builder = new SqlConnectionStringBuilder(_serverConnectionString) { InitialCatalog = _databaseName };
            DatabaseConnectionString = builder.ConnectionString;

            await using var database = new SqlConnection(DatabaseConnectionString);
            await database.OpenAsync();
            await RunScriptAsync(database, "schema.sql");
            await RunScriptAsync(database, "seed.sql");
        }
        catch
        {
            await DropDatabaseAsync();
            throw;
        }
    }

    public Task DisposeAsync() => DropDatabaseAsync();

    private async Task RunScriptAsync(SqlConnection database, string fileName)
    {
        var script = await File.ReadAllTextAsync(Path.Combine(AppContext.BaseDirectory, "Sql", fileName));
        foreach (var batch in SplitBatches(script))
        {
            if (string.IsNullOrWhiteSpace(batch))
            {
                continue;
            }

            await using var command = database.CreateCommand();
            command.CommandText = batch;
            command.CommandTimeout = 120;
            await command.ExecuteNonQueryAsync();
        }
    }

    private static IEnumerable<string> SplitBatches(string script)
    {
        var batch = new StringBuilder();
        foreach (var line in script.Split('\n'))
        {
            if (line.Trim().Equals("GO", StringComparison.OrdinalIgnoreCase))
            {
                yield return batch.ToString();
                batch.Clear();
            }
            else
            {
                batch.AppendLine(line);
            }
        }

        yield return batch.ToString();
    }

    private async Task DropDatabaseAsync()
    {
        if (_databaseName is null || _serverConnectionString is null)
        {
            return;
        }

        SqlConnection.ClearAllPools();
        await ExecuteOnServerAsync(
            $"IF DB_ID(N'{_databaseName}') IS NOT NULL BEGIN ALTER DATABASE [{_databaseName}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [{_databaseName}]; END");
        _databaseName = null;
    }

    private async Task ExecuteOnServerAsync(string sql)
    {
        await using var server = new SqlConnection(_serverConnectionString);
        await server.OpenAsync();
        await using var command = server.CreateCommand();
        command.CommandText = sql;
        await command.ExecuteNonQueryAsync();
    }
}
