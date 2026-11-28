/**
 * Core domain types for Universal Browser Memory.
 * Aligned with the modular database schema (Section 7):
 * pages, visits, snapshots, chunks, embeddings, media, media_segments,
 * entities, relationships, model_cache, settings.
 */

export type Modality = 'text' | 'image' | 'video' | 'audio' | 'structured';

export type PageCategory =
  | 'article'
  | 'video'
  | 'audio'
  | 'research_paper'
  | 'documentation'
  | 'product'
  | 'repository'
  | 'discussion'
  | 'webpage';

export interface StructuredMetadata {
  description?: string;
  keywords?: string[];
  author?: string;
  publishedAt?: string;
  siteName?: string;
  price?: string;
  specs?: Record<string, string>;
  jsonLd?: Record<string, unknown>[];
}

export interface PageRecord {
  id: string; // deterministic hash or normalized URL key
  url: string;
  normalizedUrl: string;
  domain: string;
  title: string;
  category: PageCategory;
  starred: boolean;
  starredAt?: number;
  faviconUrl?: string;
  metadata: StructuredMetadata;
  latestContentHash: string;
  createdAt: number;
  updatedAt: number;
  lastVisitedAt: number;
  visitCount: number;
  sizeBytes: number;
}

export interface VisitRecord {
  id: string;
  pageId: string;
  url: string;
  visitedAt: number;
  durationMs?: number;
  referrer?: string;
}

export interface SnapshotRecord {
  id: string;
  pageId: string;
  contentHash: string;
  title: string;
  textContent: string;
  sanitizedHtml?: string;
  opfsKey?: string; // optional OPFS binary key for large HTML/DOM snapshots
  headings: Array<{ level: number; text: string }>;
  capturedAt: number;
  sizeBytes: number;
  protected: boolean; // true if page is starred at capture or starred later
  changeSummary?: string;
}

export interface ChunkRecord {
  id: string;
  pageId: string;
  snapshotId: string;
  modality: Modality;
  chunkIndex: number;
  text: string;
  contentHash: string;
  tokenEstimate: number;
  createdAt: number;
}

export interface EmbeddingRecord {
  id: string;
  chunkId: string;
  pageId: string;
  modality: Modality;
  modelId: string;
  dimensions: number;
  vector: number[]; // serialized Float32 values
  createdAt: number;
}

export interface MediaRecord {
  id: string;
  pageId: string;
  snapshotId: string;
  modality: 'image' | 'video' | 'audio';
  srcUrl: string;
  altText?: string;
  title?: string;
  caption?: string;
  transcript?: string;
  mimeType?: string;
  width?: number;
  height?: number;
  durationSec?: number;
  createdAt: number;
}

export interface MediaSegmentRecord {
  id: string;
  mediaId: string;
  pageId: string;
  startSec: number;
  endSec?: number;
  transcriptText?: string;
  frameDescription?: string;
  createdAt: number;
}

export interface EntityRecord {
  id: string;
  name: string;
  type: 'person' | 'product' | 'technology' | 'concept' | 'organization' | 'other';
  normalizedName: string;
  createdAt: number;
}

export interface RelationshipRecord {
  id: string;
  sourcePageId: string;
  entityId: string;
  relationType: 'mentions' | 'about' | 'compares' | 'authored_by';
  weight: number;
  createdAt: number;
}

export interface ModelCacheRecord {
  modelId: string;
  backend: 'webgpu' | 'wasm' | 'ollama' | 'fallback';
  quantization?: string;
  loadedAt: number;
  sizeBytes?: number;
}

export interface SettingsRecord {
  id: 'user_settings';
  autoCapture: boolean;
  excludedDomains: string[];
  retentionDays: number;
  maxStorageMB: number;
  cleanupThresholdPercent: number;
  chunkSize: number;
  chunkOverlap: number;
  embeddingModel: string;
  preferWebGPU: boolean;
  ollamaEnabled: boolean;
  ollamaBaseUrl: string;
  ollamaModel: string;
  hybridAlpha: number; // weight for vector vs BM25 (0..1, e.g. 0.65)
}

export const DEFAULT_SETTINGS: SettingsRecord = {
  id: 'user_settings',
  autoCapture: true,
  excludedDomains: [
    'localhost',
    '127.0.0.1',
    'accounts.google.com',
    'mail.google.com',
  ],
  retentionDays: 30,
  maxStorageMB: 250,
  cleanupThresholdPercent: 85,
  chunkSize: 500,
  chunkOverlap: 80,
  embeddingModel: 'Xenova/all-MiniLM-L6-v2',
  preferWebGPU: true,
  ollamaEnabled: true,
  ollamaBaseUrl: 'http://localhost:11434',
  ollamaModel: 'llama3.2',
  hybridAlpha: 0.65,
};

export interface ExtractedMediaItem {
  modality: 'image' | 'video' | 'audio';
  srcUrl: string;
  altText?: string;
  title?: string;
  caption?: string;
  transcript?: string;
  width?: number;
  height?: number;
  durationSec?: number;
  segments?: Array<{
    startSec: number;
    endSec?: number;
    transcriptText?: string;
  }>;
}

export interface ExtractedPagePayload {
  url: string;
  title: string;
  category: PageCategory;
  textContent: string;
  sanitizedHtml?: string;
  headings: Array<{ level: number; text: string }>;
  metadata: StructuredMetadata;
  media: ExtractedMediaItem[];
  entities: Array<{ name: string; type: EntityRecord['type'] }>;
  faviconUrl?: string;
  capturedAt: number;
}

export interface SearchFilters {
  domain?: string;
  category?: PageCategory;
  starredOnly?: boolean;
  modality?: Modality;
  afterTimestamp?: number;
  beforeTimestamp?: number;
  limit?: number;
}

export interface SearchHit {
  page: PageRecord;
  chunk: ChunkRecord;
  score: number;
  vectorScore: number;
  bm25Score: number;
  matchedMedia?: MediaRecord[];
  matchedSegments?: MediaSegmentRecord[];
}

export interface KnowledgeGraphNode {
  id: string;
  label: string;
  kind: 'page' | 'entity';
  category?: PageCategory;
  entityType?: EntityRecord['type'];
  url?: string;
  degree: number;
}

export interface KnowledgeGraphEdge {
  id: string;
  source: string;
  target: string;
  relationType: RelationshipRecord['relationType'];
  weight: number;
}

export interface KnowledgeGraphData {
  nodes: KnowledgeGraphNode[];
  edges: KnowledgeGraphEdge[];
}

export interface ResearchSession {
  id: string;
  title: string;
  startedAt: number;
  endedAt: number;
  pages: PageRecord[];
  topTopics: string[];
}

export interface SnapshotDiffLine {
  type: 'unchanged' | 'added' | 'removed';
  text: string;
}

export interface SnapshotDiffResult {
  olderSnapshotId: string;
  newerSnapshotId: string;
  addedCount: number;
  removedCount: number;
  lines: SnapshotDiffLine[];
  aiSummary?: string;
}

export interface BenchmarkMetric {
  mode: 'bm25' | 'vector' | 'hybrid';
  recallAt3: number;
  mrr: number;
  avgLatencyMs: number;
}

export interface BenchmarkReport {
  queryCount: number;
  metrics: BenchmarkMetric[];
  ranAt: number;
}

export interface StorageStats {
  totalBytes: number;
  maxBytes: number;
  usagePercent: number;
  pageCount: number;
  starredPageCount: number;
  snapshotCount: number;
  chunkCount: number;
  embeddingCount: number;
  mediaCount: number;
}

export interface CleanupReport {
  removedPages: number;
  removedSnapshots: number;
  removedChunks: number;
  removedEmbeddings: number;
  freedBytes: number;
  ranAt: number;
}

export interface RagCitation {
  index: number;
  pageId: string;
  title: string;
  url: string;
  excerpt: string;
  score: number;
}

export interface RagResponse {
  answer: string;
  citations: RagCitation[];
  usedOllama: boolean;
  modelName: string;
  foundInArchive: boolean;
}

