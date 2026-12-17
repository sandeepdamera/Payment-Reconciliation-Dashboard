using System.Text.Json.Serialization;
using Recon.Api;
using Recon.Core;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton<IReconReadStore>(sp =>
    new ReconRepository(sp.GetRequiredService<IConfiguration>().GetConnectionString("Recon")
        ?? throw new InvalidOperationException("ConnectionStrings:Recon is not set")));
builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.DefaultIgnoreCondition = JsonIgnoreCondition.Never);
builder.Services.AddProblemDetails();
builder.Services.AddCors(o => o.AddDefaultPolicy(p =>
    p.WithOrigins(builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? ["http://localhost:4200"])
     .AllowAnyHeader().WithMethods("GET")));

var app = builder.Build();
app.UseExceptionHandler();
app.UseCors();
app.MapReconEndpoints();
app.MapGet("/health", () => Results.Ok(new { status = "ok" }));
app.Run();

public partial class Program;
