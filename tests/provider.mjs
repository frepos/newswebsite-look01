import { createServer } from 'node:http';

createServer(async (request, response) => {
  if (request.url === '/health') { response.end('ok'); return; }
  if (request.method !== 'POST' || request.headers.authorization !== 'Bearer test-token') {
    response.writeHead(404).end();
    return;
  }
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  const headers = { 'Content-Type': request.headers['content-type'] ?? '' };
  if (request.url === '/v1/images/generations' || request.url === '/v1/images/edits') {
    const edit = request.url.endsWith('/edits');
    const payload = new Response(body, { headers });
    let input;
    if (edit) {
      const form = await payload.formData();
      const image = form.get('image');
      if (!image || image.type !== 'image/jpeg' || image.size < 100) {
        response.writeHead(400).end();
        return;
      }
      input = Object.fromEntries(form);
    } else {
      input = await payload.json();
    }
    if (input.model !== 'gpt-image-1-mini' || input.quality !== 'medium' ||
        input.output_format !== 'png' || input.size !== '1536x1024' || typeof input.prompt !== 'string') {
      response.writeHead(400).end();
      return;
    }
    if (input.prompt.endsWith('Brief: fail')) { response.writeHead(503).end(); return; }
    if (edit && input.prompt.endsWith('Brief: reject-reference')) {
      response.writeHead(400, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ error: { code: 'invalid_image', param: 'image' } }));
      return;
    }
    if (edit && input.prompt.endsWith('Brief: reject-model')) {
      response.writeHead(400, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ error: { code: 'unsupported_model', param: 'model' } }));
      return;
    }
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    await new Promise(resolve => setTimeout(resolve, input.prompt.endsWith('Brief: reject-reference') ? 100 : 1600));
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({
      data: [{ b64_json: png }], usage: { input_tokens: 12, output_tokens: 34, total_tokens: 46 },
    }));
    return;
  }
  if (request.url !== '/v1/responses') { response.writeHead(404).end(); return; }
  const input = JSON.parse(body.toString());
  if (input.tools || input.stream !== false || typeof input.instructions !== 'string' || typeof input.input !== 'string') {
    response.writeHead(400).end();
    return;
  }
  const source = JSON.parse(input.input);
  if (source.reports && (source.writingMode === 'attributed') !== input.instructions.includes('Retell')) {
    response.writeHead(400).end();
    return;
  }
  const content = input.instructions.includes('visual brief') ? 'An editorial still life illustrating the economy.' : source.headline
    ? 'ایران سیاست‌های ارزی تازه را اعلام کرد'
    : JSON.stringify({
      headline: 'پیش‌نویس تحریریه', lead: 'خلاصه گزارش منبع [1]',
      body: 'بر اساس گزارش منبع، تغییرات اعلام شد. [1]\n\nجزئیات در گزارش آمده است. [1]', citations: [1],
    });
  response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' }).end(
    'event: response.completed\ndata: ' + JSON.stringify({
      type: 'response.completed',
      response: {
        id: 'resp-newsroom-test', status: 'completed', model: input.model,
        usage: { input_tokens: 120, output_tokens: 36, total_tokens: 156 },
        output: [{ type: 'message', content: [{ type: 'output_text', text: content }] }],
      },
    }) + '\n\n',
  );
}).listen(3419, '127.0.0.1');
