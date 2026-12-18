# Build context: apps/api
#   docker build -f src/Provider.Api/Dockerfile -t healthweb/provider-api .

FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY . .
RUN find . -type d \( -name bin -o -name obj \) -prune -exec rm -rf {} + \
    && dotnet publish src/Provider.Api/Provider.Api.csproj -c Release -o /out --nologo

FROM mcr.microsoft.com/dotnet/aspnet:8.0 AS runtime
WORKDIR /app
ENV ASPNETCORE_URLS=http://+:8080 \
    DD_SERVICE=healthweb-provider-api
COPY --from=build /out .
EXPOSE 8080
USER app
ENTRYPOINT ["dotnet", "Provider.Api.dll"]
