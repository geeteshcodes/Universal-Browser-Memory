# Universal Browser Memory

An on-device, multimodal AI-powered browser memory and personal web archive built as a **Chrome Manifest V3** extension.

Traditional browsers store history as a flat list of URLs, titles, and timestamps. **Universal Browser Memory** captures, chunks, embeds, and indexes the content you actually read, watch, and research—entirely on your local machine—so you can search and ask questions in natural language without relying on external AI APIs.

> **Core philosophy:** Never lose something useful just because you forgot where you found it.

---

## Key Features (Phases 1–6 Implemented)

- **Universal Webpage Capture & Site Adapters**
  - Extracts clean article text (`@mozilla/readability`), sanitized HTML (`DOMPurify`), headings, OpenGraph/meta tags, JSON-LD structured data, and labeled images.
  - Includes site-specific adapters for **YouTube** (descriptions & visible transcript segments), **GitHub** (READMEs & topics), **arXiv** (abstracts & authors), **Reddit** (posts & comments), and **Spotify / SoundCloud** (audio metadata).
- **Local-First Embeddings (WebGPU / WASM)**
  - Runs **Transformers.js** (`Xenova/all-MiniLM-L6-v2`) inside a dedicated MV3 Offscreen Document with automatic `WebGPU → WASM` fallback, lazy model loading/unloading, and a deterministic local n-gram fallback embedder when offline or uncached.
- **Hybrid Semantic + Keyword Search**
  - Combines **Cosine Similarity** vector search with **Okapi BM25** keyword scoring, weighted by `hybridAlpha` (default `0.65`), with filters for category, domain, starred status, modality, and time range.
- **Conversational RAG with Local Ollama**
  - Queries your local archive and synthesizes cited answers (`[1]`, `[2]`, …) using a local **Ollama** instance (`http://localhost:11434`).
  - Explicitly reports when information is not found in your archive rather than hallucinating, and falls back to grounded archive excerpts when Ollama is offline.
- **Permanent Starred Archive & Historical Snapshots**
  - Detects content changes on revisited pages and preserves versioned historical snapshots instead of overwriting.
  - Starred pages and their snapshots are marked `protected` and excluded from automatic cleanup.
- **Intelligent Storage & Retention Manager**
  - Monitors IndexedDB usage against configurable limits (`maxStorageMB`, `retentionDays`, `cleanupThresholdPercent`), automatically evicting expired or oldest unstarred pages via hourly `chrome.alarms` or on-demand cleanup.
  - Supports full JSON data export for backup and portability.
- **Privacy-First Controls**
  - Skips browser internal protocols (`chrome://`, `about:`, `devtools://`, etc.), sensitive auth/checkout paths, and user-configured excluded domains.
  - Displays an active `IDX` badge when indexing is in progress.

---

## Tech Stack

| Component | Technology |
| --- | --- |
| Extension Platform | Chrome Manifest V3 (`sidePanel`, `offscreen`, `alarms`, `storage`, `unlimitedStorage`) |
| UI Framework | React 19 + TypeScript |
| Styling | Tailwind CSS v4 |
| Content Extraction | `@mozilla/readability` + `DOMPurify` + Custom Site Adapters |
| Browser AI Inference | `@huggingface/transformers` (ONNX Runtime Web, WebGPU / WASM) |
| Local LLM Runtime | Ollama HTTP API (`http://localhost:11434`) |
| Metadata & Vector Store | IndexedDB (`idb`) |
| Large Snapshot Storage | Origin Private File System (OPFS) with IndexedDB fallback |
| Build & Testing | Vite 6 + Vitest + JSDOM + `fake-indexeddb` |

---

## Project Structure

```text
├── public/
│   ├── icons/                        # Extension icons (16, 48, 128)
│   └── manifest.json                 # Chrome Manifest V3 configuration
├── src/
│   ├── ai/
│   │   ├── embeddingEngine.ts        # Transformers.js (WebGPU/WASM) + deterministic fallback
│   │   ├── ollamaClient.ts           # Local Ollama /api/tags and /api/chat client
│   │   └── ragPipeline.ts            # Hybrid retrieval + grounded RAG with citations
│   ├── background/
│   │   └── serviceWorker.ts          # MV3 service worker, alarms, offscreen & message router
│   ├── capture/
│   │   ├── chunker.ts                # Sentence-aware overlapping text chunker
│   │   ├── readabilityExtractor.ts   # DOM, Readability, JSON-LD, and image extraction
│   │   └── siteAdapters.ts           # YouTube, GitHub, arXiv, Reddit, Spotify adapters
│   ├── content/
│   │   └── contentScript.ts          # Document-idle capture and on-demand extraction
│   ├── db/
│   │   ├── database.ts               # IndexedDB schema (11 object stores)
│   │   ├── memoryRepository.ts       # Page/snapshot/chunk CRUD, starring, stats & export
│   │   └── opfs.ts                   # OPFS binary/HTML storage helper
│   ├── offscreen/
│   │   ├── offscreen.html            # Offscreen host for ML inference
│   │   └── offscreen.ts              # Message handler for embedding load/run/unload
│   ├── privacy/
│   │   └── privacyFilter.ts          # Protocol, sensitive path, and domain exclusion filter
│   ├── retrieval/
│   │   ├── bm25.ts                   # Okapi BM25 keyword scorer
│   │   ├── hybridSearch.ts           # Weighted Vector + BM25 search & metadata filtering
│   │   └── vectorIndex.ts            # Cosine similarity computation
│   ├── storage/
│   │   └── storageManager.ts         # Retention & quota-based cleanup (preserves starred)
│   ├── types/
│   │   └── memory.ts                 # Shared TypeScript interfaces and default settings
│   ├── ui/
│   │   ├── components/               # SearchTab, AssistantTab, ArchiveTab, HistoryTab, SettingsTab
│   │   ├── popup/                    # Extension popup (index, star, quick search, open panel)
│   │   └── sidepanel/                # Full side panel workspace
│   └── utils/
│       └── hash.ts                   # URL normalization, fast hashing, byte estimation
├── vite.config.ts                    # Main extension & UI build
├── vite.config.content.ts            # Self-contained IIFE build for content.js
└── vitest.config.ts                  # Vitest + JSDOM test configuration
```

---

## IndexedDB Schema

The local database (`universal_browser_memory`) organizes data across 11 modular stores:

| Store | Purpose |
| --- | --- |
| `pages` | Normalized URL, domain, title, category, starred status, visit count, metadata |
| `visits` | Chronological visit timestamps linked to `pageId` |
| `snapshots` | Historical page text/HTML versions (with OPFS offloading for large HTML) |
| `chunks` | Deduplicated, overlapping text/media chunks |
| `embeddings` | Semantic vectors linked to chunks and pages |
| `media` | Extracted image, video, and audio metadata |
| `media_segments` | Video/audio transcript timestamps and segments |
| `entities` | Extracted people, technologies, and concepts |
| `relationships` | Page-to-entity connections |
| `model_cache` | Loaded model metadata and backend info |
| `settings` | Retention limits, excluded domains, chunking, and Ollama preferences |

---

## Getting Started

### Prerequisites

- **Node.js** 20+ and **npm**
- **Google Chrome** (or Chromium-based browser with Manifest V3 Side Panel support)
- *(Optional)* **Ollama** running locally for conversational RAG synthesis

### Install, Test, and Build

```bash
npm install
npm test
npm run build
```

- `npm test` runs the Vitest suite covering capture/privacy, IndexedDB persistence, snapshot versioning, hybrid search, storage cleanup, and RAG grounding.
- `npm run build` runs `tsc --noEmit`, builds the main bundle, and builds `dist/content.js`.

### Load in Chrome

1. Open `chrome://extensions/` in Chrome.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select the generated `dist/` folder.
4. Click the **Universal Browser Memory** toolbar icon to index/star the current tab, run a quick search, or open the **Memory Side Panel**.

---

## Using Local Ollama (Optional)

1. Install and start [Ollama](https://ollama.com/) on your machine.
2. Pull a local model (default configured model is `llama3.2`):
   ```bash
   ollama pull llama3.2
   ```
3. In the extension Side Panel, open **Settings → Local AI & Ollama** and click **Test Ollama** to verify the connection.

> If Chrome blocks requests from the extension origin to `localhost:11434`, ensure Ollama allows the extension origin via `OLLAMA_ORIGINS="chrome-extension://*"` before starting `ollama serve`.

---

## Roadmap (Next Phases)

- **Phase 7:** Vision-language image embeddings and visual diagram retrieval
- **Phase 8:** Video frame indexing and timestamp-level search
- **Phase 9:** Audio and music embeddings
- **Phase 10:** Interactive knowledge graph visualization and cross-page synthesis
