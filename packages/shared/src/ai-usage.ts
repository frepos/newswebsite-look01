export type AiUsageWindow = '24h' | '7d' | '30d';
export type AiTask = 'translation' | 'draft' | 'desk' | 'desk-review' | 'desk-correction' | 'image-brief' | 'image-render';
export type AiWorkKind = 'translation' | 'draft' | 'image' | 'publication' | 'update';
export type AiOutcome = 'pending' | 'interrupted' | 'ok' | 'http' | 'timeout' | 'transport' | 'response';
export type AiPricing = 'unknown' | 'partial' | 'estimated';
export interface AiTarget { kind: 'report' | 'draft' | 'article'; id: string }

export interface AiUsageTotals {
  attempts: number;
  succeeded: number;
  failed: number;
  pending: number;
  interrupted: number;
  missingTokenBreakdown: number;
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  estimatedUsd: number | null;
  unpriced: number;
  partial: number;
}

export interface AiActivity {
  id: string;
  startedAt: string;
  task: AiTask;
  outcome: AiOutcome;
  httpStatus: number | null;
  requestedModel: string;
  reportedModel: string | null;
  imageModel: string | null;
  protocol: 'responses' | 'chat' | 'images';
  inputTokens: number | null;
  outputTokens: number | null;
  totalTokens: number | null;
  estimatedUsd: number | null;
  pricing: AiPricing;
  target: AiTarget | null;
  work: AiWorkKind | null;
}

export interface AiUsageReport {
  totals: AiUsageTotals;
  tasks: ({ task: AiTask } & AiUsageTotals)[];
  models: ({ model: string; imageModel: string | null } & AiUsageTotals)[];
  days: ({ day: string } & AiUsageTotals)[];
  work: { kind: AiWorkKind; count: number }[];
  activity: AiActivity[];
  next: string | null;
}
