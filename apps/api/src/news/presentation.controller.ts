import { BadRequestException, Body, Controller, Get, Put } from '@nestjs/common';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { articleFormats, siteFonts, siteLayouts, type Presentation, type PresentationSettings } from '../../../../packages/shared/src';
import { mode } from './database';
import { EditorialStore } from './editorial-store';
import { newsTextModels, presentationId, readPresentation } from './presentation-settings';

class PresentationBody implements Presentation {
  @IsIn(siteLayouts) skin!: Presentation['skin'];
  @IsIn(siteFonts) font!: Presentation['font'];
  @IsBoolean() automatic!: boolean;
  @IsBoolean() openingCredit!: boolean;
  @IsIn(articleFormats) articleFormat!: Presentation['articleFormat'];
  @IsBoolean() sourceImage!: boolean;
  @IsBoolean() generatedImage!: boolean;
  @IsString() writingModel!: string;
  @IsString() translationModel!: string;
  @IsOptional() @IsInt() @Min(0) @Max(500) archiveIran?: number;
  @IsOptional() @IsInt() @Min(0) @Max(500) archiveWorld?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100) reviewSample?: number;
}

@Controller('news/presentation')
export class PresentationController {
  constructor(private readonly desk: EditorialStore) {}

  private get generatedImagesAvailable() {
    return mode === 'demo' || process.env.NEWS_PRESENTATION_GENERATED_IMAGES === 'true';
  }

  @Get()
  async get(): Promise<PresentationSettings> {
    return { ...await readPresentation(this.desk.db), generatedImagesAvailable: this.generatedImagesAvailable, textModels: newsTextModels() };
  }

  @Put()
  async put(@Body() presentation: PresentationBody) {
    await this.desk.locked(async tx => {
      const { skin, font, automatic, openingCredit, articleFormat, sourceImage, generatedImage, writingModel, translationModel } = presentation;
      const models = newsTextModels();
      if (!models.includes(writingModel) || !models.includes(translationModel)) {
        throw new BadRequestException('مدل انتخاب‌شده در سرور فعال نیست.');
      }
      const previous = await readPresentation(tx);
      if (!this.generatedImagesAvailable && generatedImage && !previous.generatedImage) {
        throw new BadRequestException('تولید تصویر هنوز در سرور فعال نشده است.');
      }
      const { archiveIran, archiveWorld, reviewSample } = presentation;
      const values = { skin, font, automatic, openingCredit, articleFormat, sourceImage, generatedImage, writingModel, translationModel,
        archiveIran, archiveWorld, reviewSample };
      await tx.siteSetting.upsert({ where: { id: presentationId },
        create: { id: presentationId, ...values }, update: values });
    });
    return this.get();
  }
}
