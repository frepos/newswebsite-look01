# Using your AI API key

1. Put `AI_API_KEY`, `AI_BASE_URL`, and `AI_MODEL` in the server’s private `.env`. Use the provider’s HTTPS API base URL, typically ending in `/v1`.
2. The server sends `POST <AI_BASE_URL>/responses` with `Authorization: Bearer <AI_API_KEY>` and the model, instructions, and input in the JSON body.
3. Click **Translate**. If it fails, check **Translation request steps** and **Translation transaction**.

- **HTTP 401 or 403** means check the key and its permissions.
- **HTTP 200 with a parse error** means check `Content-Type`. This provider returned SSE (`text/event-stream`) even with `stream: false`. Read the translation from the `response.completed` event if the reply is SSE. If it returns HTML, check the base URL.

## Verified example

Request body sent to `POST /v1/responses`:

```json
{
  "model": "gpt-6.2-sol",
  "instructions": "Translate the English text into Spanish. Return only the translation.",
  "input": "Good morning.",
  "stream": false
}
```

The server returned `HTTP 200` with `Content-Type: text/event-stream; charset=utf-8`. The `response.completed` event contained a translation. Its captured fields are shown below. The test did not save the translated text or the full stream.

```text
event: response.completed
data: {"response":{"status":"completed","usage":{"total_tokens":32}}}
```

## Image generation

New lead images use `gpt-image-1-mini` directly through the Images API. The backend uses the configured `AI_BASE_URL` and `AI_API_KEY`. Article writing and visual briefs use the configured text model.

- With a brief only, send JSON to `POST <AI_BASE_URL>/images/generations`.
- With a reference photo, send the resized JPEG as a multipart `image` field to `POST <AI_BASE_URL>/images/edits` along with the brief.
- Both requests use `quality: "medium"`, `output_format: "png"`, and `size: "1536x1024"`. Decode `data[0].b64_json` from the JSON response. If the provider explicitly rejects the reference image, the app retries with the brief alone using the same model.

The configured provider returned HTTP 403 when tested on 2026-12-27. Verify that the provider and key support this model and the Images endpoints before deployment.

## News AI usage estimates

Open `/adminpanel/news?view=ai-usage` for News requests, reported tokens, completed work, and estimated spend. The report starts recording when the updated API is deployed. Apply the additive `20261227010000_news_ai_usage` migration first.

Set the optional `NEWS_AI_RATES_USD` variable in the API's private environment. Use a JSON object keyed by provider model ID. Text models accept `inputPerMillion` and `outputPerMillion` rates in USD. Image model entries can set `perImage.medium` and `perImage.high` in USD for the requested quality. Use your provider's rates for the configured aliases. Rates are read at API startup and each attempt keeps the estimate calculated at the time.

For a direct Images API render, a configured per-image price covers the render. Otherwise the estimate uses applicable rates and reported tokens. For historical Responses image calls, the estimate charges reported input and output tokens at the configured text rates. When configured, it adds the image rate for each successfully returned image. Missing rates or token counts leave that part of the cost unknown. Bills may also reflect discounts, other fees, or work a provider performed without returning usage.
