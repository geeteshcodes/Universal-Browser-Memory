import React, { useEffect, useState } from 'react';
import { ExternalLink, Layers, Network, RefreshCw, Tag } from 'lucide-react';
import type { KnowledgeGraphData, KnowledgeGraphNode, ResearchSession } from '../../types/memory';

export const GraphTab: React.FC = () => {
  const [view, setView] = useState<'graph' | 'sessions'>('graph');
  const [graph, setGraph] = useState<KnowledgeGraphData>({ nodes: [], edges: [] });
  const [sessions, setSessions] = useState<ResearchSession[]>([]);
  const [selectedEntity, setSelectedEntity] = useState<KnowledgeGraphNode | null>(null);
  const [loading, setLoading] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [gRes, sRes] = await Promise.all([
        chrome.runtime.sendMessage({ type: 'GET_KNOWLEDGE_GRAPH' }),
        chrome.runtime.sendMessage({ type: 'GET_RESEARCH_SESSIONS' }),
      ]);
      if (gRes?.ok) setGraph(gRes.graph || { nodes: [], edges: [] });
      if (sRes?.ok) setSessions(sRes.sessions || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const entityNodes = graph.nodes
    .filter((n) => n.kind === 'entity')
    .sort((a, b) => b.degree - a.degree);

  const pageNodeMap = new Map(
    graph.nodes.filter((n) => n.kind === 'page').map((n) => [n.id, n])
  );

  const connectedPages = selectedEntity
    ? graph.edges
        .filter((e) => e.target === selectedEntity.id)
        .map((e) => pageNodeMap.get(e.source))
        .filter((n): n is KnowledgeGraphNode => Boolean(n))
    : [];

  return (
    <div className="flex flex-col gap-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex bg-slate-900 border border-slate-800 rounded-lg p-0.5">
          <button
            onClick={() => setView('graph')}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] transition ${
              view === 'graph' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Network className="w-3.5 h-3.5" />
            <span>Entities ({entityNodes.length})</span>
          </button>
          <button
            onClick={() => setView('sessions')}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] transition ${
              view === 'sessions' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Sessions ({sessions.length})</span>
          </button>
        </div>

        <button
          onClick={loadData}
          disabled={loading}
          className="text-slate-400 hover:text-slate-200 flex items-center gap-1 text-[11px]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {view === 'graph' ? (
        entityNodes.length === 0 ? (
          <div className="text-center py-8 text-slate-400 border border-dashed border-slate-800 rounded-lg">
            No entities extracted yet. Index pages to build your local knowledge graph.
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-1.5">
              {entityNodes.slice(0, 35).map((ent) => {
                const active = selectedEntity?.id === ent.id;
                return (
                  <button
                    key={ent.id}
                    onClick={() => setSelectedEntity(active ? null : ent)}
                    className={`flex items-center gap-1 px-2 py-1 rounded-full border text-[11px] transition ${
                      active
                        ? 'bg-indigo-600 border-indigo-500 text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-indigo-500/60'
                    }`}
                  >
                    <Tag className="w-3 h-3 opacity-75" />
                    <span>{ent.label}</span>
                    <span className="text-[10px] opacity-65">({ent.degree})</span>
                  </button>
                );
              })}
            </div>

            {selectedEntity && (
              <div className="bg-slate-900 border border-slate-800 rounded-lg p-3 flex flex-col gap-2">
                <div className="text-[11px] text-indigo-300 font-medium">
                  Pages connected to "{selectedEntity.label}" ({connectedPages.length})
                </div>
                {connectedPages.map((p) => (
                  <a
                    key={p.id}
                    href={p.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center justify-between gap-2 text-slate-200 hover:text-indigo-300 bg-slate-950/60 px-2.5 py-1.5 rounded border border-slate-800"
                  >
                    <span className="truncate">{p.label}</span>
                    <ExternalLink className="w-3 h-3 shrink-0 opacity-70" />
                  </a>
                ))}
              </div>
            )}
          </div>
        )
      ) : sessions.length === 0 ? (
        <div className="text-center py-8 text-slate-400 border border-dashed border-slate-800 rounded-lg">
          No research sessions detected yet.
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {sessions.map((session) => (
            <div
              key={session.id}
              className="bg-slate-900 border border-slate-800 rounded-lg p-3 flex flex-col gap-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="font-medium text-slate-100">{session.title}</div>
                <span className="text-[10px] text-slate-400 shrink-0">
                  {session.pages.length} page(s)
                </span>
              </div>
              <div className="text-[10px] text-slate-400">
                {new Date(session.startedAt).toLocaleString()}
              </div>
              {session.topTopics.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {session.topTopics.map((t) => (
                    <span
                      key={t}
                      className="px-1.5 py-0.5 rounded bg-slate-800 text-indigo-300 text-[10px]"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              )}
              <div className="flex flex-col gap-1 pt-1 border-t border-slate-800">
                {session.pages.slice(0, 5).map((p) => (
                  <a
                    key={p.id}
                    href={p.url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] text-indigo-300 hover:underline truncate flex items-center gap-1"
                  >
                    <span className="truncate">{p.title}</span>
                    <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
