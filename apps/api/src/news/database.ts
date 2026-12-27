import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { leadImageModel, leadImageQuality, type NewsMode } from '../../../../packages/shared/src';
import { defaultKeywords, endpoints, sources } from './catalog';

export const reviewer = 'reviewer';
export const defaultPreferences = {
  density: 'comfortable', feedWidth: 372, navCollapsed: false,
  imageModel: leadImageModel, imageStyle: 'photo', imageQuality: leadImageQuality, autoReference: true, liveImageSearch: true, imageRatio: 'wide',
};
export const mode: NewsMode = process.env.NEWS_MODE === 'demo' ? 'demo' : 'live';

export async function bootstrapCatalog(db: PrismaClient) {
  await db.user.upsert({
    where: { id: reviewer },
    create: { id: reviewer, name: 'کاربر تحریریه', preferences: { ...defaultPreferences, keywords: defaultKeywords } },
    update: {},
  });
  for (const source of sources) {
    await db.source.upsert({ where: { id: source.id }, create: source, update: source });
  }
  for (const endpoint of endpoints) {
    await db.endpoint.upsert({ where: { id: endpoint.id }, create: endpoint, update: endpoint });
  }
  // Feeds removed from the catalog must stop being polled; their collected reports are kept.
  await db.endpoint.updateMany({ where: { id: { notIn: endpoints.map(endpoint => endpoint.id) } }, data: { enabled: false } });
}

@Injectable()
export class Database extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  async onModuleInit() {
    await this.$connect();
    await bootstrapCatalog(this);
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
