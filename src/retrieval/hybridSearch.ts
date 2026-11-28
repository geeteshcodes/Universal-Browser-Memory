import { getDB } from '../db/database';
import { getSettings } from '../db/memoryRepository';
import { scoreBM25 } from './bm25';
import { cosineSimilarity } from './vectorIndex';
import type { ChunkRecord, PageRecord, SearchFilters, SearchHit } from '../types/memory';

export async function hybridSearch(
  query: string,
  queryVector: number[],
  filters: SearchFilters = {}
): Promise<SearchHit[]> {
  const db = await getDB();
  const settings = await getSettings();
  const limit = filters.limit ?? 15;
  const alpha = settings.hybridAlpha; // e.g., 0.65 vector, 0.35 BM25

  const [allPages, allChunks, allEmbeddings, allMedia, allSegments] = await Promise.all([
    db.getAll('pages'),
    db.getAll('chunks'),
    db.getAll('embeddings'),
    db.getAll('media'),
    db.getAll('media_segments'),
  ]);

  const pageMap = new Map<string, PageRecord>();
  for (const p of allPages) {
    if (filters.starredOnly && !p.starred) continue;
    if (filters.domain && !p.domain.includes(filters.domain.toLowerCase())) continue;
    if (filters.category && p.category !== filters.category) continue;
    if (filters.afterTimestamp && p.lastVisitedAt < filters.afterTimestamp) continue;
    if (filters.beforeTimestamp && p.lastVisitedAt > filters.beforeTimestamp) continue;
    pageMap.set(p.id, p);
  }

  const candidateChunks: ChunkRecord[] = [];
  for (const c of allChunks) {
    if (!pageMap.has(c.pageId)) continue;
    if (filters.modality && c.modality !== filters.modality) continue;
    candidateChunks.push(c);
  }

  if (candidateChunks.length === 0) return [];

  // Map chunkId -> embedding vector
  const embByChunkId = new Map<string, number[]>();
  for (const e of allEmbeddings) {
    embByChunkId.set(e.chunkId, e.vector);
  }

  // BM25 scoring (include page title in BM25 document text for title matching boost)
  const bm25Docs = candidateChunks.map((c) => {
    const page = pageMap.get(c.pageId)!;
    return {
      id: c.id,
      text: `${page.title} ${c.text}`,
    };
  });
  const rawBm25 = scoreBM25(query, bm25Docs);

  let maxBm25 = 0;
  for (const s of rawBm25.values()) {
    if (s > maxBm25) maxBm25 = s;
  }

  // Compute hybrid score per chunk
  const scoredChunks: Array<{
    chunk: ChunkRecord;
    page: PageRecord;
    score: number;
    vectorScore: number;
    bm25Score: number;
  }> = [];

  for (const chunk of candidateChunks) {
    const page = pageMap.get(chunk.pageId)!;
    const vec = embByChunkId.get(chunk.id);
    const vectorScore = vec ? Math.max(0, cosineSimilarity(queryVector, vec)) : 0;
    const normBm25 = maxBm25 > 0 ? (rawBm25.get(chunk.id) || 0) / maxBm25 : 0;

    const score = alpha * vectorScore + (1 - alpha) * normBm25;
    if (score > 0.01) {
      scoredChunks.push({
        chunk,
        page,
        score,
        vectorScore,
        bm25Score: normBm25,
      });
    }
  }

  scoredChunks.sort((a, b) => b.score - a.score);

  // Deduplicate by pageId (keep highest scoring chunk per page)
  const seenPages = new Set<string>();
  const hits: SearchHit[] = [];

  const queryTerms = query
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length > 2);

  for (const item of scoredChunks) {
    if (seenPages.has(item.page.id)) continue;
    seenPages.add(item.page.id);
    const pageMedia = allMedia.filter((m) => m.pageId === item.page.id);
    const pageSegments = allSegments
      .filter((s) => s.pageId === item.page.id)
      .map((s) => {
        const text = (s.transcriptText || s.frameDescription || '').toLowerCase();
        const matches = queryTerms.reduce((acc, term) => acc + (text.includes(term) ? 1 : 0), 0);
        return { seg: s, matches };
      })
      .filter((x) => x.matches > 0 || queryTerms.length === 0)
      .sort((a, b) => b.matches - a.matches || a.seg.startSec - b.seg.startSec)
      .slice(0, 5)
      .map((x) => x.seg);

    hits.push({
      page: item.page,
      chunk: item.chunk,
      score: item.score,
      vectorScore: item.vectorScore,
      bm25Score: item.bm25Score,
      matchedMedia: pageMedia.length > 0 ? pageMedia : undefined,
      matchedSegments: pageSegments.length > 0 ? pageSegments : undefined,
    });
    if (hits.length >= limit) break;
  }

  return hits;
}

