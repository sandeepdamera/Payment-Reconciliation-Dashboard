using Recon.Core;
using Recon.Worker;

var builder = Host.CreateApplicationBuilder(args);
builder.Logging.AddSimpleConsole(o => { o.SingleLine = true; o.TimestampFormat = "HH:mm:ss "; });

var connectionString = builder.Configuration.GetConnectionString("Recon")
    ?? throw new InvalidOperationException("ConnectionStrings:Recon is not set");

builder.Services.Configure<ReconOptions>(builder.Configuration.GetSection("Recon"));
builder.Services.AddSingleton(new ReconRepository(connectionString));
builder.Services.AddSingleton(sp => new SchemaDeployer(connectionString, sp.GetRequiredService<ILogger<SchemaDeployer>>()));
builder.Services.AddSingleton<ReconciliationJob>();
builder.Services.AddHostedService<ReconWorker>();

await builder.Build().RunAsync();
