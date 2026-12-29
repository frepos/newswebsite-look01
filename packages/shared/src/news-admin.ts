export interface PromptSection {
  id: string;
  title: string;
  hint: string;
  defaultText: string;
  text: string;
}

export interface PromptVariant {
  title: string;
  sections: { id: string; prefix?: string }[];
  sampleVariables?: Record<string, string>;
}

export function assemblePrompt(variant: PromptVariant, values: Record<string, string>, variables: Record<string, string> = {}) {
  return variant.sections.map(({ id, prefix = '' }) => prefix + values[id].replace(
    /\{\{(\w+)\}\}/g, (match, key: string) => Object.hasOwn(variables, key) ? variables[key] : match,
  )).join('');
}

export interface NewsPrompt {
  id: string;
  kind: 'text' | 'image';
  title: string;
  purpose: string;
  input: string;
  sections: PromptSection[];
  variants: PromptVariant[];
  version: number;
  updatedAt: string | null;
}

export interface PromptUpdate {
  version: number;
  sections: Record<string, string>;
}

export interface PolicyItem {
  id: string;
  title: string;
  description: string;
  details?: string[];
}

export interface PublisherSummary {
  id: string;
  name: string;
  kind: string;
  site: string;
  enabled: boolean;
}

export interface PublisherRules extends PublisherSummary {
  acceptedSites: string[];
  endpoints: { id: string; label: string; url: string; adapter: string; collection: string; section: string | null; enabled: boolean }[];
  rules: PolicyItem[];
  inherited: string[];
  unavailable: string[];
}
