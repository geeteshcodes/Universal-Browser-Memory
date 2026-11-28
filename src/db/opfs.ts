/**
 * OPFS (Origin Private File System) helper for binary/large snapshot storage.
 * Falls back gracefully in environments without navigator.storage.getDirectory (e.g. JSDOM tests).
 */

const SNAPSHOT_DIR = 'ubm_snapshots';

function isOpfsAvailable(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.storage !== 'undefined' &&
    typeof navigator.storage.getDirectory === 'function'
  );
}

async function getSnapshotDir(): Promise<FileSystemDirectoryHandle | null> {
  if (!isOpfsAvailable()) return null;
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(SNAPSHOT_DIR, { create: true });
  } catch {
    return null;
  }
}

export async function writeOpfsText(key: string, content: string): Promise<string | undefined> {
  const dir = await getSnapshotDir();
  if (!dir) return undefined;
  try {
    const fileHandle = await dir.getFileHandle(`${key}.html`, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();
    return `${SNAPSHOT_DIR}/${key}.html`;
  } catch {
    return undefined;
  }
}

export async function readOpfsText(key: string): Promise<string | undefined> {
  const dir = await getSnapshotDir();
  if (!dir) return undefined;
  try {
    const filename = key.startsWith(`${SNAPSHOT_DIR}/`) ? key.slice(SNAPSHOT_DIR.length + 1) : `${key}.html`;
    const fileHandle = await dir.getFileHandle(filename);
    const file = await fileHandle.getFile();
    return await file.text();
  } catch {
    return undefined;
  }
}

export async function deleteOpfsFile(key: string): Promise<void> {
  const dir = await getSnapshotDir();
  if (!dir) return;
  try {
    const filename = key.startsWith(`${SNAPSHOT_DIR}/`) ? key.slice(SNAPSHOT_DIR.length + 1) : `${key}.html`;
    await dir.removeEntry(filename);
  } catch {
    // Ignore missing file
  }
}

