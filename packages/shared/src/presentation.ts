export const siteLayouts = ['skin01', 'skin00', 'skin02'] as const;
export const siteFonts = ['font-default', 'font-hamshahri', 'font-isna', 'font-tasnim'] as const;

export const articleFormats = ['evidence', 'quick', 'standard', 'detailed'] as const;
export const newsroomTextModel = 'gpt-6.2-sol';

export interface Presentation {
  skin: typeof siteLayouts[number];
  font: typeof siteFonts[number];
  automatic: boolean;
  openingCredit: boolean;
  articleFormat: typeof articleFormats[number];
  sourceImage: boolean;
  generatedImage: boolean;
  writingModel: string;
  translationModel: string;
  archiveIran?: number;
  archiveWorld?: number;
  reviewSample?: number;
}

export interface PresentationSettings extends Presentation {
  generatedImagesAvailable: boolean;
  textModels: string[];
}

export const defaultPresentation: Presentation = {
  skin: 'skin01', font: 'font-default', automatic: true, openingCredit: true,
  articleFormat: 'evidence', sourceImage: true, generatedImage: false,
  writingModel: newsroomTextModel, translationModel: newsroomTextModel,
  archiveIran: 40, archiveWorld: 25, reviewSample: 10,
};
