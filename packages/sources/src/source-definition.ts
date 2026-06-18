export interface SourceDefinition {
  id: string;
  name: string;
  type: 'rss' | 'api' | 'json' | 'scrape';
  url: string;
  categories: string[];
  trustLevel: 'high' | 'medium' | 'low';
  weight: number;
  enabled: boolean;
}
