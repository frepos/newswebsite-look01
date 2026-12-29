import assert from 'node:assert/strict';
import test from 'node:test';
import { AIResponseError, readAIImage, readAIText, readResponsesImage, type ProviderUsage } from './ai-response';

const headers = { 'Content-Type': 'text/event-stream; charset=utf-8' };
const sse = (events: string[]) => new Response(events.join('\r\n\r\n') + '\r\n\r\n', { headers });
const event = (name: string, data: unknown) => 'event: ' + name + '\r\ndata: ' + JSON.stringify(data);
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('reads Images API PNGs and reports token usage', async () => {
  let usage: ProviderUsage | undefined;
  const response = Response.json({
    data: [{ b64_json: png }], usage: { input_tokens: 12, output_tokens: 34, total_tokens: 46 },
  });
  assert.equal((await readAIImage(response, observed => { usage = observed; })).toString('base64'), png);
  assert.deepEqual(usage, { inputTokens: 12, outputTokens: 34, totalTokens: 46 });
  await assert.rejects(readAIImage(Response.json({ data: [] })), { issue: 'empty' });
  await assert.rejects(readAIImage(Response.json({ data: [{ b64_json: 'invalid' }] })), { issue: 'invalid' });
});
const finalOutput = {
  status: 'completed',
  output: [
    { type: 'reasoning', content: [{ type: 'reasoning_text', text: 'internal' }] },
    { type: 'message', content: [{ type: 'output_text', text: ' آماده ' }] },
  ],
};

test('reads Responses JSON output and ignores reasoning content', async () => {
  assert.equal(await readAIText(Response.json(finalOutput), 'responses'), 'آماده');
  await assert.rejects(readAIText(new Response('<!doctype html>'), 'responses'), { issue: 'invalid' });
});

test('uses only the completed Responses event and supports names from SSE headers', async () => {
  const stream = sse([
    ': keepalive',
    event('response.output_text.delta', { type: 'response.output_text.delta', delta: 'partial' }),
    event('response.completed', { response: finalOutput }),
  ]);
  assert.equal(await readAIText(stream, 'responses'), 'آماده');
});

test('returns at the completed event even if the server leaves the connection open', async () => {
  const bytes = new TextEncoder().encode(event('response.completed', { response: finalOutput }) + '\r\n\r\n');
  const split = bytes.indexOf(new TextEncoder().encode('آ')[0]) + 1;
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.slice(0, split));
      controller.enqueue(bytes.slice(split));
    },
    cancel() { cancelled = true; },
  });
  assert.equal(await readAIText(new Response(body, { headers }), 'responses'), 'آماده');
  assert.ok(cancelled);
});

test('rejects an incomplete Responses stream without using partial text', async () => {
  const partial = event('response.output_text.delta', { type: 'response.output_text.delta', delta: 'partial' });
  await assert.rejects(readAIText(sse([partial]), 'responses'), { issue: 'incomplete' });
  await assert.rejects(readAIText(sse([partial, event('response.incomplete', {})]), 'responses'), {
    issue: 'incomplete',
  });
  await assert.rejects(readAIText(sse([event('response.failed', { response: { status: 'failed' } })]), 'responses'), {
    issue: 'provider-error',
  });
});

test('still reads Chat Completions JSON and streamed choices', async () => {
  assert.equal(await readAIText(Response.json({ choices: [{ message: { content: ' آماده ' } }] }), 'chat'), 'آماده');
  const stream = sse([
    'data: {"choices":[{"index":0,"delta":{"role":"assistant"}}]}',
    'data: {"choices":[{"index":0,"delta":{"content":"آماده"}},{"index":1,"delta":{"content":" ignored"}}]}',
    'data: {"choices":[{"index":0,"delta":{"content":" است"}}]}',
    'data: [DONE]',
  ]);
  assert.equal(await readAIText(stream, 'chat'), 'آماده است');
  await assert.rejects(readAIText(sse(['data: {"error":{"message":"request failed"}}']), 'chat'), AIResponseError);
});

test('collects Responses JSON totals and Chat SSE usage-only chunks without changing the output', async () => {
  const observed: ProviderUsage[] = [];
  const observe = (usage: ProviderUsage) => observed.push(usage);
  const response = Response.json({ ...finalOutput, model: 'text-fixture', usage: { total_tokens: 32 } });
  assert.equal(await readAIText(response, 'responses', observe), 'آماده');
  assert.deepEqual(observed.pop(), { reportedModel: 'text-fixture', totalTokens: 32 });
  const stream = sse([
    'data: {"choices":[{"index":0,"delta":{"content":"آماده"}}]}',
    'data: {"choices":[],"usage":{"prompt_tokens":7,"completion_tokens":3}}',
    'data: [DONE]',
  ]);
  assert.equal(await readAIText(stream, 'chat', observe), 'آماده');
  assert.deepEqual(observed.pop(), { inputTokens: 7, outputTokens: 3, totalTokens: 10 });
});

test('observes usage reported in a failed image response', async () => {
  let usage: ProviderUsage | undefined;
  await assert.rejects(readAIImage(Response.json({
    error: { code: 'invalid_request' }, usage: { input_tokens: 0, output_tokens: -1 },
  }), observed => { usage = observed; }), { issue: 'provider-error' });
  assert.deepEqual(usage, { inputTokens: 0 });
});

test('reads Responses image JSON and preserves an early PNG when the stream completes empty', async () => {
  const item = { type: 'image_generation_call', result: png };
  const response = { status: 'completed', output: [item] };
  assert.equal((await readResponsesImage(Response.json(response))).toString('base64'), png);
  const stream = sse([
    event('response.output_item.done', { item }),
    event('response.completed', { response: { status: 'completed', output: [] } }),
  ]);
  assert.equal((await readResponsesImage(stream)).toString('base64'), png);
  await assert.rejects(readResponsesImage(sse([
    event('response.output_item.done', { item }),
  ])), { issue: 'incomplete' });
});
