import type { SourceDefinition } from '../source-definition.js';
import type { CollectedItem, CollectOptions } from '../collect.js';

export interface SourceAdapter {
  /** true if this adapter handles the given source */
  supports(source: SourceDefinition): boolean;
  /** fetch + normalize; throw on failure (collect.ts wraps into SourceCollectionResult) */
  collect(source: SourceDefinition, opts: Required<CollectOptions>): Promise<CollectedItem[]>;
}
