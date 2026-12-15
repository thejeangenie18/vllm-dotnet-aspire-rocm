# Blazor browser smoke test

On Linux with the .NET 11 SDK and Node.js 20 or newer installed, run from this directory:

```bash
npm ci
npx playwright install chromium
npm test
```

The tests publish and start the real Blazor app on temporary loopback ports. They verify Markdown retrieval and citation navigation, recovery after a model error, and cancellation of an in-flight reply when sending another message or starting a new chat. They use stubbed chat and embedding APIs, a temporary document, and an isolated SQLite store. They do not start Aspire or vLLM, download models, or use your existing documents and database.

This tests the browser workflow, not model quality or WCAG conformance. See the [accessibility checklist](../../docs/ACCESSIBILITY.md) for manual coverage.
