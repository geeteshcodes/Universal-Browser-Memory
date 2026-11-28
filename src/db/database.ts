import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  DEFAULT_SETTINGS,
  type ChunkRecord,
  type EmbeddingRecord,
  type EntityRecord,
  type MediaRecord,
  type MediaSegmentRecord,
  type ModelCacheRecord,
  type PageRecord,
  type RelationshipRecord,
  type SettingsRecord,
  type SnapshotRecord,
  type VisitRecord,
} from '../types/memory';

export const DB_NAME = 'universal_browser_memory';
export const DB_VERSION = 1;

export interface UBMDatabaseSchema extends DBSchema {
  pages: {
    key: string;
    value: PageRecord;
    indexes: {
      'by-normalizedUrl': string;
      'by-domain': string;
      'by-starred': number; // boolean stored or indexed via 0/1? Wait: IDB allows boolean keys only in some browsers, so we can query or use index on lastVisitedAt
      'by-lastVisitedAt': number;
      'by-category': string;
    };
  };
  visits: {
    key: string;
    value: VisitRecord;
    indexes: {
      'by-pageId': string;
      'by-visitedAt': number;
    };
  };
  snapshots: {
    key: string;
    value: SnapshotRecord;
    indexes: {
      'by-pageId': string;
      'by-capturedAt': number;
      'by-contentHash': string;
    };
  };
  chunks: {
    key: string;
    value: ChunkRecord;
    indexes: {
      'by-pageId': string;
      'by-snapshotId': string;
      'by-contentHash': string;
      'by-modality': string;
    };
  };
  embeddings: {
    key: string;
    value: EmbeddingRecord;
    indexes: {
      'by-chunkId': string;
      'by-pageId': string;
      'by-modality': string;
    };
  };
  media: {
    key: string;
    value: MediaRecord;
    indexes: {
      'by-pageId': string;
      'by-snapshotId': string;
      'by-modality': string;
    };
  };
  media_segments: {
    key: string;
    value: MediaSegmentRecord;
    indexes: {
      'by-mediaId': string;
      'by-pageId': string;
    };
  };
  entities: {
    key: string;
    value: EntityRecord;
    indexes: {
      'by-normalizedName': string;
      'by-type': string;
    };
  };
  relationships: {
    key: string;
    value: RelationshipRecord;
    indexes: {
      'by-sourcePageId': string;
      'by-entityId': string;
    };
  };
  model_cache: {
    key: string;
    value: ModelCacheRecord;
  };
  settings: {
    key: string;
    value: SettingsRecord;
  };
}

let dbPromise: Promise<IDBPDatabase<UBMDatabaseSchema>> | null = null;

export async function getDB(): Promise<IDBPDatabase<UBMDatabaseSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<UBMDatabaseSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('pages')) {
          const pages = db.createObjectStore('pages', { keyPath: 'id' });
          pages.createIndex('by-normalizedUrl', 'normalizedUrl', { unique: true });
          pages.createIndex('by-domain', 'domain');
          pages.createIndex('by-lastVisitedAt', 'lastVisitedAt');
          pages.createIndex('by-category', 'category');
        }

        if (!db.objectStoreNames.contains('visits')) {
          const visits = db.createObjectStore('visits', { keyPath: 'id' });
          visits.createIndex('by-pageId', 'pageId');
          visits.createIndex('by-visitedAt', 'visitedAt');
        }

        if (!db.objectStoreNames.contains('snapshots')) {
          const snapshots = db.createObjectStore('snapshots', { keyPath: 'id' });
          snapshots.createIndex('by-pageId', 'pageId');
          snapshots.createIndex('by-capturedAt', 'capturedAt');
          snapshots.createIndex('by-contentHash', 'contentHash');
        }

        if (!db.objectStoreNames.contains('chunks')) {
          const chunks = db.createObjectStore('chunks', { keyPath: 'id' });
          chunks.createIndex('by-pageId', 'pageId');
          chunks.createIndex('by-snapshotId', 'snapshotId');
          chunks.createIndex('by-contentHash', 'contentHash');
          chunks.createIndex('by-modality', 'modality');
        }

        if (!db.objectStoreNames.contains('embeddings')) {
          const embeddings = db.createObjectStore('embeddings', { keyPath: 'id' });
          embeddings.createIndex('by-chunkId', 'chunkId');
          embeddings.createIndex('by-pageId', 'pageId');
          embeddings.createIndex('by-modality', 'modality');
        }

        if (!db.objectStoreNames.contains('media')) {
          const media = db.createObjectStore('media', { keyPath: 'id' });
          media.createIndex('by-pageId', 'pageId');
          media.createIndex('by-snapshotId', 'snapshotId');
          media.createIndex('by-modality', 'modality');
        }

        if (!db.objectStoreNames.contains('media_segments')) {
          const segments = db.createObjectStore('media_segments', { keyPath: 'id' });
          segments.createIndex('by-mediaId', 'mediaId');
          segments.createIndex('by-pageId', 'pageId');
        }

        if (!db.objectStoreNames.contains('entities')) {
          const entities = db.createObjectStore('entities', { keyPath: 'id' });
          entities.createIndex('by-normalizedName', 'normalizedName', { unique: true });
          entities.createIndex('by-type', 'type');
        }

        if (!db.objectStoreNames.contains('relationships')) {
          const rels = db.createObjectStore('relationships', { keyPath: 'id' });
          rels.createIndex('by-sourcePageId', 'sourcePageId');
          rels.createIndex('by-entityId', 'entityId');
        }

        if (!db.objectStoreNames.contains('model_cache')) {
          db.createObjectStore('model_cache', { keyPath: 'modelId' });
        }

        if (!db.objectStoreNames.contains('settings')) {
          const settingsStore = db.createObjectStore('settings', { keyPath: 'id' });
          settingsStore.put(DEFAULT_SETTINGS);
        }
      },
    });
  }
  return dbPromise;
}

export async function resetDBConnection(): Promise<void> {
  if (dbPromise) {
    const db = await dbPromise;
    db.close();
    dbPromise = null;
  }
}

