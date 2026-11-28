import { getDB } from './database';
import { deleteOpfsFile, readOpfsText, writeOpfsText } from './opfs';
import { chunkText } from '../capture/chunker';
import { extractEntitiesFromPayload } from '../knowledge/knowledgeGraph';
import {
  DEFAULT_SETTINGS,
  type ChunkRecord,
  type EmbeddingRecord,
  type ExtractedPagePayload,
  type MediaRecord,
  type MediaSegmentRecord,
  type PageRecord,
  type RelationshipRecord,
  type SettingsRecord,
  type SnapshotRecord,
  type StorageStats,
  type VisitRecord,
} from '../types/memory';
import { createId, estimateBytes, extractDomain, hashString, normalizeUrl } from '../utils/hash';

const OPFS_HTML_THRESHOLD_BYTES = 50_000;

export async function getSettings(): Promise<SettingsRecord> {
  const db = await getDB();
  const stored = await db.get('settings', 'user_settings');
  return stored ? { ...DEFAULT_SETTINGS, ...stored } : { ...DEFAULT_SETTINGS };
}

export async function saveSettings(partial: Partial<SettingsRecord>): Promise<SettingsRecord> {
  const db = await getDB();
  const current = await getSettings();
  const updated: SettingsRecord = {
    ...current,
    ...partial,
    id: 'user_settings',
  };
  await db.put('settings', updated);
  return updated;
}

export interface SaveCaptureResult {
  page: PageRecord;
  snapshot: SnapshotRecord;
  chunks: ChunkRecord[];
  isNewPage: boolean;
  contentChanged: boolean;
}

export async function savePageCapture(
  payload: ExtractedPagePayload,
  embedder: (text: string) => Promise<{ vector: number[]; modelId: string }>
): Promise<SaveCaptureResult> {
  const db = await getDB();
  const settings = await getSettings();
  const now = payload.capturedAt || Date.now();
  const normalizedUrl = normalizeUrl(payload.url);
  const domain = extractDomain(payload.url);
  const contentHash = hashString(payload.textContent || payload.title);

  const existingPage = await db.getFromIndex('pages', 'by-normalizedUrl', normalizedUrl);
  const isNewPage = !existingPage;
  const contentChanged = !existingPage || existingPage.latestContentHash !== contentHash;

  const pageId = existingPage?.id || `page_${hashString(normalizedUrl)}`;

  // Record visit
  const visit: VisitRecord = {
    id: createId('visit'),
    pageId,
    url: payload.url,
    visitedAt: now,
  };
  await db.put('visits', visit);

  let snapshot: SnapshotRecord;
  const createdChunks: ChunkRecord[] = [];

  if (contentChanged) {
    const snapshotId = createId('snap');
    let opfsKey: string | undefined;
    let inlineHtml = payload.sanitizedHtml;

    if (inlineHtml && inlineHtml.length * 2 > OPFS_HTML_THRESHOLD_BYTES) {
      const savedKey = await writeOpfsText(snapshotId, inlineHtml);
      if (savedKey) {
        opfsKey = savedKey;
        inlineHtml = undefined;
      }
    }

    const snapSize =
      estimateBytes(payload.textContent) +
      estimateBytes(inlineHtml || '') +
      estimateBytes(payload.headings);

    snapshot = {
      id: snapshotId,
      pageId,
      contentHash,
      title: payload.title,
      textContent: payload.textContent,
      sanitizedHtml: inlineHtml,
      opfsKey,
      headings: payload.headings,
      capturedAt: now,
      sizeBytes: snapSize,
      protected: existingPage?.starred ?? false,
    };
    await db.put('snapshots', snapshot);

    // Chunk and embed text
    const textChunks = chunkText(payload.textContent, settings.chunkSize, settings.chunkOverlap);
    for (const tc of textChunks) {
      const chunkId = createId('chunk');
      const chunkRecord: ChunkRecord = {
        id: chunkId,
        pageId,
        snapshotId,
        modality: 'text',
        chunkIndex: tc.index,
        text: tc.text,
        contentHash: tc.contentHash,
        tokenEstimate: tc.tokenEstimate,
        createdAt: now,
      };
      await db.put('chunks', chunkRecord);
      createdChunks.push(chunkRecord);

      const emb = await embedder(tc.text);
      const embRecord: EmbeddingRecord = {
        id: createId('emb'),
        chunkId,
        pageId,
        modality: 'text',
        modelId: emb.modelId,
        dimensions: emb.vector.length,
        vector: emb.vector,
        createdAt: now,
      };
      await db.put('embeddings', embRecord);
    }

    // Store media & media segments (and index captions/transcripts as searchable chunks)
    for (const m of payload.media) {
      const mediaId = createId('media');
      const mediaRecord: MediaRecord = {
        id: mediaId,
        pageId,
        snapshotId,
        modality: m.modality,
        srcUrl: m.srcUrl,
        altText: m.altText,
        title: m.title,
        caption: m.caption,
        transcript: m.transcript,
        width: m.width,
        height: m.height,
        durationSec: m.durationSec,
        createdAt: now,
      };
      await db.put('media', mediaRecord);

      if (m.segments) {
        for (const seg of m.segments) {
          const segRecord: MediaSegmentRecord = {
            id: createId('mseg'),
            mediaId,
            pageId,
            startSec: seg.startSec,
            endSec: seg.endSec,
            transcriptText: seg.transcriptText,
            createdAt: now,
          };
          await db.put('media_segments', segRecord);
        }
      }

      const mediaDesc = [m.title, m.altText, m.caption].filter(Boolean).join(' — ').trim();
      if (mediaDesc.length > 10) {
        const chunkId = createId('chunk');
        const mChunk: ChunkRecord = {
          id: chunkId,
          pageId,
          snapshotId,
          modality: m.modality,
          chunkIndex: createdChunks.length,
          text: mediaDesc,
          contentHash: hashString(mediaDesc),
          tokenEstimate: Math.ceil(mediaDesc.length / 4),
          createdAt: now,
        };
        await db.put('chunks', mChunk);
        createdChunks.push(mChunk);

        const emb = await embedder(mediaDesc);
        await db.put('embeddings', {
          id: createId('emb'),
          chunkId,
          pageId,
          modality: m.modality,
          modelId: emb.modelId,
          dimensions: emb.vector.length,
          vector: emb.vector,
          createdAt: now,
        });
      }
    }

    // Entities & relationships (auto-extracted + site adapter entities)
    const extractedEntities = extractEntitiesFromPayload(payload);
    for (const ent of extractedEntities) {
      const normName = ent.name.trim().toLowerCase();
      if (!normName) continue;
      let existingEnt = await db.getFromIndex('entities', 'by-normalizedName', normName);
      if (!existingEnt) {
        existingEnt = {
          id: `ent_${hashString(normName)}`,
          name: ent.name.trim(),
          type: ent.type,
          normalizedName: normName,
          createdAt: now,
        };
        await db.put('entities', existingEnt);
      }
      const rel: RelationshipRecord = {
        id: `rel_${pageId}_${existingEnt.id}`,
        sourcePageId: pageId,
        entityId: existingEnt.id,
        relationType: 'mentions',
        weight: 1,
        createdAt: now,
      };
      await db.put('relationships', rel);
    }
  } else {
    const existingSnaps = await db.getAllFromIndex('snapshots', 'by-pageId', pageId);
    existingSnaps.sort((a, b) => b.capturedAt - a.capturedAt);
    snapshot = existingSnaps[0];
  }

  const pageSize =
    estimateBytes(payload.metadata) +
    (contentChanged ? snapshot.sizeBytes : existingPage?.sizeBytes || 0);

  const page: PageRecord = {
    id: pageId,
    url: payload.url,
    normalizedUrl,
    domain,
    title: payload.title,
    category: payload.category,
    starred: existingPage?.starred ?? false,
    starredAt: existingPage?.starredAt,
    faviconUrl: payload.faviconUrl || existingPage?.faviconUrl,
    metadata: { ...existingPage?.metadata, ...payload.metadata },
    latestContentHash: contentHash,
    createdAt: existingPage?.createdAt ?? now,
    updatedAt: contentChanged ? now : (existingPage?.updatedAt ?? now),
    lastVisitedAt: now,
    visitCount: (existingPage?.visitCount ?? 0) + 1,
    sizeBytes: pageSize,
  };

  await db.put('pages', page);

  return {
    page,
    snapshot,
    chunks: createdChunks,
    isNewPage,
    contentChanged,
  };
}

export async function setPageStarred(pageId: string, starred: boolean): Promise<PageRecord | null> {
  const db = await getDB();
  const page = await db.get('pages', pageId);
  if (!page) return null;

  const updated: PageRecord = {
    ...page,
    starred,
    starredAt: starred ? Date.now() : undefined,
  };
  await db.put('pages', updated);

  // Protect or unprotect associated snapshots
  const snapshots = await db.getAllFromIndex('snapshots', 'by-pageId', pageId);
  for (const snap of snapshots) {
    if (snap.protected !== starred) {
      await db.put('snapshots', { ...snap, protected: starred });
    }
  }

  return updated;
}

export async function getAllPages(options?: { starredOnly?: boolean; limit?: number }): Promise<PageRecord[]> {
  const db = await getDB();
  let pages = await db.getAll('pages');
  if (options?.starredOnly) {
    pages = pages.filter((p) => p.starred);
  }
  pages.sort((a, b) => b.lastVisitedAt - a.lastVisitedAt);
  if (options?.limit && options.limit > 0) {
    pages = pages.slice(0, options.limit);
  }
  return pages;
}

export async function getPageById(pageId: string): Promise<PageRecord | undefined> {
  const db = await getDB();
  return db.get('pages', pageId);
}

export async function getPageByUrl(url: string): Promise<PageRecord | undefined> {
  const db = await getDB();
  return db.getFromIndex('pages', 'by-normalizedUrl', normalizeUrl(url));
}

export async function getSnapshotsForPage(pageId: string): Promise<SnapshotRecord[]> {
  const db = await getDB();
  const snaps = await db.getAllFromIndex('snapshots', 'by-pageId', pageId);
  return snaps.sort((a, b) => b.capturedAt - a.capturedAt);
}

export async function getSnapshotHtml(snapshot: SnapshotRecord): Promise<string | undefined> {
  if (snapshot.sanitizedHtml) return snapshot.sanitizedHtml;
  if (snapshot.opfsKey) return readOpfsText(snapshot.opfsKey);
  return undefined;
}

export async function getRecentVisits(limit = 50): Promise<VisitRecord[]> {
  const db = await getDB();
  const visits = await db.getAll('visits');
  visits.sort((a, b) => b.visitedAt - a.visitedAt);
  return visits.slice(0, limit);
}

export async function deletePage(pageId: string): Promise<void> {
  const db = await getDB();
  const snapshots = await db.getAllFromIndex('snapshots', 'by-pageId', pageId);
  for (const snap of snapshots) {
    if (snap.opfsKey) {
      await deleteOpfsFile(snap.opfsKey);
    }
  }

  const storesWithPageIndex = [
    'visits',
    'snapshots',
    'chunks',
    'embeddings',
    'media',
    'media_segments',
  ] as const;

  for (const storeName of storesWithPageIndex) {
    const keys = await db.getAllKeysFromIndex(storeName, 'by-pageId', pageId);
    for (const k of keys) {
      await db.delete(storeName, k);
    }
  }

  const relKeys = await db.getAllKeysFromIndex('relationships', 'by-sourcePageId', pageId);
  for (const k of relKeys) {
    await db.delete('relationships', k);
  }

  await db.delete('pages', pageId);
}

export async function getStorageStats(): Promise<StorageStats> {
  const db = await getDB();
  const settings = await getSettings();
  const [pages, snapshots, chunks, embeddings, media] = await Promise.all([
    db.getAll('pages'),
    db.getAll('snapshots'),
    db.getAll('chunks'),
    db.getAll('embeddings'),
    db.getAll('media'),
  ]);

  let totalBytes = 0;
  for (const s of snapshots) totalBytes += s.sizeBytes || estimateBytes(s.textContent);
  for (const c of chunks) totalBytes += estimateBytes(c.text);
  for (const e of embeddings) totalBytes += e.dimensions * 4;

  const maxBytes = settings.maxStorageMB * 1024 * 1024;
  const usagePercent = maxBytes > 0 ? Math.min(100, (totalBytes / maxBytes) * 100) : 0;

  return {
    totalBytes,
    maxBytes,
    usagePercent,
    pageCount: pages.length,
    starredPageCount: pages.filter((p) => p.starred).length,
    snapshotCount: snapshots.length,
    chunkCount: chunks.length,
    embeddingCount: embeddings.length,
    mediaCount: media.length,
  };
}

export async function exportAllData(): Promise<string> {
  const db = await getDB();
  const [pages, visits, snapshots, chunks, media, entities, relationships, settings] =
    await Promise.all([
      db.getAll('pages'),
      db.getAll('visits'),
      db.getAll('snapshots'),
      db.getAll('chunks'),
      db.getAll('media'),
      db.getAll('entities'),
      db.getAll('relationships'),
      getSettings(),
    ]);

  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      version: 1,
      pages,
      visits,
      snapshots,
      chunks,
      media,
      entities,
      relationships,
      settings,
    },
    null,
    2
  );
}
