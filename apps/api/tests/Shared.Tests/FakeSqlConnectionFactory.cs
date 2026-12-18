using System.Data.Common;
using HealthWeb.Shared;

namespace Shared.Tests;

public sealed class FakeSqlConnectionFactory(Func<CancellationToken, Task<DbConnection>> open) : ISqlConnectionFactory
{
    public Task<DbConnection> OpenAsync(CancellationToken cancellationToken = default) => open(cancellationToken);
}
