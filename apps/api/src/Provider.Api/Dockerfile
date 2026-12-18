# Build context is apps/api. Build with:
#   docker build -f src/Provider.Api/Dockerfile -t healthweb-provider-api .
FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY Directory.Build.props ./
COPY src/Shared/ src/Shared/
COPY src/Provider.Api/ src/Provider.Api/
RUN dotnet publish src/Provider.Api/Provider.Api.csproj -c Release -o /app/publish

FROM mcr.microsoft.com/dotnet/aspnet:8.0 AS runtime
WORKDIR /app
ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080
COPY --from=build /app/publish .

# Datadog .NET tracer from Datadog.Trace.Bundle (published to /app/datadog). The native profiler does the
# automatic ASP.NET Core and SqlClient instrumentation; without it no spans are created. The symlink picks
# the right native binaries for the image architecture (x64 in ACR, arm64 on Apple silicon).
RUN ln -s "/app/datadog/linux-$(case "$(uname -m)" in aarch64) echo arm64;; *) echo x64;; esac)" /app/datadog/linux-current \
    && mkdir -p /tmp/dd-dotnet-logs && chown app /tmp/dd-dotnet-logs
ENV CORECLR_ENABLE_PROFILING=1 \
    CORECLR_PROFILER={846F5F1C-F9AE-4B07-969E-05C26BC060D8} \
    CORECLR_PROFILER_PATH=/app/datadog/linux-current/Datadog.Trace.ClrProfiler.Native.so \
    LD_PRELOAD=/app/datadog/linux-current/Datadog.Linux.ApiWrapper.x64.so \
    DD_DOTNET_TRACER_HOME=/app/datadog \
    DD_TRACE_LOG_DIRECTORY=/tmp/dd-dotnet-logs

USER app
ENTRYPOINT ["dotnet", "Provider.Api.dll"]
