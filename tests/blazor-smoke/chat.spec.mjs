import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';

const project = fileURLToPath(new URL('../../VllmChat.Web/VllmChat.Web.csproj', import.meta.url));
const filename = 'smoke-test.md';
const heading = 'Smoke test reference';
const answer = 'cobalt otter 47';
const prompt = 'What is the reference code?';
const embedding = Array.from({ length: 1024 }, (_, index) => index === 0 ? 1 : 0);

function modelServer() {
  return createServer(async (request, response) => {
    try {
      if (request.method !== 'POST') {
        response.writeHead(404).end();
        return;
      }

      request.setEncoding('utf8');
      let payload = '';
      for await (const chunk of request) payload += chunk;
      const { input, model, messages, stream } = JSON.parse(payload);

      if (request.url === '/v1/embeddings') {
        const inputs = Array.isArray(input) ? input : [input];
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
          object: 'list',
          model,
          data: inputs.map((_, index) => ({ object: 'embedding', index, embedding })),
          usage: { prompt_tokens: inputs.length, total_tokens: inputs.length }
        }));
      } else if (request.url === '/v1/chat/completions') {
        const context = messages.find(message =>
          message.role === 'system' && message.content.startsWith('Search results (JSON): '));
        if (!stream || messages.at(-1)?.content !== prompt ||
            !context?.content.includes(filename) || !context.content.includes(answer)) {
          response.writeHead(422).end('Expected a streaming chat request grounded in the test document.');
          return;
        }

        const text = `The reference code is **${answer}**.\n\n<citation filename='${filename}'>${answer}</citation>`;
        const event = (delta, finish_reason) => `data: ${JSON.stringify({
          id: 'chatcmpl-smoke',
          object: 'chat.completion.chunk',
          created: 1,
          model,
          choices: [{ index: 0, delta, finish_reason }]
        })}\n\n`;
        response.writeHead(200, { 'Content-Type': 'text/event-stream' })
          .end(event({ role: 'assistant', content: text }, null) + event({}, 'stop') + 'data: [DONE]\n\n');
      } else {
        response.writeHead(404).end();
      }
    } catch (error) {
      response.writeHead(400).end(error.message);
    }
  });
}

test('chat retrieves a Markdown document and opens its citation', async ({ page }) => {
  test.setTimeout(180_000);
  const workspace = await mkdtemp(join(tmpdir(), 'blazor-smoke-'));
  const model = modelServer();
  let app;
  let appLog = '';

  try {
    const published = join(workspace, 'app');
    await promisify(execFile)('dotnet', ['publish', project, '-o', published], { timeout: 120_000 });

    // Replace any local documents in the published copy, never in the checkout.
    const data = join(published, 'wwwroot', 'Data');
    await rm(data, { recursive: true, force: true });
    await mkdir(data, { recursive: true });
    await writeFile(join(data, filename), `# ${heading}\n\nThe reference code is ${answer}.\n`);
    const userData = join(workspace, 'user-data');
    await mkdir(userData);

    const listening = once(model, 'listening');
    model.listen(0, '127.0.0.1');
    await listening;
    const endpoint = `http://127.0.0.1:${model.address().port}`;
    app = spawn('dotnet', ['VllmChat.Web.dll'], {
      cwd: published,
      env: {
        ...process.env,
        ASPNETCORE_ENVIRONMENT: 'Production',
        DOTNET_ENVIRONMENT: 'Production',
        ASPNETCORE_URLS: 'http://127.0.0.1:0',
        ConnectionStrings__chat: `Endpoint=${endpoint};Model=smoke-chat`,
        ConnectionStrings__embeddings: `Endpoint=${endpoint};Model=smoke-embeddings`,
        OTEL_EXPORTER_OTLP_ENDPOINT: '',
        XDG_DATA_HOME: userData
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    app.on('error', error => { appLog += `${error.message}\n`; });
    for (const stream of [app.stdout, app.stderr]) {
      stream.setEncoding('utf8');
      stream.on('data', chunk => { appLog += chunk; });
    }
    const appUrl = () => appLog.match(/Now listening on: (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
    await expect.poll(appUrl, { timeout: 30_000 }).toBeTruthy();

    await Promise.all([
      page.waitForResponse(response => response.ok() &&
        /\/ChatInput(?:\.[\w-]+)?\.razor\.js$/.test(new URL(response.url()).pathname), { timeout: 15_000 }),
      page.goto(appUrl())
    ]);

    const conversation = page.getByRole('region', { name: 'Conversation' });
    const composer = page.getByRole('textbox', { name: 'Message', exact: true });
    await expect(composer).toBeVisible();
    await composer.fill(prompt);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(conversation.getByText(prompt, { exact: false })).toBeVisible();
    await expect(page.getByRole('status')).toHaveText('Response complete.', { timeout: 30_000 });
    await expect(conversation.getByText(`The reference code is ${answer}.`)).toBeVisible();

    const citation = conversation.getByRole('link', { name: filename });
    const [viewer] = await Promise.all([page.waitForEvent('popup', { timeout: 10_000 }), citation.click()]);
    await expect(viewer.getByRole('heading', { name: heading })).toBeVisible();
    await expect(viewer.getByText(`The reference code is ${answer}.`)).toBeVisible();
  } catch (error) {
    if (appLog) console.error(appLog);
    throw error;
  } finally {
    if (app?.pid && app.exitCode === null && app.signalCode === null) {
      const exited = once(app, 'exit');
      app.kill();
      await exited;
    }
    if (model.listening) {
      const closed = once(model, 'close');
      model.close();
      model.closeAllConnections();
      await closed;
    }
    await rm(workspace, { recursive: true, force: true });
  }
});
