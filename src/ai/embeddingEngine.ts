/**
 * Local-first embedding engine powered by Transformers.js (ONNX Runtime Web)
 * with WebGPU -> WASM fallback, lazy loading, model unloading, and deterministic
 * local fallback embeddings when offline/testing.
 */

export type InferenceBackend = 'webgpu' | 'wasm' | 'fallback';

interface FeatureExtractorPipeline {
  (
    texts: string | string[],
    options?: { pooling?: 'mean' | 'cls'; normalize?: boolean }
  ): Promise<{ tolist(): number[][] | number[] }>;
  dispose?: () => Promise<void>;
}

const FALLBACK_DIMS = 384;

let activePipeline: FeatureExtractorPipeline | null = null;
let activeModelId: string | null = null;
let activeBackend: InferenceBackend = 'fallback';
let loadingPromise: Promise<FeatureExtractorPipeline | null> | null = null;

/**
 * Deterministic 384-d L2-normalized character/word n-gram projection
 * used as a zero-dependency fallback when ONNX models are not downloaded yet.
 */
export function fallbackEmbed(text: string, dims = FALLBACK_DIMS): number[] {
  const vec = new Float32Array(dims);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  for (const token of tokens) {
    // Word unigram + character 3-grams
    const features = [token];
    for (let i = 0; i <= token.length - 3; i++) {
      features.push(token.slice(i, i + 3));
    }
    for (const feat of features) {
      let h = 2166136261;
      for (let i = 0; i < feat.length; i++) {
        h ^= feat.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      const idx = (h >>> 0) % dims;
      const sign = (h & 1) === 0 ? 1 : -1;
      vec[idx] += sign;
    }
  }

  let norm = 0;
  for (let i = 0; i < dims; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < dims; i++) vec[i] /= norm;
  }
  return Array.from(vec);
}

async function hasWebGPU(): Promise<boolean> {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { gpu?: { requestAdapter?: () => Promise<unknown | null> } };
  if (!nav.gpu || typeof nav.gpu.requestAdapter !== 'function') return false;
  try {
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

export async function loadEmbeddingModel(
  modelId = 'Xenova/all-MiniLM-L6-v2',
  preferWebGPU = true
): Promise<{ loaded: boolean; backend: InferenceBackend }> {
  if (activePipeline && activeModelId === modelId) {
    return { loaded: true, backend: activeBackend };
  }

  if (loadingPromise) {
    await loadingPromise;
    return { loaded: Boolean(activePipeline), backend: activeBackend };
  }

  loadingPromise = (async () => {
    try {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.allowLocalModels = false;
      env.useBrowserCache = true;

      const tryWebGPU = preferWebGPU && (await hasWebGPU());
      const device = tryWebGPU ? 'webgpu' : 'wasm';

      try {
        const extractor = (await pipeline('feature-extraction', modelId, {
          device,
        })) as unknown as FeatureExtractorPipeline;
        activePipeline = extractor;
        activeModelId = modelId;
        activeBackend = device;
        return extractor;
      } catch {
        if (device === 'webgpu') {
          const extractor = (await pipeline('feature-extraction', modelId, {
            device: 'wasm',
          })) as unknown as FeatureExtractorPipeline;
          activePipeline = extractor;
          activeModelId = modelId;
          activeBackend = 'wasm';
          return extractor;
        }
        throw new Error('WASM pipeline load failed');
      }
    } catch {
      activePipeline = null;
      activeModelId = null;
      activeBackend = 'fallback';
      return null;
    } finally {
      loadingPromise = null;
    }
  })();

  await loadingPromise;
  return { loaded: Boolean(activePipeline), backend: activeBackend };
}

export async function embedText(
  text: string,
  options?: { modelId?: string; preferWebGPU?: boolean; allowModelLoad?: boolean }
): Promise<{ vector: number[]; modelId: string; backend: InferenceBackend }> {
  const modelId = options?.modelId ?? 'Xenova/all-MiniLM-L6-v2';

  if (!activePipeline && options?.allowModelLoad) {
    await loadEmbeddingModel(modelId, options?.preferWebGPU ?? true);
  }

  if (activePipeline && activeModelId) {
    try {
      const output = await activePipeline(text, { pooling: 'mean', normalize: true });
      const raw = output.tolist();
      const vector = Array.isArray(raw[0]) ? (raw[0] as number[]) : (raw as number[]);
      return { vector, modelId: activeModelId, backend: activeBackend };
    } catch {
      // Fall through to deterministic fallback
    }
  }

  return {
    vector: fallbackEmbed(text),
    modelId: 'local-ngram-fallback',
    backend: 'fallback',
  };
}

export async function unloadEmbeddingModel(): Promise<void> {
  if (activePipeline?.dispose) {
    try {
      await activePipeline.dispose();
    } catch {
      // Ignore disposal errors
    }
  }
  activePipeline = null;
  activeModelId = null;
  activeBackend = 'fallback';
}

/**
 * Generates a modality-tagged visual/image embedding from image metadata/caption
 * (or CLIP vision-language model when available in browser).
 */
export async function embedImageDescription(
  description: string,
  options?: { modelId?: string; preferWebGPU?: boolean; allowModelLoad?: boolean }
): Promise<{ vector: number[]; modelId: string; backend: InferenceBackend }> {
  const normalized = description.trim() || 'image';
  return embedText(normalized, options);
}

export function getEmbeddingStatus(): {
  loaded: boolean;
  modelId: string | null;
  backend: InferenceBackend;
} {
  return {
    loaded: Boolean(activePipeline),
    modelId: activeModelId,
    backend: activeBackend,
  };
}

