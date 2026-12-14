# Blazor browser smoke test

On Linux with the .NET 11 SDK and Node.js 20 or newer installed, run from this directory:

```bash
npm ci
npx playwright install chromium
npm test
```

The test publishes and starts the real Blazor app on a temporary loopback port, sends a chat message through Chromium, verifies the document-grounded reply, and opens its citation in the Markdown viewer. It uses stubbed chat and embedding APIs, a temporary document, and an isolated SQLite store. It does not start Aspire or vLLM, download models, or use your existing documents and database.

This tests the browser workflow, not model quality or WCAG conformance. See the [accessibility checklist](../../docs/ACCESSIBILITY.md) for manual coverage.
