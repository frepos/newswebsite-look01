import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { PromptOverride } from '@prisma/client';
import type { NewsPrompt } from '../../../../packages/shared/src/news-admin';
import { Database } from './database';
import { promptLibrary, type PromptId } from './prompt-library';

function promptId(id: string): PromptId {
  if (!Object.hasOwn(promptLibrary, id)) throw new NotFoundException('پرامپت پیدا نشد.');
  return id as PromptId;
}

function publicPrompt(id: PromptId, row?: PromptOverride | null): NewsPrompt {
  const { sections, ...definition } = promptLibrary[id];
  const overrides = row?.sections as Record<string, string> | undefined;
  const customized = Boolean(overrides && Object.keys(overrides).length);
  return {
    id, ...definition,
    sections: sections.map(section => ({ ...section, text: overrides?.[section.id] ?? section.defaultText })),
    updatedAt: customized ? row!.updatedAt.toISOString() : null,
    version: row?.version ?? 0,
  };
}

@Injectable()
export class PromptStore {
  constructor(private readonly db: Database) {}

  async list(): Promise<NewsPrompt[]> {
    const rows = new Map((await this.db.promptOverride.findMany()).map(row => [row.id, row]));
    return (Object.keys(promptLibrary) as PromptId[]).map(id => publicPrompt(id, rows.get(id)));
  }

  async overrides(id: PromptId): Promise<Record<string, string>> {
    const row = await this.db.promptOverride.findUnique({ where: { id }, select: { sections: true } });
    return row?.sections as Record<string, string> ?? {};
  }

  async save(id: string, version: number, input: Record<string, unknown>) {
    const key = promptId(id);
    const { sections } = promptLibrary[key];
    if (Object.keys(input).length !== sections.length ||
      sections.some(({ id }) => !Object.hasOwn(input, id) || typeof input[id] !== 'string' || input[id].length > 8000)) {
      throw new BadRequestException('بخش‌های پرامپت را بررسی کنید. هر بخش می‌تواند حداکثر ۸۰۰۰ نویسه داشته باشد.');
    }
    const overrides = Object.fromEntries(sections.flatMap(({ id, defaultText }) => {
      const text = input[id] as string;
      return text === defaultText ? [] : [[id, text]];
    }));
    return this.write(key, version, overrides);
  }

  reset(id: string, version: number) {
    return this.write(promptId(id), version, {});
  }

  private write(id: PromptId, version: number, sections: Record<string, string>) {
    return this.db.$transaction(async tx => {
      // Keep the revision on reset so an older editor cannot overwrite a restored prompt.
      const result = version === 0
        ? await tx.promptOverride.createMany({ data: { id, sections, version: 1 }, skipDuplicates: true })
        : await tx.promptOverride.updateMany({ where: { id, version }, data: { sections, version: { increment: 1 } } });
      if (!result.count) throw new ConflictException('این پرامپت در پنجرهٔ دیگری تغییر کرده است. آخرین نسخه را بارگذاری کنید.');
      return publicPrompt(id, await tx.promptOverride.findUniqueOrThrow({ where: { id } }));
    });
  }
}
