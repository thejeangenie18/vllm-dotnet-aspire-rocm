using Aspire.Hosting;
using Aspire.Hosting.ApplicationModel;
using Aspire.Hosting.Testing;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Diagnostics.HealthChecks;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace VllmChat.AppHost.Tests;

public class HostRocmTests
{
    [Fact]
    public async Task DashboardMonitorsEffectiveEndpointsIndependentlyWithoutGatingWebStartup()
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromMinutes(1));
        var cancellationToken = timeout.Token;
        var embeddingsProbed = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        await using var chatServer = await StartStubAsync("/chat/health", StatusCodes.Status200OK, cancellationToken);
        await using var embeddingsServer = await StartStubAsync(
            "/health", StatusCodes.Status503ServiceUnavailable, cancellationToken, embeddingsProbed);
        var chatConnection = $"Endpoint=\"{chatServer.Urls.Single()}/chat\";Model=chat-override;Key=\"stub;key\"";
        var embeddingsConnection = $"Endpoint={embeddingsServer.Urls.Single()};Model=embeddings-override";

        await using var builder = await DistributedApplicationTestingBuilder.CreateAsync<Projects.VllmChat_AppHost>(
            [
                "--VLLM:Device=rocm-host",
                "--VLLM:ChatEndpoint=http://127.0.0.1:1",
                "--VLLM:EmbeddingEndpoint=http://127.0.0.1:1",
                $"--ConnectionStrings:chat={chatConnection}",
                $"--ConnectionStrings:embeddings={embeddingsConnection}",
            ], cancellationToken);

        var web = Assert.IsAssignableFrom<IResourceWithEnvironment>(builder.Resources.Single(r => r.Name == "aichatweb-app"));
        var execution = await ExecutionConfigurationBuilder.Create(web)
            .WithEnvironmentVariablesConfig()
            .BuildAsync(new(DistributedApplicationOperation.Run), NullLogger.Instance, cancellationToken);
        var environment = execution.EnvironmentVariables.ToDictionary();
        Assert.Equal(chatConnection, environment["ConnectionStrings__chat"]);
        Assert.Equal(embeddingsConnection, environment["ConnectionStrings__embeddings"]);
        Assert.DoesNotContain(web.Annotations.OfType<WaitAnnotation>(), wait => wait.Resource is ExternalServiceResource);
        await using var app = await builder.BuildAsync(cancellationToken);
        await app.StartAsync(cancellationToken);

        await Task.WhenAll(
            embeddingsProbed.Task.WaitAsync(cancellationToken),
            app.ResourceNotifications.WaitForResourceHealthyAsync("vllm-host-chat", cancellationToken),
            app.ResourceNotifications.WaitForResourceAsync("vllm-host-embeddings",
                resource => resource.Snapshot.HealthStatus == HealthStatus.Unhealthy, cancellationToken),
            app.ResourceNotifications.WaitForResourceAsync("aichatweb-app", KnownResourceStates.Running, cancellationToken));
    }

    private static async Task<WebApplication> StartStubAsync(
        string path, int statusCode, CancellationToken cancellationToken, TaskCompletionSource? probed = null)
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        var app = builder.Build();
        app.MapGet(path, () =>
        {
            probed?.TrySetResult();
            return Results.StatusCode(statusCode);
        });
        try
        {
            await app.StartAsync(cancellationToken);
            return app;
        }
        catch
        {
            await app.DisposeAsync();
            throw;
        }
    }
}
