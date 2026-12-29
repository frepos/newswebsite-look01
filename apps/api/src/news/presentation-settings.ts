import type { Prisma } from '@prisma/client';
import {
  articleFormats, defaultPresentation, newsroomTextModel, siteFonts, siteLayouts, type Presentation,
} from '../../../../packages/shared/src';
import { mode } from './database';

export const presentationId = mode === 'live' ? 'site' : 'site-demo';
type SettingsReader = Pick<Prisma.TransactionClient, 'siteSetting'>;

export function newsTextModels() {
  const configured = (process.env.NEWS_TEXT_MODELS ?? '').split(',').map(value => value.trim());
  return [...new Set([newsroomTextModel, ...configured.filter(model => /^[a-z0-9][a-z0-9._:/-]{0,127}$/i.test(model))])];
}

export async function readPresentation(db: SettingsReader): Promise<Presentation> {
  const row = await db.siteSetting.findUnique({ where: { id: presentationId } });
  if (!row) return defaultPresentation;
  const models = newsTextModels();
  return {
    skin: siteLayouts.find(value => value === row.skin) ?? defaultPresentation.skin,
    font: siteFonts.find(value => value === row.font) ?? defaultPresentation.font,
    automatic: row.automatic ?? defaultPresentation.automatic,
    openingCredit: row.openingCredit ?? defaultPresentation.openingCredit,
    articleFormat: articleFormats.find(value => value === row.articleFormat) ?? defaultPresentation.articleFormat,
    sourceImage: row.sourceImage ?? defaultPresentation.sourceImage,
    generatedImage: row.generatedImage ?? defaultPresentation.generatedImage,
    writingModel: models.includes(row.writingModel) ? row.writingModel : newsroomTextModel,
    translationModel: models.includes(row.translationModel) ? row.translationModel : newsroomTextModel,
    archiveIran: row.archiveIran ?? 40, archiveWorld: row.archiveWorld ?? 25, reviewSample: row.reviewSample ?? 10,
  };
}

export async function automaticEnabled(db: SettingsReader) {
  return (await readPresentation(db)).automatic;
}
