import {
  BadGatewayException, GatewayTimeoutException, HttpException, Injectable, Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { EnvHttpProxyAgent, fetch, FormData } from 'undici';
import { leadImageModel, leadImageQuality, newsroomTextModel, type AiTarget, type AiWorkKind, type ImagePreferences } from '../../../../packages/shared/src';
import { AIResponseError, readAIText, readAIImage, readResponsesImage, type AIProtocol } from './ai-response';

import { NewsAiUsage, type AiOperation } from './ai-usage';
import { imagePrompt, promptText, type PromptRequest } from './prompt-library';
import { PromptStore } from './prompt-store';

@Injectable()
export class AIProvider {
  private readonly log = new Logger(AIProvider.name);
  private readonly base = process.env.AI_BASE_URL?.trim();
  private readonly key = process.env.AI_API_KEY?.trim();
  private readonly model = process.env.AI_MODEL?.trim();
  private readonly style = process.env.AI_API_STYLE?.trim().toLowerCase() || 'auto';
  private readonly proxy = new EnvHttpProxyAgent();

  constructor(private readonly usage: NewsAiUsage, private readonly prompts: PromptStore) {}

  recordWork(operation: AiOperation, kind: AiWorkKind, target: AiTarget) {
    return this.usage.complete(operation, kind, target);
  }

  get configured() { return Boolean(this.base && this.key && this.model); }

  private providerBase() {
    try {
      const url = new URL(this.base!);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
      url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/(?:responses|chat\/completions)$/, '');
      url.hash = '';
      return url;
    } catch {
      throw new ServiceUnavailableException('نشانی پایه ارائه‌دهنده هوش مصنوعی معتبر نیست. مقدار AI_BASE_URL را در سرور بررسی کنید.');
    }
  }

  private request(base: URL, protocol: AIProtocol, model: string, instructions: string, input: string, signal: AbortSignal) {
    const url = new URL(base);
    const basePath = url.pathname.replace(/\/$/, '');
    url.pathname = basePath + (protocol === 'responses' ? '/responses' : '/chat/completions');
    const body = protocol === 'responses'
      ? { model, instructions, input, stream: false }
      : { model, messages: [{ role: 'system', content: instructions }, { role: 'user', content: input }], stream: false };
    return fetch(url, {
      dispatcher: this.proxy, signal, method: 'POST',
      headers: { Authorization: 'Bearer ' + this.key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  private providerStatus(status: number): never {
    if (status === 401 || status === 403) throw new BadGatewayException('ارائه‌دهنده دسترسی را رد کرد. کلید و مجوز استفاده از مدل را بررسی کنید.');
    if (status === 404 || status === 405 || status === 501) throw new BadGatewayException('مسیر یا مدل ارائه‌دهنده در دسترس نیست. نشانی پایه، نام مدل و نوع API را بررسی کنید.');
    if (status === 429) throw new ServiceUnavailableException('سهمیه یا ظرفیت درخواست‌های هوش مصنوعی پر شده است. کمی بعد دوباره تلاش کنید.');
    if (status === 408 || status === 504) throw new GatewayTimeoutException('ارائه‌دهنده هوش مصنوعی در زمان مقرر پاسخ نداد. دوباره تلاش کنید.');
    throw new BadGatewayException('ارائه‌دهنده هوش مصنوعی خطای HTTP ' + status + ' برگرداند.');
  }

  async complete(request: PromptRequest, payload: unknown, operation: AiOperation, beforeRequest?: () => Promise<void>,
    textModel = newsroomTextModel) {
    if (!this.configured) throw new ServiceUnavailableException('ارائه‌دهنده هوش مصنوعی هنوز پیکربندی نشده است');
    if (!['auto', 'responses', 'chat'].includes(this.style)) {
      throw new ServiceUnavailableException('مقدار AI_API_STYLE باید auto، responses یا chat باشد.');
    }
    const base = this.providerBase();
    const sections = await this.prompts.overrides(request.id);
    const instructions = promptText(request, sections);
    const input = JSON.stringify(request.correction ? {
      ...payload as Record<string, unknown>,
      coverageInstruction: promptText({ id: 'editorial', variant: 4 }, sections),
    } : payload);
    const model = operation.task === 'image-brief' ? this.model! : textModel;
    const signal = AbortSignal.timeout(120_000);
    let protocol: AIProtocol = this.style === 'chat' ? 'chat' : 'responses';
    const send = async (kind: AIProtocol, tryChat: boolean) => {
      await beforeRequest?.();
      return this.usage.attempt({ operation, protocol: kind, model }, async observe => {
        const response = await this.request(base, kind, model, instructions, input, signal);
        observe.http(response.status);
        if (tryChat && [404, 405, 501].includes(response.status)) {
          await response.body?.cancel();
          this.log.debug('AI provider does not expose Responses (HTTP ' + response.status + '). Trying Chat Completions.');
          return undefined;
        }
        if (!response.ok) {
          this.log.warn('AI provider ' + kind + ' returned HTTP ' + response.status);
          await response.body?.cancel();
          this.providerStatus(response.status);
        }
        return readAIText(response, kind, observe.usage);
      });
    };
    try {
      const text = await send(protocol, this.style === 'auto');
      if (text !== undefined) return text;
      protocol = 'chat';
      return (await send(protocol, false))!;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (signal.aborted) {
        this.log.warn('AI provider ' + protocol + ' timed out');
        throw new GatewayTimeoutException('ارائه‌دهنده هوش مصنوعی در زمان مقرر پاسخ نداد. دوباره تلاش کنید.');
      }
      if (error instanceof AIResponseError) {
        this.log.warn('AI provider ' + protocol + ' response: ' + error.issue);
        if (error.issue === 'incomplete') throw new BadGatewayException('پاسخ هوش مصنوعی کامل نشد. دوباره تلاش کنید.');
        if (error.issue === 'empty') throw new BadGatewayException('ارائه‌دهنده هوش مصنوعی متن قابل‌استفاده‌ای برنگرداند.');
        if (error.issue === 'invalid') throw new BadGatewayException('ساختار پاسخ ارائه‌دهنده معتبر نیست. نشانی پایه API را بررسی کنید.');
        throw new BadGatewayException('ارائه‌دهنده نتوانست درخواست هوش مصنوعی را کامل کند.');
      }
      this.log.warn('Could not reach the AI provider over ' + protocol);
      throw new BadGatewayException('دریافت پاسخ از ارائه‌دهنده هوش مصنوعی ممکن نشد');
    }
  }

  async render(prompt: string, style: ImagePreferences['imageStyle'], operation: AiOperation, photo?: Buffer) {
    if (!this.configured) throw new ServiceUnavailableException('اتصال هوش مصنوعی را بررسی کنید.');
    const base = this.providerBase();
    const sections = await this.prompts.overrides('image');
    let directStatus: number | undefined;
    const send = (image?: Buffer) => this.usage.attempt({
      operation, protocol: 'images', model: leadImageModel, image: { model: leadImageModel, quality: leadImageQuality },
    }, async observe => {
      const url = new URL(base);
      url.pathname = url.pathname.replace(/\/$/, '') + (image ? '/images/edits' : '/images/generations');
      const params = {
        model: leadImageModel, quality: leadImageQuality, output_format: 'png', size: '1536x1024',
        prompt: promptText(imagePrompt(style, prompt, Boolean(image)), sections),
      };
      const headers: Record<string, string> = { Authorization: 'Bearer ' + this.key };
      let body: string | FormData;
      if (image) {
        const form = new FormData();
        for (const [name, value] of Object.entries(params)) form.set(name, value);
        form.set('image', new Blob([new Uint8Array(image)], { type: 'image/jpeg' }), 'reference.jpg');
        body = form;
      } else {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(params);
      }
      const response = await fetch(url, {
        method: 'POST', dispatcher: this.proxy, signal: AbortSignal.timeout(180_000), headers, body,
      });
      directStatus = response.status;
      observe.http(response.status);
      if (!response.ok) {
        const details = image && [400, 422].includes(response.status)
          ? await response.json().catch(() => undefined) as { error?: { code?: string; param?: string } } | undefined
          : undefined;
        if (!response.bodyUsed) await response.body?.cancel();
        const error = details?.error;
        const invalidPhoto = error?.param === 'image' || error?.param === 'image[0]' ||
          ['invalid_image', 'invalid_image_format', 'invalid_image_size'].includes(error?.code ?? '');
        if (image && ([413, 415].includes(response.status) || invalidPhoto)) return undefined;
        this.providerStatus(response.status);
      }
      return readAIImage(response, observe.usage);
    });

    try {
      if (photo) {
        const png = await send(photo);
        if (png) return { model: leadImageModel, usedPhoto: true, png };
      }
      const png = (await send())!;
      return { model: leadImageModel, usedPhoto: false, png };
    } catch (error) {
      if (directStatus === 403 || directStatus === 502) {
        this.log.warn('Images API returned HTTP ' + directStatus + '. Trying the Responses image renderer.');
        try {
          return await this.renderWithResponses(base, prompt, style, sections, operation, photo);
        } catch (fallbackError) {
          error = fallbackError;
        }
      }
      this.log.warn('Image generation failed');
      if (error instanceof HttpException) {
        throw new BadGatewayException('تولید تصویر ممکن نشد. ' + error.message);
      }
      throw new BadGatewayException('تولید تصویر ممکن نشد. دوباره تلاش کنید.');
    }
  }

  private async renderWithResponses(
    base: URL, prompt: string, style: ImagePreferences['imageStyle'],
    sections: Awaited<ReturnType<PromptStore['overrides']>>, operation: AiOperation, photo?: Buffer,
  ) {
    const url = new URL(base);
    url.pathname = url.pathname.replace(/\/$/, '') + '/responses';
    const model = 'gpt-6.3-astra';
    const imageModel = 'gpt-image-2.5-sunburst';
    const send = (image?: Buffer) => this.usage.attempt({
      operation, protocol: 'responses', model, image: { model: imageModel, quality: leadImageQuality },
    }, async observe => {
      const response = await fetch(url, {
        method: 'POST', dispatcher: this.proxy, signal: AbortSignal.timeout(180_000),
        headers: { Authorization: 'Bearer ' + this.key, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model, stream: false, tool_choice: 'required',
          tools: [{ type: 'image_generation', model: imageModel, output_format: 'png', quality: leadImageQuality }],
          instructions: promptText(imagePrompt(style, prompt, Boolean(image)), sections),
          input: image ? [{ role: 'user', content: [
            { type: 'input_text', text: prompt },
            { type: 'input_image', image_url: 'data:image/jpeg;base64,' + image.toString('base64') },
          ] }] : prompt,
        }),
      });
      observe.http(response.status);
      if (!response.ok) {
        await response.body?.cancel();
        if (image && [400, 413, 415, 422].includes(response.status)) return undefined;
        this.providerStatus(response.status);
      }
      return readResponsesImage(response, observe.usage);
    });

    const withReference = photo && await send(photo);
    if (withReference) return { model: 'sunburst' as const, usedPhoto: true, png: withReference };
    const png = await send();
    if (!png) throw new BadGatewayException('ارائه‌دهنده تصویر معتبری برنگرداند.');
    return { model: 'sunburst' as const, usedPhoto: false, png };
  }
}
