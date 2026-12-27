import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import type { AiOutcome, AiTarget, AiTask, AiWorkKind } from '../../../../packages/shared/src';
import { Database, mode } from './database';
import { AIResponseError, type ProviderUsage } from './ai-response';
import { estimateUsage, readRates } from './ai-usage-pricing';

export interface AiOperation {
  operationId: string;
  task: AiTask;
  target?: AiTarget;
}

export const aiOperation = (task: AiTask, target?: AiTarget): AiOperation =>
  ({ operationId: randomUUID(), task, target });

interface Attempt {
  operation: AiOperation;
  protocol: 'responses' | 'chat' | 'images';
  model: string;
  image?: { model: string; quality: string };
}

interface AttemptObservation {
  http(status: number): void;
  usage(usage: ProviderUsage): void;
}

@Injectable()
export class NewsAiUsage {
  private readonly log = new Logger(NewsAiUsage.name);
  private readonly rates = this.loadRates();

  constructor(private readonly db: Database) {}

  private loadRates() {
    try {
      return readRates(process.env.NEWS_AI_RATES_USD);
    } catch {
      this.log.warn('NEWS_AI_RATES_USD is invalid. AI usage will be unpriced.');
      return readRates(undefined);
    }
  }

  async attempt<T>(attempt: Attempt, run: (observation: AttemptObservation) => Promise<T>): Promise<T> {
    const { operation, protocol, model, image } = attempt;
    let id: string | undefined;
    try {
      const row = await this.db.newsAiAttempt.create({
        data: { mode, operationId: operation.operationId, task: operation.task, protocol, requestedModel: model,
          imageModel: image?.model, targetKind: operation.target?.kind, targetId: operation.target?.id },
        select: { id: true },
      });
      id = row.id;
    } catch {
      this.log.warn('Could not record a News AI attempt.');
    }

    let httpStatus: number | undefined;
    let usage: ProviderUsage = {};
    let outcome: AiOutcome = 'ok';
    try {
      const result = await run({
        http: status => { httpStatus = status; },
        usage: fields => { usage = { ...usage, ...fields }; },
      });
      if (httpStatus !== undefined && httpStatus >= 300) outcome = 'http';
      return result;
    } catch (error) {
      outcome = error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name) ? 'timeout'
        : httpStatus !== undefined && httpStatus >= 300 ? 'http'
          : error instanceof AIResponseError || httpStatus !== undefined ? 'response' : 'transport';
      throw error;
    } finally {
      if (id) {
        try {
          const price = estimateUsage(this.rates, usage, model, image && { ...image, completed: outcome === 'ok' }, protocol === 'images');
          await this.db.newsAiAttempt.update({ where: { id }, data: { ...usage, ...price, outcome, httpStatus } });
        } catch {
          this.log.warn('Could not finalize a News AI attempt.');
        }
      }
    }
  }

  async complete(operation: AiOperation, kind: AiWorkKind, target: AiTarget) {
    try {
      await this.db.newsAiWork.upsert({
        where: { operationId: operation.operationId },
        create: { operationId: operation.operationId, mode, kind, targetKind: target.kind, targetId: target.id },
        update: {},
      });
    } catch {
      this.log.warn('Could not record completed News AI work.');
    }
  }
}
