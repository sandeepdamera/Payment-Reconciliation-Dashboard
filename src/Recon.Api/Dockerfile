# Build from the repository root: docker build -f src/Recon.Api/Dockerfile .
FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY sql/ sql/
COPY src/Recon.Core/Recon.Core.csproj src/Recon.Core/
COPY src/Recon.Api/Recon.Api.csproj src/Recon.Api/
RUN dotnet restore src/Recon.Api/Recon.Api.csproj
COPY src/Recon.Core/ src/Recon.Core/
COPY src/Recon.Api/ src/Recon.Api/
RUN dotnet publish src/Recon.Api/Recon.Api.csproj -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:8.0
WORKDIR /app
COPY --from=build /app .
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "Recon.Api.dll"]
