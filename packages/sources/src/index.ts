export type { SourceDefinition, SourceType } from './source-definition.js';
export { SOURCES } from './source-registry.js';
export type { CollectedItem, SourceCollectionResult, CollectOptions } from './collect.js';
export { collectFromSource, collectAll } from './collect.js';
export { normalizeUrl, normalizeTitle, computeContentHash } from './normalize.js';
export { parseRssXmlAsync as parseRssXml } from './adapters/rss.adapter.js';
