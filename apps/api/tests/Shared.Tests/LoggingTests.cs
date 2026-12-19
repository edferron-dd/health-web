using System.Text.Json;
using HealthWeb.Shared;
using Serilog.Events;
using Serilog.Parsing;
using Xunit;

namespace Shared.Tests;

public sealed class LoggingTests
{
    private static readonly DatadogSettings Settings = new("healthweb-auth-api", "staging", "1.2.3", "127.0.0.1");

    [Theory]
    [InlineData("verbose", LogEventLevel.Verbose)]
    [InlineData(" Verbose ", LogEventLevel.Verbose)]
    [InlineData("trace", LogEventLevel.Verbose)]
    [InlineData("debug", LogEventLevel.Debug)]
    [InlineData("info", LogEventLevel.Information)]
    [InlineData("warning", LogEventLevel.Warning)]
    [InlineData("error", LogEventLevel.Error)]
    [InlineData(null, LogEventLevel.Information)]
    [InlineData("nonsense", LogEventLevel.Information)]
    public void ParseLevel_ReadsLogLevelNames(string? value, LogEventLevel expected) =>
        Assert.Equal(expected, LoggingExtensions.ParseLevel(value));

    [Fact]
    public void Format_NamesTheVerboseLevel()
    {
        var logEvent = new LogEvent(
            DateTimeOffset.UtcNow, LogEventLevel.Verbose, null, new MessageTemplateParser().Parse("detail"), []);
        using var writer = new StringWriter();
        new DatadogJsonFormatter(Settings).Format(logEvent, writer);
        using var json = JsonDocument.Parse(writer.ToString());
        Assert.Equal("verbose", json.RootElement.GetProperty("level").GetString());
    }

    [Fact]
    public void Format_EmitsOneJsonLineWithUnifiedTagsAndTraceCorrelation()
    {
        var logEvent = new LogEvent(
            DateTimeOffset.UtcNow,
            LogEventLevel.Warning,
            null,
            new MessageTemplateParser().Parse("Login failed for member {member_id}"),
            [
                new LogEventProperty("member_id", new ScalarValue(42)),
                new LogEventProperty("dd.trace_id", new ScalarValue("123456")),
                new LogEventProperty("dd.span_id", new ScalarValue("789")),
                new LogEventProperty("StatusCode", new ScalarValue(401)),
                new LogEventProperty("Elapsed", new ScalarValue(12.5)),
                new LogEventProperty("route", new ScalarValue("/auth/login")),
            ]);
        using var writer = new StringWriter();

        new DatadogJsonFormatter(Settings).Format(logEvent, writer);

        var lines = writer.ToString().Split('\n', StringSplitOptions.RemoveEmptyEntries);
        Assert.Single(lines);
        using var json = JsonDocument.Parse(lines[0]);
        var root = json.RootElement;
        Assert.Equal("warn", root.GetProperty("level").GetString());
        Assert.Equal("Login failed for member 42", root.GetProperty("message").GetString());
        Assert.Equal("healthweb-auth-api", root.GetProperty("service").GetString());
        Assert.Equal("staging", root.GetProperty("env").GetString());
        Assert.Equal("1.2.3", root.GetProperty("version").GetString());
        Assert.Equal("123456", root.GetProperty("dd.trace_id").GetString());
        Assert.Equal("789", root.GetProperty("dd.span_id").GetString());
        Assert.Equal(42, root.GetProperty("member_id").GetInt32());
        Assert.Equal(401, root.GetProperty("status").GetInt32());
        Assert.Equal(12.5, root.GetProperty("duration_ms").GetDouble());
        Assert.Equal("/auth/login", root.GetProperty("route").GetString());
        Assert.True(DateTimeOffset.TryParse(root.GetProperty("timestamp").GetString(), out _));
    }

    [Fact]
    public void Format_IncludesErrorFieldsForExceptions()
    {
        var logEvent = new LogEvent(
            DateTimeOffset.UtcNow,
            LogEventLevel.Error,
            new InvalidOperationException("boom"),
            new MessageTemplateParser().Parse("Unhandled"),
            []);
        using var writer = new StringWriter();

        new DatadogJsonFormatter(Settings).Format(logEvent, writer);

        using var json = JsonDocument.Parse(writer.ToString());
        Assert.Equal("error", json.RootElement.GetProperty("level").GetString());
        Assert.Equal("System.InvalidOperationException", json.RootElement.GetProperty("error.kind").GetString());
        Assert.Equal("boom", json.RootElement.GetProperty("error.message").GetString());
    }

    [Fact]
    public async Task Enrich_WithoutActiveTrace_AddsNoTraceFields()
    {
        var logEvent = new LogEvent(
            DateTimeOffset.UtcNow,
            LogEventLevel.Information,
            null,
            new MessageTemplateParser().Parse("Started"),
            []);

        // In CI, Datadog Test Optimization runs each test inside its own span. Enrich on a thread that does not
        // inherit this test's execution context, so no trace is active there.
        Task enrich;
        using (ExecutionContext.SuppressFlow())
        {
            enrich = Task.Run(() => new DatadogTraceEnricher().Enrich(logEvent, new PropertyFactory()));
        }
        await enrich;

        Assert.False(logEvent.Properties.ContainsKey("dd.trace_id"));
    }

    private sealed class PropertyFactory : Serilog.Core.ILogEventPropertyFactory
    {
        public LogEventProperty CreateProperty(string name, object? value, bool destructureObjects = false) =>
            new(name, new ScalarValue(value));
    }
}
