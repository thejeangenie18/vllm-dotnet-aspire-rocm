using System.Data.Common;
using Aspire.Hosting.Azure;
using Azure.Provisioning;
using Azure.Provisioning.AppContainers;

var builder = DistributedApplication.CreateBuilder(args);

// Run vLLM on an NVIDIA GPU, CPU, or an externally hosted ROCm vLLM server (rocm-host).
// Override with: --VLLM:Device gpu | rocm-host
var deviceMode = builder.Configuration["VLLM:Device"];
var useHostRocm = string.Equals(deviceMode, "rocm-host", StringComparison.OrdinalIgnoreCase)
    && !builder.ExecutionContext.IsPublishMode;
var useGpu = !useHostRocm
    && (string.Equals(deviceMode, "gpu", StringComparison.OrdinalIgnoreCase)
        || builder.ExecutionContext.IsPublishMode);

// A vision-language model (VLM) that can chat, call tools, and read page images.
// For 12 GB ROCm GPUs (e.g., gfx1101) and CPU, default to the 2B VLM.
// NOTE: Current ROCm vLLM builds have a memory bug with Qwen3-VL models (allocates 256 GiB).
// Use a text-only model for rocm-host mode until fixed.
var chatModel = builder.Configuration["VLLM:ChatModel"]
    ?? (useGpu ? "Qwen/Qwen3-VL-8B-Instruct"
        : useHostRocm ? "Qwen/Qwen2.5-1.5B-Instruct"
        : "Qwen/Qwen3-VL-2B-Instruct");
var embeddingModel = builder.Configuration["VLLM:EmbeddingModel"] ?? "Qwen/Qwen3-Embedding-0.6B";

// The Azure Container Apps environment, with a serverless GPU workload profile.
var gpuProfileName = "gpu";
var gpuProfileType = builder.Configuration["VLLM:AcaGpuProfile"] ?? "Consumption-GPU-NC24-A100";
// GPU apps scale to zero by default to save money. Set VLLM:MinReplicas to 1 to keep one warm.
var gpuMinReplicas = int.TryParse(builder.Configuration["VLLM:MinReplicas"], out var minReplicas) ? minReplicas : 0;
var acaEnvironment = builder.AddAzureContainerAppEnvironment("aca-env");
acaEnvironment.ConfigureInfrastructure(infra =>
    {
        var environment = infra.GetProvisionableResources().OfType<ContainerAppManagedEnvironment>().Single();
        environment.WorkloadProfiles.Add(new ContainerAppWorkloadProfile
        {
            Name = gpuProfileName,
            WorkloadProfileType = gpuProfileType,
        });
    });

// Many organizations require Container Apps environments to run inside a virtual network.
// Opt in with: Azure__UseVirtualNetwork=true
if (string.Equals(builder.Configuration["Azure:UseVirtualNetwork"], "true", StringComparison.OrdinalIgnoreCase))
{
#pragma warning disable ASPIREAZURE003 // Virtual network APIs are in preview
    var vnet = builder.AddAzureVirtualNetwork("vnet", "10.0.0.0/16");
    var acaSubnet = vnet.AddSubnet("aca-subnet", "10.0.0.0/23");
    acaEnvironment.WithDelegatedSubnet(acaSubnet);
#pragma warning restore ASPIREAZURE003
}

var webApp = builder.AddDotnetProject("aichatweb-app", "../VllmChat.Web/VllmChat.Web.csproj")
    .WithExternalHttpEndpoints();

if (builder.ExecutionContext.IsRunMode)
{
    webApp.WithEnvironment("VllmChat__UseBuildStaticAssets", "true");
}

if (useHostRocm)
{
    // Path A: connect directly to host-managed ROCm vLLM servers (e.g., gfx1101 .venv or rocm-cli)
    // without requiring Docker GPU passthrough.
    var chat = AddHostVllm(
        builder, "chat", builder.Configuration["VLLM:ChatEndpoint"] ?? "http://127.0.0.1:8000", chatModel);
    var embeddings = AddHostVllm(
        builder, "embeddings", builder.Configuration["VLLM:EmbeddingEndpoint"] ?? "http://127.0.0.1:8001", embeddingModel);

    webApp
        .WithReference(chat)
        .WithReference(embeddings);
}
else
{
    // At startup vLLM profiles the largest image the model accepts. On CPU that can take over half an hour,
    // so size the profile to the app's PDF pages (rendered at 150 DPI) instead.
    var imageLimits = useGpu
        ? """{"image":2,"video":0}"""
        : """{"image":{"count":2,"width":1280,"height":1664},"video":0}""";

    // vLLM server #1: chat + tool calling + vision.
    var vllm = builder.AddVLLM("vllm")
        .WithArgs(
            "--max-model-len", builder.Configuration["VLLM:MaxModelLength"] ?? "16384",
            "--enable-auto-tool-choice",
            "--tool-call-parser", "hermes",
            "--limit-mm-per-prompt", imageLimits);

    if (useGpu)
    {
        vllm.WithGPUSupport()
            .PublishAsAzureContainerApp((infra, app) => ConfigureVllmApp(app, gpuProfileName, gpuProfileType, gpuMinReplicas));
    }
    else
    {
        UseCpuImage(vllm);
    }

    var chat = vllm.AddModel("chat", chatModel);

    // vLLM server #2: embeddings. Small enough to run on CPU, even in Azure.
    var vllmEmbeddings = builder.AddVLLM("vllm-embeddings")
        .WithArgs("--runner", "pooling", "--max-model-len", "8192")
        .PublishAsAzureContainerApp((infra, app) => ConfigureVllmApp(app, workloadProfile: "consumption", workloadProfileType: "Consumption", minReplicas: 1));
    UseCpuImage(vllmEmbeddings);

    var embeddings = vllmEmbeddings.AddModel("embeddings", embeddingModel);

    // Hugging Face throttles anonymous downloads, which can stall a cold start for hours.
    // Optionally download with your token. For aspire deploy, set the Parameters__hf-token environment variable;
    // user secrets only load for aspire run.
    if (!string.IsNullOrEmpty(builder.Configuration["Parameters:hf-token"]))
    {
        var hfToken = builder.AddParameter("hf-token", secret: true);
        vllm.WithHuggingFaceToken(hfToken);
        vllmEmbeddings.WithHuggingFaceToken(hfToken);
    }

    if (builder.ExecutionContext.IsRunMode)
    {
        // Cache downloaded models between runs.
        vllm.WithDataVolume();
        vllmEmbeddings.WithDataVolume();
    }

    webApp
        .WithReference(chat)
        .WithReference(embeddings)
        .WaitFor(chat)
        .WaitFor(embeddings);
}

builder.Build().Run();

static IResourceBuilder<IResourceWithConnectionString> AddHostVllm(
    IDistributedApplicationBuilder builder, string name, string defaultEndpoint, string model)
{
    var key = $"ConnectionStrings:{name}";
    var connectionString = builder.Configuration[key] ??= new DbConnectionStringBuilder
    {
        ["Endpoint"] = defaultEndpoint.TrimEnd('/'),
        ["Model"] = model,
    }.ConnectionString;

    // The chat SDK also accepts a bare URL when its model is configured separately.
    var endpoint = name == "chat"
        && Uri.TryCreate(connectionString, UriKind.Absolute, out var chatUri) && chatUri.Scheme is "http" or "https"
        ? connectionString
        : ReadEndpoint(connectionString, key);

    if (!Uri.TryCreate(endpoint, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https")
        || uri.UserInfo.Length != 0 || uri.Query.Length != 0 || uri.Fragment.Length != 0)
    {
        throw new InvalidOperationException($"{key} must specify an absolute HTTP(S) endpoint without credentials, a query, or a fragment.");
    }

    // Keep an optional reverse-proxy path when resolving the relative health probe.
    var baseUri = new UriBuilder(uri) { Path = uri.AbsolutePath.TrimEnd('/') + "/" }.Uri;
    builder.AddExternalService($"vllm-host-{name}", baseUri).WithHttpHealthCheck("health");
    return builder.AddConnectionString(name);
}

static string? ReadEndpoint(string connectionString, string key)
{
    try
    {
        var parsed = new DbConnectionStringBuilder { ConnectionString = connectionString };
        return parsed.TryGetValue("Endpoint", out var value) ? value.ToString() : null;
    }
    catch (ArgumentException)
    {
        throw new InvalidOperationException($"{key} is not a valid connection string. Use Endpoint=<url>;Model=<model>.");
    }
}

static void UseCpuImage(IResourceBuilder<VLLMResource> server) =>
    server
        .WithImage("vllm/vllm-openai-cpu", "v0.33.0")
        .WithEnvironment("VLLM_CPU_KVCACHE_SPACE", "2")
        .WithArgs("--dtype", "bfloat16");

static void ConfigureVllmApp(ContainerApp app, string workloadProfile, string workloadProfileType, int minReplicas)
{
    app.WorkloadProfileName = workloadProfile;
    app.Template.Scale.MinReplicas = minReplicas;
    app.Template.Scale.MaxReplicas = 1;

    // Wait 15 minutes without traffic before scaling to zero. The default (5 minutes) is shorter than
    // vLLM's cold start, so a new revision would scale to zero before it ever became ready.
    app.Template.Scale.CooldownPeriod = 900;

    // Each serverless GPU replica gets the whole GPU, so ask for all of the profile's CPU and memory.
    var (cpu, memory) = workloadProfileType switch
    {
        "Consumption-GPU-NC24-A100" => (24, "220Gi"),
        "Consumption-GPU-NC8as-T4" => (8, "56Gi"),
        _ => (4, "8Gi"),
    };
    var container = app.Template.Containers.Single().Value!;
    container.Resources.Cpu = cpu;
    container.Resources.Memory = memory;

    // Model downloads and warm-up take a while, and Hugging Face download speeds vary. If the probe gives up,
    // the container restarts and the download starts over, so allow about an hour (240 checks, 15 seconds apart).
    container.Probes.Add(new ContainerAppProbe
    {
        ProbeType = ContainerAppProbeType.Startup,
        HttpGet = new ContainerAppHttpRequestInfo { Path = "/health", Port = 8000 },
        InitialDelaySeconds = 30,
        PeriodSeconds = 15,
        FailureThreshold = 240,
    });

    // vLLM uses shared memory. Container Apps doesn't support --shm-size, so mount a scratch volume instead.
    app.Template.Volumes.Add(new ContainerAppVolume { Name = "shm", StorageType = ContainerAppStorageType.EmptyDir });
    container.VolumeMounts.Add(new ContainerAppVolumeMount { VolumeName = "shm", MountPath = "/dev/shm" });
}
