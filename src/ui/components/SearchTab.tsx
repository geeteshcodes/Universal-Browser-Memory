import React, { useState } from 'react';
import { ExternalLink, Filter, Play, Search, Star } from 'lucide-react';
import type { Modality, PageCategory, SearchFilters, SearchHit } from '../../types/memory';

interface SearchTabProps {
  onToggleStar: (pageId: string, starred: boolean) => Promise<void>;
}

function formatTimestamp(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function buildTimestampUrl(baseUrl: string, sec: number): string {
  try {
    const u = new URL(baseUrl);
    if (u.hostname.includes('youtube.com') || u.hostname === 'youtu.be') {
      u.searchParams.set('t', `${Math.floor(sec)}s`);
    }
    return u.toString();
  } catch {
    return baseUrl;
  }
}

const CATEGORIES: Array<{ value: '' | PageCategory; label: string }> = [
  { value: '', label: 'All types' },
  { value: 'article', label: 'Articles' },
  { value: 'video', label: 'Videos' },
  { value: 'audio', label: 'Audio' },
  { value: 'research_paper', label: 'Papers' },
  { value: 'documentation', label: 'Docs' },
  { value: 'repository', label: 'Repos' },
  { value: 'product', label: 'Products' },
];

export const SearchTab: React.FC<SearchTabProps> = ({ onToggleStar }) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'' | PageCategory>('');
  const [modality, setModality] = useState<'' | Modality>('');
  const [starredOnly, setStarredOnly] = useState(false);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    setSearched(true);
    try {
      const filters: SearchFilters = {
        limit: 20,
        starredOnly: starredOnly || undefined,
        category: category || undefined,
        modality: modality || undefined,
      };
      const res = await chrome.runtime.sendMessage({
        type: 'SEARCH_MEMORY',
        query: query.trim(),
        filters,
      });
      if (res?.ok) {
        setHits(res.hits || []);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleStarClick = async (hit: SearchHit) => {
    const next = !hit.page.starred;
    await onToggleStar(hit.page.id, next);
    setHits((prev) =>
      prev.map((h) =>
        h.page.id === hit.page.id ? { ...h, page: { ...h.page, starred: next } } : h
      )
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={handleSearch} className="flex flex-col gap-2">
        <div className="relative flex items-center">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Describe what you remember reading or watching..."
            className="w-full bg-slate-900 border border-slate-700 rounded-lg pl-9 pr-20 py-2 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            disabled={loading}
            className="absolute right-1.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium px-3 py-1 rounded-md transition"
          >
            {loading ? '...' : 'Search'}
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-300">
          <Filter className="w-3.5 h-3.5 text-slate-400" />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as '' | PageCategory)}
            className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs focus:outline-none focus:border-indigo-500"
          >
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>

          <select
            value={modality}
            onChange={(e) => setModality(e.target.value as '' | Modality)}
            className="bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs focus:outline-none focus:border-indigo-500"
          >
            <option value="">All media</option>
            <option value="text">Text</option>
            <option value="image">Images</option>
            <option value="video">Video</option>
            <option value="audio">Audio</option>
          </select>

          <label className="flex items-center gap-1.5 cursor-pointer select-none ml-auto">
            <input
              type="checkbox"
              checked={starredOnly}
              onChange={(e) => setStarredOnly(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900 text-indigo-500"
            />
            <span>Starred only</span>
          </label>
        </div>
      </form>

      {searched && hits.length === 0 && !loading && (
        <div className="text-center py-8 text-xs text-slate-400 border border-dashed border-slate-800 rounded-lg">
          No matching memories found. Try different keywords or browse more pages.
        </div>
      )}

      <div className="flex flex-col gap-2.5">
        {hits.map((hit) => (
          <div
            key={hit.page.id}
            className="bg-slate-900/90 border border-slate-800 hover:border-slate-700 rounded-lg p-3 transition"
          >
            <div className="flex items-start justify-between gap-2">
              <a
                href={hit.page.url}
                target="_blank"
                rel="noreferrer"
                className="text-sm font-medium text-indigo-300 hover:text-indigo-200 line-clamp-1 flex items-center gap-1"
              >
                {hit.page.title}
                <ExternalLink className="w-3 h-3 shrink-0 opacity-70" />
              </a>
              <button
                onClick={() => handleStarClick(hit)}
                title={hit.page.starred ? 'Unstar page' : 'Star to protect permanently'}
                className="text-slate-400 hover:text-amber-400 transition shrink-0"
              >
                <Star
                  className={`w-4 h-4 ${hit.page.starred ? 'fill-amber-400 text-amber-400' : ''}`}
                />
              </button>
            </div>

            <div className="flex items-center gap-2 mt-1 text-[11px] text-slate-400">
              <span className="truncate max-w-[160px]">{hit.page.domain}</span>
              <span>•</span>
              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                {hit.page.category}
              </span>
              <span className="ml-auto text-emerald-400/90 font-mono">
                {(hit.score * 100).toFixed(0)}%
              </span>
            </div>

            <p className="mt-2 text-xs text-slate-300 line-clamp-3 leading-relaxed">
              {hit.chunk.text}
            </p>

            {hit.matchedSegments && hit.matchedSegments.length > 0 && (
              <div className="mt-2 pt-2 border-t border-slate-800 flex flex-wrap gap-1.5">
                {hit.matchedSegments.slice(0, 3).map((seg) => (
                  <a
                    key={seg.id}
                    href={buildTimestampUrl(hit.page.url, seg.startSec)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[10px] bg-indigo-600/20 hover:bg-indigo-600/35 border border-indigo-500/30 text-indigo-200 px-2 py-0.5 rounded"
                  >
                    <Play className="w-2.5 h-2.5" />
                    <span className="font-mono">{formatTimestamp(seg.startSec)}</span>
                    {seg.transcriptText && (
                      <span className="truncate max-w-[140px] opacity-80">
                        {seg.transcriptText}
                      </span>
                    )}
                  </a>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

