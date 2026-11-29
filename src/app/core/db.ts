import { safeName, subtreeIds, topLevel, uniqueName } from './file-utils';
import type { Entry } from './models';

// Plain IndexedDB, no Angular. Metadata and file contents live in separate stores so
// listing folders never loads file data. Each change reads and writes within one
// transaction, so it is all-or-nothing, even with several tabs open.

const ENTRIES = 'entries';
const BLOBS = 'blobs';

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class DriveDb {
  private connection?: Promise<IDBDatabase>;

  constructor(private readonly dbName = 'local-drive') {}

  private open(): Promise<IDBDatabase> {
    return (this.connection ??= new Promise<IDBDatabase>((resolve, reject) => {
      const fail = (error: unknown) => {
        this.connection = undefined; // allows a later retry
        reject(error);
      };
      const req = indexedDB.open(this.dbName, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(ENTRIES, { keyPath: 'id' });
        req.result.createObjectStore(BLOBS);
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => { db.close(); this.connection = undefined; };
        db.onclose = () => { this.connection = undefined; };
        resolve(db);
      };
      req.onerror = () => fail(req.error);
    }));
  }

  /** `work` must only await IndexedDB requests, or the transaction closes early. */
  private async write(
    work: (entries: IDBObjectStore, blobs: IDBObjectStore, all: Entry[]) => void,
  ): Promise<void> {
    const db = await this.open();
    const tx = db.transaction([ENTRIES, BLOBS], 'readwrite');
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('The change was cancelled.'));
    });
    done.catch(() => {}); // handled by the await below
    try {
      const entries = tx.objectStore(ENTRIES);
      const all = await request<Entry[]>(entries.getAll());
      work(entries, tx.objectStore(BLOBS), all);
    } catch (error) {
      try { tx.abort(); } catch { /* already finished */ }
      throw error;
    }
    await done;
  }

  async list(): Promise<Entry[]> {
    const db = await this.open();
    return request<Entry[]>(db.transaction(ENTRIES).objectStore(ENTRIES).getAll());
  }

  async blob(id: string): Promise<Blob> {
    const db = await this.open();
    const blob = await request<Blob | undefined>(db.transaction(BLOBS).objectStore(BLOBS).get(id));
    if (!blob) throw new Error('This file no longer exists.');
    return blob;
  }

  /** Resolves to the new folder's ID. */
  async createFolder(name: string, parentId: string | null): Promise<string> {
    let id = '';
    await this.write((entries, _blobs, all) => {
      assertFolder(all, parentId);
      const entry = newEntry('folder', freeName(all, name, parentId, false), parentId, 0, '');
      id = entry.id;
      entries.add(entry);
    });
    return id;
  }

  addFile(file: File, parentId: string | null): Promise<void> {
    return this.write((entries, blobs, all) => {
      assertFolder(all, parentId);
      const name = freeName(all, safeName(file.name), parentId, true);
      const entry = newEntry('file', name, parentId, file.size, file.type);
      entries.add(entry);
      blobs.add(file, entry.id);
    });
  }

  rename(id: string, name: string): Promise<void> {
    return this.write((entries, _blobs, all) => {
      const entry = find(all, id);
      if (name.trim() === entry.name) return;
      const others = all.filter((e) => e.id !== id);
      entries.put({
        ...entry,
        name: freeName(others, name, entry.parentId, entry.kind === 'file'),
        modified: Date.now(),
      });
    });
  }

  setStarred(ids: string[], starred: boolean): Promise<void> {
    return this.write((entries, _blobs, all) => {
      for (const id of ids) entries.put({ ...find(all, id), starred });
    });
  }

  /** Moves every item, or none of them if any move is invalid. */
  move(ids: string[], parentId: string | null): Promise<void> {
    return this.write((entries, _blobs, all) => {
      assertFolder(all, parentId);
      for (const item of topLevel(all, ids.map((id) => find(all, id)))) {
        if (item.parentId === parentId) continue;
        if (parentId && subtreeIds(all, item.id).has(parentId)) {
          throw new Error('A folder cannot be moved into itself.');
        }
        const moved = { ...item, parentId, name: freeName(all, item.name, parentId, item.kind === 'file') };
        entries.put(moved);
        all[all.findIndex((e) => e.id === item.id)] = moved; // later names must see this one
      }
    });
  }

  remove(ids: string[]): Promise<void> {
    return this.write((entries, blobs, all) => {
      for (const id of ids) {
        for (const target of subtreeIds(all, id)) {
          entries.delete(target);
          blobs.delete(target);
        }
      }
    });
  }
}

function newEntry(
  kind: Entry['kind'], name: string, parentId: string | null, size: number, type: string,
): Entry {
  // getRandomValues also works over plain HTTP on a LAN address; randomUUID does not.
  const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  return { id, kind, name, parentId, size, type, modified: Date.now() };
}

function find(all: Entry[], id: string): Entry {
  const entry = all.find((e) => e.id === id);
  if (!entry) throw new Error('This item no longer exists.');
  return entry;
}

function assertFolder(all: Entry[], id: string | null): void {
  if (id !== null && find(all, id).kind !== 'folder') throw new Error('The destination is not a folder.');
}

function freeName(all: Entry[], raw: string, parentId: string | null, isFile: boolean): string {
  const name = raw.trim();
  if (!name) throw new Error('Name cannot be empty.');
  // Names that were stored by the first version are left alone when they are only being moved.
  if (name === '.' || name === '..') throw new Error('That name is reserved.');
  return uniqueName(name, all.filter((e) => e.parentId === parentId).map((e) => e.name), isFile);
}
