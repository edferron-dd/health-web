# Build context is apps/api. Build with:
#   docker build -f src/Member.Api/Dockerfile -t healthweb-member-api .
FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY Directory.Build.props ./
COPY src/Shared/ src/Shared/
COPY src/Member.Api/ src/Member.Api/
RUN dotnet publish src/Member.Api/Member.Api.csproj -c Release -o /app/publish

FROM mcr.microsoft.com/dotnet/aspnet:8.0 AS runtime
WORKDIR /app
ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080
USER app
COPY --from=build /app/publish .
ENTRYPOINT ["dotnet", "Member.Api.dll"]
