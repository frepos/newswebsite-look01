import { isPublisherLogo, safeTarget } from './public-media';
import { directReport } from './source-provenance';

export function inheritedImage(reports: (Parameters<typeof directReport>[0] & { imageUrl: string | null })[]) {
  for (const report of reports) {
    if (!report.imageUrl || isPublisherLogo(report.imageUrl) || !directReport(report)) continue;
    try { return safeTarget(report.imageUrl).href; } catch { continue; }
  }
  return null;
}
