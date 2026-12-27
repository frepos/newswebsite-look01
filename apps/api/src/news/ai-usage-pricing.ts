import { Prisma } from '@prisma/client';
import type { AiPricing } from '../../../../packages/shared/src';
import type { ProviderUsage } from './ai-response';

type Rates = Map<string, Record<string, unknown>>;

export function readRates(raw: string | undefined): Rates {
  if (!raw) return new Map();
  const value: unknown = JSON.parse(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid AI usage rates');
  return new Map(Object.entries(value).filter(([, rate]) => rate && typeof rate === 'object' && !Array.isArray(rate)));
}

function amount(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1_000_000
    ? new Prisma.Decimal(value) : undefined;
}

export function estimateUsage(rates: Rates, usage: ProviderUsage, requestedModel: string,
  image: { model: string; quality: string; completed: boolean } | undefined, directImage = false) {
  const ratesForText = rates.get(usage.reportedModel ?? '') ?? rates.get(requestedModel);
  const costOfTokens = (quantity: number | undefined, rate: unknown) =>
    quantity === undefined ? undefined : amount(rate)?.times(quantity).div(1_000_000);
  const input = costOfTokens(usage.inputTokens, ratesForText?.inputPerMillion);
  const output = costOfTokens(usage.outputTokens, ratesForText?.outputPerMillion);
  const rendererRates = image && rates.get(image.model);
  const imageRates = rendererRates?.perImage as Record<string, unknown> | undefined;
  const imageCost = image?.completed ? amount(imageRates?.[image.quality]) : undefined;
  if (directImage && imageCost !== undefined) return { pricing: 'estimated' as const, estimatedUsd: imageCost };
  const known = [input, output, imageCost].filter(value => value !== undefined);
  const pricing: AiPricing = known.length === 0 ? 'unknown'
    : input !== undefined && output !== undefined && (!image || directImage || imageCost !== undefined) ? 'estimated' : 'partial';
  return { pricing, estimatedUsd: known.length ? Prisma.Decimal.sum(...known) : null };
}
