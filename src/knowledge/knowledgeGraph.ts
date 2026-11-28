import { getDB } from '../db/database';
import { hybridSearch } from '../retrieval/hybridSearch';
import type {
  EntityRecord,
  ExtractedPagePayload,
  KnowledgeGraphData,
  KnowledgeGraphEdge,
  KnowledgeGraphNode,
  PageRecord,
  ResearchSession,
} from '../types/memory';

const KNOWN_TECH_TERMS = [
  'CUDA', 'WebGPU', 'ONNX', 'Transformers', 'Ollama', 'LLM', 'RAG',
  'IndexedDB', 'OPFS', 'React', 'TypeScript', 'Python', 'PyTorch',
  'KV Cache', 'Attention', 'Quantization', 'BM25', 'Embeddings',
  'Diffusion', 'Reinforcement Learning', 'OLED', 'GPU',
];

/**
 * Automatically extracts entities (technologies, concepts, keywords) from page payload
 * so every captured page enriches the local knowledge graph.
 */
export function extractEntitiesFromPayload(
  payload: ExtractedPagePayload
): Array<{ name: string; type: EntityRecord['type'] }> {
  const results = new Map<string, { name: string; type: EntityRecord['type'] }>();

  for (const ent of payload.entities) {
    const key = ent.name.trim().toLowerCase();
    if (key) results.set(key, { name: ent.name.trim(), type: ent.type });
  }

  for (const kw of payload.metadata.keywords || []) {
    const clean = kw.trim();
    if (clean.length >= 2 && clean.length <= 40) {
      results.set(clean.toLowerCase(), { name: clean, type: 'concept' });
    }
  }

  const corpus = `${payload.title} ${payload.textContent.slice(0, 4000)}`;
  for (const term of KNOWN_TECH_TERMS) {
    const regex = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (regex.test(corpus)) {
      results.set(term.toLowerCase(), { name: term, type: 'technology' });
    }
  }

  if (payload.metadata.author) {
    const author = payload.metadata.author.trim();
    if (author.length > 1 && author.length <= 60) {
      results.set(author.toLowerCase(), { name: author, type: 'person' });
    }
  }

  return Array.from(results.values()).slice(0, 20);
}

export async function getKnowledgeGraphData(): Promise<KnowledgeGraphData> {
  const db = await getDB();
  const [pages, entities, relationships] = await Promise.all([
    db.getAll('pages'),
    db.getAll('entities'),
    db.getAll('relationships'),
  ]);

  const pageMap = new Map(pages.map((p) => [p.id, p]));
  const entityMap = new Map(entities.map((e) => [e.id, e]));

  const degreeMap = new Map<string, number>();
  const edges: KnowledgeGraphEdge[] = [];

  for (const rel of relationships) {
    if (!pageMap.has(rel.sourcePageId) || !entityMap.has(rel.entityId)) continue;
    edges.push({
      id: rel.id,
      source: rel.sourcePageId,
      target: rel.entityId,
      relationType: rel.relationType,
      weight: rel.weight,
    });
    degreeMap.set(rel.sourcePageId, (degreeMap.get(rel.sourcePageId) || 0) + 1);
    degreeMap.set(rel.entityId, (degreeMap.get(rel.entityId) || 0) + 1);
  }

  const nodes: KnowledgeGraphNode[] = [];
  for (const p of pages) {
    nodes.push({
      id: p.id,
      label: p.title,
      kind: 'page',
      category: p.category,
      url: p.url,
      degree: degreeMap.get(p.id) || 0,
    });
  }
  for (const e of entities) {
    const deg = degreeMap.get(e.id) || 0;
    if (deg > 0) {
      nodes.push({
        id: e.id,
        label: e.name,
        kind: 'entity',
        entityType: e.type,
        degree: deg,
      });
    }
  }

  return { nodes, edges };
}

/**
 * Groups chronologically adjacent browsing activity into Research Sessions.
 */
export async function detectResearchSessions(gapMinutes = 45): Promise<ResearchSession[]> {
  const db = await getDB();
  const [pages, relationships, entities] = await Promise.all([
    db.getAll('pages'),
    db.getAll('relationships'),
    db.getAll('entities'),
  ]);

  if (pages.length === 0) return [];

  const entityMap = new Map(entities.map((e) => [e.id, e]));
  const pageEntities = new Map<string, string[]>();
  for (const rel of relationships) {
    const ent = entityMap.get(rel.entityId);
    if (!ent) continue;
    const list = pageEntities.get(rel.sourcePageId) || [];
    list.push(ent.name);
    pageEntities.set(rel.sourcePageId, list);
  }

  const sorted = [...pages].sort((a, b) => a.lastVisitedAt - b.lastVisitedAt);
  const gapMs = gapMinutes * 60 * 1000;
  const groups: PageRecord[][] = [];
  let current: PageRecord[] = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].lastVisitedAt - sorted[i - 1].lastVisitedAt <= gapMs) {
      current.push(sorted[i]);
    } else {
      groups.push(current);
      current = [sorted[i]];
    }
  }
  groups.push(current);

  const sessions: ResearchSession[] = groups.map((group, idx) => {
    const topicCounts = new Map<string, number>();
    for (const p of group) {
      for (const t of pageEntities.get(p.id) || []) {
        topicCounts.set(t, (topicCounts.get(t) || 0) + 1);
      }
    }
    const topTopics = Array.from(topicCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([name]) => name);

    const title =
      topTopics.length > 0
        ? `${topTopics.slice(0, 2).join(' & ')} Research`
        : group[0].title.slice(0, 48);

    return {
      id: `session_${idx}_${group[0].lastVisitedAt}`,
      title,
      startedAt: group[0].lastVisitedAt,
      endedAt: group[group.length - 1].lastVisitedAt,
      pages: [...group].reverse(),
      topTopics,
    };
  });

  return sessions.reverse();
}

/**
 * Recommends previously encountered pages relevant to the currently viewed page.
 */
export async function getRecommendationsForPage(
  queryText: string,
  queryVector: number[],
  excludeUrl?: string,
  limit = 4
): Promise<PageRecord[]> {
  const hits = await hybridSearch(queryText, queryVector, { limit: limit + 3 });
  const results: PageRecord[] = [];
  for (const h of hits) {
    if (excludeUrl && h.page.url === excludeUrl) continue;
    results.push(h.page);
    if (results.length >= limit) break;
  }
  return results;
}
