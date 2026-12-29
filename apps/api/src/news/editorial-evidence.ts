import type { AIProvider } from './ai-provider';
import type { AiOperation } from './ai-usage';

export function parseEditorialJson(raw: string): unknown {
  return JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
}

// Bound requests for configured models with unknown context limits while processing the complete input.
export async function prepareEvidence<T extends { text: string }>(
  reports: T[], ai: AIProvider, operation: AiOperation, model: string, reserve?: () => Promise<void>,
): Promise<T[]> {
  const limit = 36_000;
  if (reports.reduce((size, report) => size + report.text.length, 0) <= limit) return reports;
  const perReport = Math.floor(limit / reports.length);
  const prepared: T[] = [];
  for (const report of reports) {
    if (report.text.length <= perReport) {
      prepared.push(report);
      continue;
    }
    let material = report.text;
    while (material.length > perReport) {
      const selected: string[] = [];
      const sections = material.match(/[\s\S]{1,12000}(?:\n|$)|[\s\S]{1,12000}/gu) ?? [];
      for (const section of sections) {
        const response = await ai.complete(
          { id: 'evidence' },
          { section }, operation, reserve, model,
        );
        const { passages } = parseEditorialJson(response) as { passages?: unknown };
        if (!Array.isArray(passages) || passages.some(passage => typeof passage !== 'string' || !passage.trim() || !section.includes(passage))) {
          throw new Error('Invalid evidence selection');
        }
        selected.push(...new Set<string>(passages));
      }
      const condensed = selected.join('\n\n');
      if (!condensed || condensed.length >= material.length * .85) throw new Error('Evidence exceeds the available context');
      material = condensed;
    }
    prepared.push({ ...report, text: material });
  }
  return prepared;
}
