export type SourceType = 'rss' | 'api' | 'json' | 'scrape';

export interface SourceDefinition {
  id: string;
  name: string;
  type: SourceType;
  url: string;
  categories: string[];
  trustLevel: 'high' | 'medium' | 'low';
  weight: number;
  enabled: boolean;
}
