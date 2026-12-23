import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect, test as base } from '@playwright/test';

const project = fileURLToPath(new URL('../../VllmChat.Web/VllmChat.Web.csproj', import.meta.url));
const filename = 'smoke-test.md';
const heading = 'Smoke test reference';
const answer = 'cobalt otter 47';
const prompt = 'What is the reference code?';
const mathPrompt = 'What is the square root of 64?';
const mixedCitationsPrompt = 'Test mixed citations.';
const unsolicitedCitationPrompt = 'Test an unsolicited citation.';
const partialCitationPrompt = 'Start an incomplete citation.';
const failurePrompt = 'Trigger a model error.';
const slowPrompt = 'Start a slow response.';
const followUpPrompt = 'Start a new response.';
const partialReply = 'Partial answer from the cancelled request.';
const followUpReply = 'Answer from the new request.';
const embeddingProxyPath = '/proxy/embedding-model';
const embedding = Array.from({ length: 1024 }, (_, index) => index === 0 ? 1 : 0);

function modelServer() {
  let embeddingRequests = 0;
  const server = createServer(async (request, response) => {
    try {
      if (request.method !== 'POST') {
        response.writeHead(404).end();
        return;
      }

      request.setEncoding('utf8');
      let payload = '';
      for await (const chunk of request) payload += chunk;
      const { input, model, messages, stream } = JSON.parse(payload);

      if (request.url === `${embeddingProxyPath}/v1/embeddings`) {
        embeddingRequests++;
        const inputs = Array.isArray(input) ? input : [input];
        response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
          object: 'list',
          model,
          data: inputs.map((_, index) => ({ object: 'embedding', index, embedding })),
          usage: { prompt_tokens: inputs.length, total_tokens: inputs.length }
        }));
      } else if (request.url === '/v1/chat/completions') {
        const userText = messages.at(-1)?.content;
        if (!stream && userText?.includes('Suggest up to 3 follow-up questions')) {
          response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
            id: 'chatcmpl-suggestions',
            object: 'chat.completion',
            created: 1,
            model,
            choices: [{ index: 0, message: { role: 'assistant', content: '[]' }, finish_reason: 'stop' }]
          }));
          return;
        }

        const context = messages.find(message =>
          message.role === 'system' && message.content.includes('Search results (JSON): '));
        const noSearch = messages.some(message =>
          message.role === 'system' && message.content.includes('No documents were searched for this question.'));
        const validContext = [prompt, mixedCitationsPrompt].includes(userText)
          ? context?.content.includes(filename) && context.content.includes(answer)
          : !context && noSearch;
        if (!stream || ![prompt, mathPrompt, mixedCitationsPrompt, unsolicitedCitationPrompt, partialCitationPrompt,
          failurePrompt, slowPrompt, followUpPrompt].includes(userText) ||
            !validContext) {
          response.writeHead(422).end('Unexpected chat request or document search context.');
          return;
        }

        if (userText === failurePrompt) {
          response.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({
            error: { message: 'Simulated model error.', type: 'invalid_request_error' }
          }));
          return;
        }

        const event = (delta, finish_reason) => `data: ${JSON.stringify({
          id: 'chatcmpl-smoke',
          object: 'chat.completion.chunk',
          created: 1,
          model,
          choices: [{ index: 0, delta, finish_reason }]
        })}\n\n`;
        if ([slowPrompt, partialCitationPrompt].includes(userText)) {
          response.once('close', () => server.emit('slow-response-closed'));
          const partial = userText === partialCitationPrompt
            ? `${partialReply}\n\n<citation filename='${filename}'>fabricated partial quote`
            : partialReply;
          response.writeHead(200, { 'Content-Type': 'text/event-stream' })
            .write(event({ role: 'assistant', content: partial }, null));
          return;
        }

        const text = userText === mathPrompt
          ? 'The square root of 64 is 8.'
          : userText === mixedCitationsPrompt
          ? `Mixed citation response.\n\n<citation filename='${filename}'>${answer}</citation>` +
            `<citation filename='${filename}'>fabricated quote</citation>` +
            `<citation filename='other.md'>${answer}</citation>` +
            `<citation filename='${filename}'> </citation>`
          : userText === unsolicitedCitationPrompt
          ? `Unsearched response.\n\n<citation filename='${filename}'>${answer}</citation>`
          : userText === followUpPrompt
          ? followUpReply
          : `The reference code is **${answer}**.\n\n<citation filename='${filename}'>${answer}</citation>`;
        response.writeHead(200, { 'Content-Type': 'text/event-stream' })
          .end(event({ role: 'assistant', content: text }, null) + event({}, 'stop') + 'data: [DONE]\n\n');
      } else {
        response.writeHead(404).end();
      }
    } catch (error) {
      response.writeHead(400).end(error.message);
    }
  });
  server.embeddingRequests = () => embeddingRequests;
  return server;
}

async function runSmokeApp({}, use, testInfo) {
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
        ConnectionStrings__embeddings: `Endpoint=${endpoint}${embeddingProxyPath};Model=smoke-embeddings`,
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
    await use({ url: appUrl(), model });
    if (testInfo.status !== testInfo.expectedStatus && appLog) console.error(appLog);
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
}

const test = base.extend({ smokeApp: [runSmokeApp, { timeout: 180_000 }] });

async function openChat(page, url) {
  await Promise.all([
    page.waitForResponse(response => response.ok() &&
      /\/ChatInput(?:\.[\w-]+)?\.razor\.js$/.test(new URL(response.url()).pathname), { timeout: 15_000 }),
    page.goto(url)
  ]);
  return page.getByRole('region', { name: 'Conversation' });
}

async function send(page, text) {
  await page.getByRole('textbox', { name: 'Message', exact: true }).fill(text);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
}

test('chat retrieves a Markdown document and opens its citation', async ({ page, smokeApp }) => {
  const conversation = await openChat(page, smokeApp.url);
  await page.getByRole('checkbox', { name: 'Search documents' }).check();
  await send(page, prompt);
  await expect(conversation.getByText(prompt, { exact: false })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Response complete.', { timeout: 20_000 });
  await expect(conversation.getByText(`The reference code is ${answer}.`)).toBeVisible();

  const citation = conversation.getByRole('link', { name: filename });
  const [viewer] = await Promise.all([page.waitForEvent('popup', { timeout: 10_000 }), citation.click()]);
  await expect(viewer.getByRole('heading', { name: heading })).toBeVisible();
  await expect(viewer.getByText(`The reference code is ${answer}.`)).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Search documents' })).not.toBeChecked();
});

test('ordinary questions skip document retrieval, including after a document search', async ({ page, smokeApp }) => {
  const conversation = await openChat(page, smokeApp.url);
  await send(page, mathPrompt);
  await expect(page.getByRole('status')).toHaveText('Response complete.');
  await expect(conversation.getByText('The square root of 64 is 8.')).toBeVisible();
  expect(smokeApp.model.embeddingRequests()).toBe(0);
  await expect(conversation.getByRole('link', { name: filename })).toHaveCount(0);

  await page.getByRole('checkbox', { name: 'Search documents' }).check();
  await send(page, prompt);
  await expect(conversation.getByRole('link', { name: filename })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole('status')).toHaveText('Response complete.', { timeout: 20_000 });
  const embeddingRequests = smokeApp.model.embeddingRequests();
  expect(embeddingRequests).toBeGreaterThan(0);
  await send(page, mathPrompt);
  await expect(conversation.getByText('The square root of 64 is 8.')).toHaveCount(2);
  await expect(page.getByRole('status')).toHaveText('Response complete.');
  expect(smokeApp.model.embeddingRequests()).toBe(embeddingRequests);
});

test('only citations grounded in the current search are displayed', async ({ page, smokeApp }) => {
  const conversation = await openChat(page, smokeApp.url);
  const warning = 'Some citations were missing or could not be verified.';
  await page.getByRole('checkbox', { name: 'Search documents' }).check();
  await send(page, mixedCitationsPrompt);
  await expect(page.getByRole('status')).toHaveText('Response complete.', { timeout: 20_000 });
  const grounded = conversation.locator('.assistant-message').last();
  await expect(grounded.getByRole('link')).toHaveCount(1);
  await expect(grounded.getByRole('link', { name: filename })).toContainText(answer);
  await expect(grounded.getByText(warning)).toBeVisible();
  await expect(grounded).not.toContainText('fabricated quote');
  await expect(grounded).not.toContainText('other.md');

  await send(page, unsolicitedCitationPrompt);
  await expect(page.getByRole('status')).toHaveText('Response complete.');
  const unsearched = conversation.locator('.assistant-message').last();
  await expect(unsearched.getByRole('link')).toHaveCount(0);
  await expect(unsearched.getByText(warning)).toBeVisible();

  await send(page, partialCitationPrompt);
  await expect(conversation.getByText(partialReply, { exact: true })).toBeVisible();
  await expect(conversation).not.toContainText('fabricated partial quote');
  await send(page, followUpPrompt);
  await expect(page.getByRole('status')).toHaveText('Response complete.');
  await expect(conversation).not.toContainText('fabricated partial quote');
  await expect(conversation.getByText(warning)).toHaveCount(3);
});

test('chat reports a model error and lets the user send another message', async ({ page, smokeApp }) => {
  const conversation = await openChat(page, smokeApp.url);
  await send(page, failurePrompt);
  await expect(page.getByRole('status')).toHaveText('Search or response failed. Check the conversation for details.');
  await expect(conversation.getByText('Unable to search documents or generate a response. Check the application logs.')).toBeVisible();

  await send(page, followUpPrompt);
  await expect(page.getByRole('status')).toHaveText('Response complete.');
  await expect(conversation.getByText(followUpReply, { exact: true })).toBeVisible();
});

for (const reset of [false, true]) {
  test(`chat cancels a streaming response when the user ${reset ? 'starts a new chat' : 'sends another message'}`, async ({ page, smokeApp }) => {
    const conversation = await openChat(page, smokeApp.url);
    let disconnected = false;
    smokeApp.model.once('slow-response-closed', () => { disconnected = true; });
    await send(page, slowPrompt);
    await expect(conversation.getByText(partialReply, { exact: true })).toBeVisible();

    if (reset) {
      await page.getByRole('button', { name: 'New chat' }).click();
      await expect(conversation.getByText(partialReply, { exact: true })).toHaveCount(0);
    }

    await send(page, followUpPrompt);
    await expect(page.getByRole('status')).toHaveText('Response complete.');
    await expect.poll(() => disconnected).toBe(true);
    await expect(conversation.getByText(followUpReply, { exact: true })).toHaveCount(1);
    await expect(conversation.getByText(partialReply, { exact: !reset })).toHaveCount(reset ? 0 : 1);
  });
}
