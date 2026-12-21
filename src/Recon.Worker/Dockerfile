# Build from the repository root: docker build -f src/Recon.Worker/Dockerfile .
FROM mcr.microsoft.com/dotnet/sdk:8.0 AS build
WORKDIR /src
COPY sql/ sql/
COPY src/Recon.Core/Recon.Core.csproj src/Recon.Core/
COPY src/Recon.Worker/Recon.Worker.csproj src/Recon.Worker/
RUN dotnet restore src/Recon.Worker/Recon.Worker.csproj
COPY src/Recon.Core/ src/Recon.Core/
COPY src/Recon.Worker/ src/Recon.Worker/
RUN dotnet publish src/Recon.Worker/Recon.Worker.csproj -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/runtime:8.0
WORKDIR /app
COPY --from=build /app .
# The seeded demo data ships with the image; mount another folder over /app/data to reconcile your own.
COPY data/ data/
ENV Recon__DataDirectory=/app/data \
    Recon__ReportPath=/app/out/verification.json
RUN mkdir -p /app/out && chown $APP_UID /app/out
USER $APP_UID
ENTRYPOINT ["dotnet", "Recon.Worker.dll"]
