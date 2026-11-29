import type { Entry } from './models';

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[i]}`;
}

/** Returns `name`, or `name (2)`, `name (3)`... if it is already taken (case-insensitive). */
export function uniqueName(name: string, taken: string[], isFile: boolean): string {
  const used = new Set(taken.map((n) => n.toLowerCase()));
  const dot = isFile ? name.lastIndexOf('.') : -1;
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let candidate = name;
  for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${stem} (${n})${ext}`;
  return candidate;
}

/** Removes characters that would be read as a path. Used for names that come from the device. */
export function safeName(name: string): string {
  const cleaned = name.replace(/[\\/]/g, '_').trim();
  return !cleaned || cleaned === '.' || cleaned === '..' ? '_' : cleaned;
}

/** Drops entries that are already inside another listed folder. */
export function topLevel(all: Entry[], chosen: Entry[]): Entry[] {
  const nested = new Set<string>();
  for (const item of chosen) {
    for (const id of subtreeIds(all, item.id)) if (id !== item.id) nested.add(id);
  }
  return chosen.filter((e) => !nested.has(e.id));
}

/** IDs of `rootId` and everything nested below it. */
export function subtreeIds(entries: Entry[], rootId: string): Set<string> {
  const ids = new Set([rootId]);
  const queue = [rootId];
  while (queue.length) {
    const parent = queue.pop()!;
    for (const e of entries) {
      if (e.parentId === parent && !ids.has(e.id)) {
        ids.add(e.id);
        queue.push(e.id);
      }
    }
  }
  return ids;
}

/** Folder chain from the top level down to `id`. */
export function pathTo(entries: Entry[], id: string | null): Entry[] {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const path: Entry[] = [];
  for (let e = id ? byId.get(id) : undefined; e; e = e.parentId ? byId.get(e.parentId) : undefined) {
    path.unshift(e);
  }
  return path;
}

export type PreviewKind = 'image' | 'video' | 'audio' | 'pdf' | 'text' | 'none';

export function previewKind(type: string, name: string): PreviewKind {
  // Many systems label TypeScript sources as MPEG transport streams (video/mp2t).
  if (/\.(ts|mts|cts|tsx)$/i.test(name)) return 'text';
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  if (type.startsWith('audio/')) return 'audio';
  if (type === 'application/pdf') return 'pdf';
  if (
    type.startsWith('text/') ||
    type === 'application/json' ||
    /\.(txt|md|json|csv|log|xml|ya?ml|ts|js|css|scss|html|py|java|c|cpp|h|go|rs|sh|sql)$/i.test(name)
  ) return 'text';
  return 'none';
}

export function iconFor(entry: Entry): string {
  if (entry.kind === 'folder') return 'folder';
  const icons: Record<PreviewKind, string> = {
    image: 'image', video: 'movie', audio: 'audiotrack',
    pdf: 'picture_as_pdf', text: 'description', none: 'insert_drive_file',
  };
  return icons[previewKind(entry.type, entry.name)];
}
