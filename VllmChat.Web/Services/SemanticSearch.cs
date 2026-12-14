using VllmChat.Web.Services.Ingestion;
using Microsoft.Extensions.VectorData;

namespace VllmChat.Web.Services;

public class SemanticSearch(
    VectorStoreCollection<Guid, IngestedChunk> vectorCollection,
    [FromKeyedServices("ingestion_directory")] DirectoryInfo ingestionDirectory,
    DataIngestor dataIngestor)
{
    private readonly object _ingestionLock = new();
    private Task? _ingestionTask;

    public async Task LoadDocumentsAsync()
    {
        Task ingestionTask;
        lock (_ingestionLock)
        {
            ingestionTask = _ingestionTask ??= dataIngestor.IngestDataAsync(ingestionDirectory, searchPattern: "*.*");
        }

        try
        {
            await ingestionTask;
        }
        catch
        {
            lock (_ingestionLock)
            {
                if (ReferenceEquals(_ingestionTask, ingestionTask))
                {
                    _ingestionTask = null;
                }
            }
            throw;
        }
    }

    public async Task<IReadOnlyList<IngestedChunk>> SearchAsync(string text, string? documentIdFilter, int maxResults)
    {
        // Ensure documents have been loaded before searching
        await LoadDocumentsAsync();

        var nearest = vectorCollection.SearchAsync(text, maxResults, new VectorSearchOptions<IngestedChunk>
        {
            Filter = documentIdFilter is { Length: > 0 } ? record => record.DocumentId == documentIdFilter : null,
        });

        return await nearest.Select(result => result.Record).ToListAsync();
    }
}
