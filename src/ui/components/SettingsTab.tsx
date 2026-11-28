import React, { useEffect, useState } from 'react';
import { Cpu, Download, HardDrive, Shield, Trash2 } from 'lucide-react';
import { checkOllamaHealth } from '../../ai/ollamaClient';
import {
  exportAllData,
  getSettings,
  getStorageStats,
  saveSettings,
} from '../../db/memoryRepository';
import { DEFAULT_SETTINGS, type SettingsRecord, type StorageStats } from '../../types/memory';

export const SettingsTab: React.FC = () => {
  const [settings, setSettings] = useState<SettingsRecord>(DEFAULT_SETTINGS);
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [excludedInput, setExcludedInput] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [ollamaStatus, setOllamaStatus] = useState('');
  const [modelLoading, setModelLoading] = useState(false);

  const loadAll = async () => {
    const [s, st] = await Promise.all([getSettings(), getStorageStats()]);
    setSettings(s);
    setStats(st);
    setExcludedInput(s.excludedDomains.join('\n'));
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleSave = async () => {
    const domains = excludedInput
      .split('\n')
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean);
    const updated = await saveSettings({
      ...settings,
      excludedDomains: domains,
    });
    setSettings(updated);
    setStatusMsg('Settings saved locally.');
    setTimeout(() => setStatusMsg(''), 2500);
  };

  const handleCleanup = async () => {
    const res = await chrome.runtime.sendMessage({ type: 'RUN_CLEANUP', force: true });
    if (res?.ok) {
      await loadAll();
      setStatusMsg(
        `Cleanup complete: removed ${res.report.removedPages} temporary page(s).`
      );
      setTimeout(() => setStatusMsg(''), 3500);
    }
  };

  const handleExport = async () => {
    const json = await exportAllData();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `universal-browser-memory-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleTestOllama = async () => {
    setOllamaStatus('Checking...');
    const res = await checkOllamaHealth(settings.ollamaBaseUrl);
    if (res.available) {
      const names = res.models.map((m) => m.name).slice(0, 4).join(', ');
      setOllamaStatus(`Connected! Models: ${names || 'none'}`);
    } else {
      setOllamaStatus(`Offline: ${res.error || 'Could not reach Ollama'}`);
    }
  };

  const handleLoadModel = async () => {
    setModelLoading(true);
    setStatusMsg('Loading local Transformers.js model...');
    try {
      const res = await chrome.runtime.sendMessage({ type: 'LOAD_EMBEDDING_MODEL' });
      if (res?.ok && res.loaded) {
        setStatusMsg(`Model loaded on ${res.backend.toUpperCase()}.`);
      } else {
        setStatusMsg('Model load failed (using deterministic local fallback).');
      }
    } finally {
      setModelLoading(false);
    }
  };

  const handleUnloadModel = async () => {
    await chrome.runtime.sendMessage({ type: 'UNLOAD_EMBEDDING_MODEL' });
    setStatusMsg('Model unloaded from memory.');
  };

  return (
    <div className="flex flex-col gap-4 text-xs">
      {statusMsg && (
        <div className="bg-indigo-600/20 border border-indigo-500/40 text-indigo-200 px-3 py-2 rounded-lg">
          {statusMsg}
        </div>
      )}

      {/* Storage Stats */}
      <section className="bg-slate-900 border border-slate-800 rounded-lg p-3 flex flex-col gap-2">
        <div className="flex items-center justify-between font-medium text-slate-200">
          <span className="flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-indigo-400" />
            <span>Storage & Retention</span>
          </span>
          {stats && (
            <span className="text-[11px] text-slate-400">
              {(stats.totalBytes / (1024 * 1024)).toFixed(2)} MB / {settings.maxStorageMB} MB
            </span>
          )}
        </div>

        {stats && (
          <>
            <div className="w-full h-2 bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-indigo-500 transition-all"
                style={{ width: `${Math.min(100, stats.usagePercent)}%` }}
              />
            </div>
            <div className="grid grid-cols-3 gap-2 text-[11px] text-slate-400 pt-1">
              <div>Pages: {stats.pageCount}</div>
              <div>Starred: {stats.starredPageCount}</div>
              <div>Snapshots: {stats.snapshotCount}</div>
            </div>
          </>
        )}

        <div className="flex items-center gap-2 pt-1">
          <button
            onClick={handleCleanup}
            className="flex items-center gap-1 bg-slate-800 hover:bg-slate-700 text-slate-200 px-2.5 py-1.5 rounded transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Run Smart Cleanup</span>
          </button>
          <button
            onClick={handleExport}
            className="flex items-center gap-1 bg-slate-800 hover:bg-slate-700 text-slate-200 px-2.5 py-1.5 rounded transition ml-auto"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export JSON</span>
          </button>
        </div>
      </section>

      {/* Local AI Settings */}
      <section className="bg-slate-900 border border-slate-800 rounded-lg p-3 flex flex-col gap-2.5">
        <div className="flex items-center gap-1.5 font-medium text-slate-200">
          <Cpu className="w-3.5 h-3.5 text-indigo-400" />
          <span>Local AI & Ollama</span>
        </div>

        <label className="flex items-center justify-between">
          <span className="text-slate-300">Prefer WebGPU acceleration</span>
          <input
            type="checkbox"
            checked={settings.preferWebGPU}
            onChange={(e) => setSettings({ ...settings, preferWebGPU: e.target.checked })}
          />
        </label>

        <div className="flex items-center gap-2">
          <button
            onClick={handleLoadModel}
            disabled={modelLoading}
            className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white px-2.5 py-1 rounded transition"
          >
            {modelLoading ? 'Loading...' : 'Load Embedding Model'}
          </button>
          <button
            onClick={handleUnloadModel}
            className="bg-slate-800 hover:bg-slate-700 text-slate-300 px-2.5 py-1 rounded transition"
          >
            Unload
          </button>
        </div>

        <div className="border-t border-slate-800 pt-2 flex flex-col gap-2">
          <label className="flex items-center justify-between">
            <span className="text-slate-300">Enable local Ollama RAG</span>
            <input
              type="checkbox"
              checked={settings.ollamaEnabled}
              onChange={(e) => setSettings({ ...settings, ollamaEnabled: e.target.checked })}
            />
          </label>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-400">Ollama Base URL</span>
            <input
              type="text"
              value={settings.ollamaBaseUrl}
              onChange={(e) => setSettings({ ...settings, ollamaBaseUrl: e.target.value })}
              className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-200"
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-400">Ollama Model</span>
            <input
              type="text"
              value={settings.ollamaModel}
              onChange={(e) => setSettings({ ...settings, ollamaModel: e.target.value })}
              className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-200"
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleTestOllama}
              className="bg-slate-800 hover:bg-slate-700 text-slate-200 px-2.5 py-1 rounded transition"
            >
              Test Ollama
            </button>
            {ollamaStatus && <span className="text-[11px] text-slate-400">{ollamaStatus}</span>}
          </div>
        </div>
      </section>

      {/* Privacy & Capture */}
      <section className="bg-slate-900 border border-slate-800 rounded-lg p-3 flex flex-col gap-2.5">
        <div className="flex items-center gap-1.5 font-medium text-slate-200">
          <Shield className="w-3.5 h-3.5 text-emerald-400" />
          <span>Privacy & Capture Controls</span>
        </div>

        <label className="flex items-center justify-between">
          <span className="text-slate-300">Auto-capture permitted webpages</span>
          <input
            type="checkbox"
            checked={settings.autoCapture}
            onChange={(e) => setSettings({ ...settings, autoCapture: e.target.checked })}
          />
        </label>

        <div className="flex flex-col gap-1">
          <span className="text-[11px] text-slate-400">
            Excluded Domains (one per line)
          </span>
          <textarea
            rows={4}
            value={excludedInput}
            onChange={(e) => setExcludedInput(e.target.value)}
            className="bg-slate-950 border border-slate-700 rounded p-2 text-[11px] font-mono text-slate-200"
          />
        </div>

        <button
          onClick={handleSave}
          className="bg-indigo-600 hover:bg-indigo-500 text-white font-medium py-1.5 rounded-lg transition"
        >
          Save Settings
        </button>
      </section>
    </div>
  );
};

