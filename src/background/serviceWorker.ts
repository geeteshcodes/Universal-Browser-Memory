import { fallbackEmbed } from '../ai/embeddingEngine';
import { runConversationalRag } from '../ai/ragPipeline';
import {
  detectResearchSessions,
  getKnowledgeGraphData,
  getRecommendationsForPage,
} from '../knowledge/knowledgeGraph';
import {
  getPageByUrl,
  getSettings,
  getSnapshotsForPage,
  savePageCapture,
  setPageStarred,
} from '../db/memoryRepository';
import { shouldIndexUrl } from '../privacy/privacyFilter';
import { hybridSearch } from '../retrieval/hybridSearch';
import { diffSnapshots } from '../storage/snapshotDiff';
import { runStorageCleanup } from '../storage/storageManager';
import type { ExtractedPagePayload, SearchFilters } from '../types/memory';

let isIndexing = false;
let lastIndexedTitle = '';

async function setIndexingState(active: boolean, title = ''): Promise<void> {
  isIndexing = active;
  if (title) lastIndexedTitle = title;
  try {
    if (active) {
      await chrome.action.setBadgeText({ text: 'IDX' });
      await chrome.action.setBadgeBackgroundColor({ color: '#2563eb' });
    } else {
      await chrome.action.setBadgeText({ text: '' });
    }
  } catch {
    // Ignore badge errors in non-UI contexts
  }
}

async function ensureOffscreenDocument(): Promise<boolean> {
  try {
    if (typeof chrome.offscreen === 'undefined') return false;
    const hasDoc = await chrome.offscreen.hasDocument();
    if (hasDoc) return true;
    await chrome.offscreen.createDocument({
      url: chrome.runtime.getURL('src/offscreen/offscreen.html'),
      reasons: [chrome.offscreen.Reason.WORKERS],
      justification: 'Run local Transformers.js / ONNX Runtime Web embeddings',
    });
    return true;
  } catch {
    return false;
  }
}

async function embedViaOffscreen(
  text: string,
  allowModelLoad = false
): Promise<{ vector: number[]; modelId: string }> {
  const settings = await getSettings();
  const offscreenReady = await ensureOffscreenDocument();
  if (offscreenReady) {
    try {
      const response = await chrome.runtime.sendMessage({
        target: 'offscreen',
        type: 'EMBED_TEXT',
        text,
        modelId: settings.embeddingModel,
        preferWebGPU: settings.preferWebGPU,
        allowModelLoad,
      });
      if (response?.ok && Array.isArray(response.vector)) {
        return { vector: response.vector, modelId: response.modelId };
      }
    } catch {
      // Fall through to deterministic local fallback
    }
  }
  return {
    vector: fallbackEmbed(text),
    modelId: 'local-ngram-fallback',
  };
}

async function handlePageCapture(
  payload: ExtractedPagePayload,
  force = false
): Promise<{ saved: boolean; pageId?: string; reason?: string }> {
  const settings = await getSettings();
  if (!force) {
    const check = shouldIndexUrl(payload.url, settings);
    if (!check.allowed) {
      return { saved: false, reason: check.reason };
    }
  }

  await setIndexingState(true, payload.title);
  try {
    const res = await savePageCapture(payload, (text) => embedViaOffscreen(text, false));
    return { saved: true, pageId: res.page.id };
  } finally {
    await setIndexingState(false);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create('ubm_storage_cleanup', { periodInMinutes: 60 });
  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  }
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'ubm_storage_cleanup') {
    void runStorageCleanup(false);
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.target === 'offscreen') return false;

  (async () => {
    try {
      switch (message?.type) {
        case 'PAGE_CAPTURED': {
          const result = await handlePageCapture(
            message.payload as ExtractedPagePayload,
            Boolean(message.force)
          );
          sendResponse({ ok: true, ...result });
          break;
        }

        case 'CAPTURE_ACTIVE_TAB': {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (!tab?.id || !tab.url) {
            sendResponse({ ok: false, error: 'No active tab found' });
            break;
          }
          const extracted = await chrome.tabs.sendMessage(tab.id, { type: 'EXTRACT_NOW' });
          if (!extracted?.ok || !extracted.payload) {
            sendResponse({ ok: false, error: 'Could not extract page content' });
            break;
          }
          const saveRes = await handlePageCapture(extracted.payload, true);
          if (message.star && saveRes.pageId) {
            await setPageStarred(saveRes.pageId, true);
          }
          const page = await getPageByUrl(tab.url);
          sendResponse({ ok: true, page, ...saveRes });
          break;
        }

        case 'SEARCH_MEMORY': {
          const query = String(message.query || '');
          const filters = (message.filters || {}) as SearchFilters;
          const { vector } = await embedViaOffscreen(query, false);
          const hits = await hybridSearch(query, vector, filters);
          sendResponse({ ok: true, hits });
          break;
        }

        case 'ASK_RAG': {
          const query = String(message.query || '');
          const filters = (message.filters || undefined) as SearchFilters | undefined;
          const { vector } = await embedViaOffscreen(query, false);
          const rag = await runConversationalRag(query, vector, filters);
          sendResponse({ ok: true, rag });
          break;
        }

        case 'STAR_PAGE': {
          const updated = await setPageStarred(message.pageId, Boolean(message.starred));
          sendResponse({ ok: true, page: updated });
          break;
        }

        case 'RUN_CLEANUP': {
          const report = await runStorageCleanup(Boolean(message.force));
          sendResponse({ ok: true, report });
          break;
        }

        case 'GET_INDEXING_STATE': {
          sendResponse({ ok: true, isIndexing, lastIndexedTitle });
          break;
        }

        case 'LOAD_EMBEDDING_MODEL': {
          const settings = await getSettings();
          const ready = await ensureOffscreenDocument();
          if (!ready) {
            sendResponse({ ok: false, error: 'Offscreen document unavailable' });
            break;
          }
          const res = await chrome.runtime.sendMessage({
            target: 'offscreen',
            type: 'LOAD_MODEL',
            modelId: settings.embeddingModel,
            preferWebGPU: settings.preferWebGPU,
          });
          sendResponse(res);
          break;
        }

        case 'UNLOAD_EMBEDDING_MODEL': {
          const ready = await ensureOffscreenDocument();
          if (ready) {
            await chrome.runtime.sendMessage({
              target: 'offscreen',
              type: 'UNLOAD_MODEL',
            });
          }
          sendResponse({ ok: true });
          break;
        }

        case 'GET_KNOWLEDGE_GRAPH': {
          const graph = await getKnowledgeGraphData();
          sendResponse({ ok: true, graph });
          break;
        }

        case 'GET_RESEARCH_SESSIONS': {
          const sessions = await detectResearchSessions(Number(message.gapMinutes) || 45);
          sendResponse({ ok: true, sessions });
          break;
        }

        case 'GET_RECOMMENDATIONS': {
          const text = String(message.queryText || '');
          const { vector } = await embedViaOffscreen(text, false);
          const recommendations = await getRecommendationsForPage(
            text,
            vector,
            message.excludeUrl ? String(message.excludeUrl) : undefined,
            Number(message.limit) || 4
          );
          sendResponse({ ok: true, recommendations });
          break;
        }

        case 'DIFF_SNAPSHOTS': {
          const snaps = await getSnapshotsForPage(String(message.pageId));
          const older = snaps.find((s) => s.id === message.olderSnapshotId);
          const newer = snaps.find((s) => s.id === message.newerSnapshotId);
          if (!older || !newer) {
            sendResponse({ ok: false, error: 'Snapshots not found' });
            break;
          }
          const diff = await diffSnapshots(older, newer, Boolean(message.includeAiSummary));
          sendResponse({ ok: true, diff });
          break;
        }

        default:
          sendResponse({ ok: false, error: 'Unknown message type' });
      }
    } catch (err) {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : 'Service worker error',
      });
    }
  })();

  return true;
});

