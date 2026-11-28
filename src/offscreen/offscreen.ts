import {
  embedText,
  getEmbeddingStatus,
  loadEmbeddingModel,
  unloadEmbeddingModel,
} from '../ai/embeddingEngine';

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.target !== 'offscreen') return false;

  (async () => {
    try {
      switch (message.type) {
        case 'EMBED_TEXT': {
          const result = await embedText(message.text, {
            modelId: message.modelId,
            preferWebGPU: message.preferWebGPU,
            allowModelLoad: message.allowModelLoad,
          });
          sendResponse({ ok: true, ...result });
          break;
        }
        case 'LOAD_MODEL': {
          const res = await loadEmbeddingModel(message.modelId, message.preferWebGPU);
          sendResponse({ ok: true, ...res });
          break;
        }
        case 'UNLOAD_MODEL': {
          await unloadEmbeddingModel();
          sendResponse({ ok: true });
          break;
        }
        case 'MODEL_STATUS': {
          sendResponse({ ok: true, ...getEmbeddingStatus() });
          break;
        }
        default:
          sendResponse({ ok: false, error: 'Unknown offscreen action' });
      }
    } catch (err) {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : 'Offscreen error',
      });
    }
  })();

  return true;
});

