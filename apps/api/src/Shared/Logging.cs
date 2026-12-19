using System.Globalization;
using System.Text.Json;
using Datadog.Trace;
using Microsoft.Extensions.Hosting;
using Serilog;
using Serilog.Core;
using Serilog.Events;
using Serilog.Formatting;

namespace HealthWeb.Shared;

public sealed class DatadogTraceEnricher : ILogEventEnricher
{
    public void Enrich(LogEvent logEvent, ILogEventPropertyFactory propertyFactory)
    {
        var traceId = CorrelationIdentifier.TraceId;
        if (traceId == 0)
        {
            return;
        }

        logEvent.AddPropertyIfAbsent(propertyFactory.CreateProperty(
            "dd.trace_id", traceId.ToString(CultureInfo.InvariantCulture)));
        logEvent.AddPropertyIfAbsent(propertyFactory.CreateProperty(
            "dd.span_id", CorrelationIdentifier.SpanId.ToString(CultureInfo.InvariantCulture)));
    }
}

public sealed class DatadogJsonFormatter(DatadogSettings settings) : ITextFormatter
{
    private static readonly HashSet<string> PromotedProperties =
        ["dd.trace_id", "dd.span_id", "route", "StatusCode", "Elapsed", "SourceContext"];

    public void Format(LogEvent logEvent, TextWriter output)
    {
        var fields = new Dictionary<string, object?>
        {
            ["timestamp"] = logEvent.Timestamp.UtcDateTime.ToString("O", CultureInfo.InvariantCulture),
            ["level"] = LevelName(logEvent.Level),
            ["message"] = logEvent.RenderMessage(),
            ["service"] = settings.Service,
            ["env"] = settings.Env,
            ["version"] = settings.Version,
        };

        foreach (var (name, value) in logEvent.Properties)
        {
            if (!PromotedProperties.Contains(name))
            {
                fields[name] = JsonValue(value);
            }
        }

        if (logEvent.Properties.TryGetValue("dd.trace_id", out var traceId))
        {
            fields["dd.trace_id"] = JsonValue(traceId);
        }

        if (logEvent.Properties.TryGetValue("dd.span_id", out var spanId))
        {
            fields["dd.span_id"] = JsonValue(spanId);
        }

        if (logEvent.Properties.TryGetValue("route", out var route))
        {
            fields["route"] = JsonValue(route);
        }

        if (logEvent.Properties.TryGetValue("StatusCode", out var status))
        {
            fields["status"] = JsonValue(status);
        }

        if (logEvent.Properties.TryGetValue("Elapsed", out var elapsed))
        {
            fields["duration_ms"] = JsonValue(elapsed);
        }

        if (logEvent.Properties.TryGetValue("SourceContext", out var sourceContext))
        {
            fields["logger.name"] = JsonValue(sourceContext);
        }

        if (logEvent.Exception is { } exception)
        {
            fields["error.kind"] = exception.GetType().FullName;
            fields["error.message"] = exception.Message;
            fields["error.stack"] = exception.ToString();
        }

        output.WriteLine(JsonSerializer.Serialize(fields));
    }

    private static string LevelName(LogEventLevel level) => level switch
    {
        LogEventLevel.Verbose => "verbose",
        LogEventLevel.Debug => "debug",
        LogEventLevel.Information => "info",
        LogEventLevel.Warning => "warn",
        LogEventLevel.Error => "error",
        LogEventLevel.Fatal => "fatal",
        _ => "info",
    };

    private static object? JsonValue(LogEventPropertyValue value) => value switch
    {
        ScalarValue { Value: null } => null,
        ScalarValue { Value: string or bool or int or long or double or decimal } scalar => scalar.Value,
        _ => value.ToString(),
    };
}

public static class LoggingExtensions
{
    /// <summary>Environment variable for the minimum level of the application's own logs.</summary>
    public const string LevelVariable = "LOG_LEVEL";

    public static IHostBuilder UseDatadogLogging(this IHostBuilder host, DatadogSettings settings) =>
        host.UseSerilog((context, _, configuration) =>
        {
            var level = ParseLevel(context.Configuration[LevelVariable]);
            configuration
                .MinimumLevel.Is(level)
                // Framework chatter (request pipeline, HttpClient handlers, hosting) stays at its usual level,
                // so verbose shows the application's detail rather than every middleware step.
                .MinimumLevel.Override("Microsoft", Max(level, LogEventLevel.Information))
                .MinimumLevel.Override("System", Max(level, LogEventLevel.Information))
                .MinimumLevel.Override("Microsoft.AspNetCore", LogEventLevel.Warning)
                .Enrich.FromLogContext()
                .Enrich.With(new DatadogTraceEnricher())
                .WriteTo.Console(new DatadogJsonFormatter(settings));
        });

    /// <summary>Reads LOG_LEVEL: verbose (or trace), debug, information (or info), warning (or warn), error, fatal.</summary>
    public static LogEventLevel ParseLevel(string? value) => value?.Trim().ToLowerInvariant() switch
    {
        "verbose" or "trace" => LogEventLevel.Verbose,
        "debug" => LogEventLevel.Debug,
        "warning" or "warn" => LogEventLevel.Warning,
        "error" => LogEventLevel.Error,
        "fatal" or "critical" => LogEventLevel.Fatal,
        _ => LogEventLevel.Information,
    };

    private static LogEventLevel Max(LogEventLevel a, LogEventLevel b) => a > b ? a : b;
}
