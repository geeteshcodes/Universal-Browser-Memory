import React, { useEffect, useState } from 'react';
import { BookmarkCheck, Brain, ExternalLink, PanelRightOpen, Search, Sparkles, Star } from 'lucide-react';
import { getPageByUrl, getStorageStats } from '../../db/memoryRepository';
import type { PageRecord, SearchHit, StorageStats } from '../../types/memory';

export const PopupApp: React.FC = () => {
  const [currentPage, setCurrentPage] = useState<PageRecord | null>(null);
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [isIndexing, setIsIndexing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [recommendations, setRecommendations] = useState<PageRecord[]>([]);

  const refresh = async () => {
    const [st, idxState] = await Promise.all([
      getStorageStats(),
      chrome.runtime.sendMessage({ type: 'GET_INDEXING_STATE' }).catch(() => null),
    ]);
    setStats(st);
    if (idxState?.ok) setIsIndexing(Boolean(idxState.isIndexing));

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url) {
      const existing = await getPageByUrl(tab.url);
      setCurrentPage(existing || null);
      if (tab.title) {
        const recRes = await chrome.runtime
          .sendMessage({
            type: 'GET_RECOMMENDATIONS',
            queryText: tab.title,
            excludeUrl: tab.url,
            limit: 2,
          })
          .catch(() => null);
        if (recRes?.ok) {
          setRecommendations(recRes.recommendations || []);
        }
      }
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const handleCapture = async (star: boolean) => {
    setBusy(true);
    setStatus(star ? 'Archiving & starring page...' : 'Indexing page...');
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'CAPTURE_ACTIVE_TAB',
        star,
      });
      if (res?.ok) {
        setCurrentPage(res.page || null);
        setStatus(star ? 'Starred & protected!' : 'Indexed locally!');
        await refresh();
      } else {
        setStatus(res?.error || 'Could not capture this page.');
      }
    } finally {
      setBusy(false);
      setTimeout(() => setStatus(''), 2500);
    }
  };

  const openSidePanel = async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.windowId !== undefined && chrome.sidePanel?.open) {
      await chrome.sidePanel.open({ windowId: tab.windowId });
      window.close();
    }
  };

  const handleQuickSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    const res = await chrome.runtime.sendMessage({
      type: 'SEARCH_MEMORY',
      query: query.trim(),
      filters: { limit: 3 },
    });
    if (res?.ok) {
      setHits(res.hits || []);
    }
  };

  return (
    <div className="w-[340px] bg-slate-950 text-slate-100 p-3.5 flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center">
            <Brain className="w-4 h-4 text-indigo-400" />
          </div>
          <div>
            <div className="text-xs font-semibold">Universal Browser Memory</div>
            <div className="text-[10px] text-slate-400">
              {stats ? `${stats.pageCount} pages • ${stats.starredPageCount} starred` : 'Local AI'}
            </div>
          </div>
        </div>

        <span
          className={`text-[10px] px-2 py-0.5 rounded-full border ${
            isIndexing
              ? 'bg-indigo-500/20 border-indigo-500/40 text-indigo-300'
              : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
          }`}
        >
          {isIndexing ? 'Indexing...' : 'Ready'}
        </span>
      </div>

      {status && (
        <div className="text-[11px] bg-indigo-600/20 border border-indigo-500/40 text-indigo-200 px-2.5 py-1.5 rounded">
          {status}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button
          onClick={() => handleCapture(false)}
          disabled={busy}
          className="flex items-center justify-center gap-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs py-2 rounded-lg transition disabled:opacity-50"
        >
          <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
          <span>Index Page</span>
        </button>

        <button
          onClick={() => handleCapture(true)}
          disabled={busy}
          className="flex items-center justify-center gap-1.5 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-200 text-xs py-2 rounded-lg transition disabled:opacity-50"
        >
          {currentPage?.starred ? (
            <>
              <BookmarkCheck className="w-3.5 h-3.5 text-amber-400" />
              <span>Starred</span>
            </>
          ) : (
            <>
              <Star className="w-3.5 h-3.5 text-amber-400" />
              <span>Star & Protect</span>
            </>
          )}
        </button>
      </div>

      <form onSubmit={handleQuickSearch} className="relative flex items-center">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Quick search memory..."
          className="w-full bg-slate-900 border border-slate-700 rounded-lg pl-8 pr-14 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
        />
        <button
          type="submit"
          className="absolute right-1 bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] px-2 py-1 rounded"
        >
          Go
        </button>
      </form>

      {hits.length > 0 && (
        <div className="flex flex-col gap-1.5">
          {hits.map((hit) => (
            <a
              key={hit.page.id}
              href={hit.page.url}
              target="_blank"
              rel="noreferrer"
              className="bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded p-2 flex items-center justify-between gap-2 text-xs"
            >
              <span className="truncate text-indigo-300">{hit.page.title}</span>
              <ExternalLink className="w-3 h-3 text-slate-400 shrink-0" />
            </a>
          ))}
        </div>
      )}

      {recommendations.length > 0 && hits.length === 0 && (
        <div className="flex flex-col gap-1">
          <div className="text-[10px] uppercase tracking-wider text-slate-400">
            Related in your memory
          </div>
          {recommendations.map((rec) => (
            <a
              key={rec.id}
              href={rec.url}
              target="_blank"
              rel="noreferrer"
              className="bg-slate-900/70 hover:bg-slate-800 border border-slate-800 rounded p-1.5 flex items-center justify-between gap-2 text-[11px]"
            >
              <span className="truncate text-slate-300">{rec.title}</span>
              <ExternalLink className="w-3 h-3 text-slate-500 shrink-0" />
            </a>
          ))}
        </div>
      )}

      <button
        onClick={openSidePanel}
        className="w-full flex items-center justify-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium py-2 rounded-lg transition"
      >
        <PanelRightOpen className="w-4 h-4" />
        <span>Open Memory Side Panel</span>
      </button>
    </div>
  );
};

