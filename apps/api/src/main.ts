import 'reflect-metadata';
import { NewsAdminController } from './news/news-admin.controller';
import { PromptStore } from './news/prompt-store';
import { PublisherPolicies } from './news/publisher-policies';
import { Module, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { NewsAI } from './news/ai';
import { AIProvider } from './news/ai-provider';
import { NewsAiUsage } from './news/ai-usage';
import { AiUsageController } from './news/ai-usage.controller';
import { PhotoReferences } from './news/photo-references';
import { DraftImages } from './news/draft-images';
import { SourceCaptureService } from './news/source-capture';
import { Collection } from './news/collection';
import { Database } from './news/database';
import { NewsController } from './news/news.controller';
import { SiteController } from './news/site.controller';
import { PresentationController } from './news/presentation.controller';
import { EditorialStore } from './news/editorial-store';
import { EditorialWriter } from './news/editorial-writer';
import { DeskController } from './news/desk.controller';
import { AutoPublisher } from './news/autopublish';
import { NewsService } from './news/news.service';

@Module({
  imports: [ScheduleModule.forRoot()],
  controllers: [NewsController, SiteController, DeskController, AiUsageController, PresentationController, NewsAdminController],
  providers: [Database, PromptStore, PublisherPolicies, Collection, SourceCaptureService, NewsService, AIProvider, NewsAiUsage, PhotoReferences, DraftImages, NewsAI, EditorialStore, EditorialWriter, AutoPublisher],
})
class AppModule {}

async function main() {
  const app = await NestFactory.create(AppModule);
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }));
  app.enableShutdownHooks();
  const swagger = new DocumentBuilder()
    .setTitle('Newsroom API').setDescription('Persian newsroom monitoring, provenance, intelligence and editorial drafts.')
    .setVersion('1.0').build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, swagger));
  await app.listen(Number(process.env.PORT ?? 3417), process.env.API_HOST ?? '127.0.0.1');
}
void main();
