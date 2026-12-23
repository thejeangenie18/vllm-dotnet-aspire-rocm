# Blazor browser smoke test

On Linux with the .NET 11 SDK and Node.js 20 or newer installed, run from this directory:

```bash
npm ci
npx playwright install chromium
npm test
```

The tests publish and start the real Blazor app on temporary loopback ports. They verify ordinary chat skips retrieval, opt-in Markdown retrieval, citation validation and navigation, recovery after a model error, and cancellation of an in-flight reply when sending another message or starting a new chat. They use stubbed chat and embedding APIs, a temporary document, and an isolated SQLite store. They do not start Aspire or vLLM, download models, or use your existing documents and database.

Citation checks cover valid and invalid quotes and filenames, citations without
a document search, and incomplete streaming citations. They check exact matches
against retrieved text; they do not prove an answer is correct or supported by
its quote. Since citation validation was added, live vLLM/Aspire has not been
retested, and PDF citation validation has not been tested.

This tests the browser workflow, not model quality or WCAG conformance. See the [accessibility checklist](../../docs/ACCESSIBILITY.md) for manual coverage.

`npm audit` checks this test project's lockfile, not the vendored browser
libraries in `VllmChat.Web/wwwroot/lib`; review those separately.
