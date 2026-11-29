import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { DriveDb } from './db';
import { safeName } from './file-utils';
import type { Entry, UploadItem } from './models';

@Injectable({ providedIn: 'root' })
export class StorageService {
  private readonly db = new DriveDb();
  private readonly channel = new BroadcastChannel('local-drive');

  readonly entries = signal<Entry[]>([]);
  readonly quota = signal(0);
  readonly used = signal(0);
  readonly persisted = signal(false);
  readonly totalSize = computed(() => this.entries().reduce((sum, e) => sum + e.size, 0));
  readonly fileCount = computed(() => this.entries().filter((e) => e.kind === 'file').length);

  constructor() {
    this.channel.onmessage = () => void this.refresh().catch((error) => console.error(error));
    inject(DestroyRef).onDestroy(() => this.channel.close());
  }

  private latest = 0;

  async refresh(): Promise<void> {
    const ticket = ++this.latest;
    const entries = await this.db.list();
    if (ticket !== this.latest) return; // a newer refresh has started
    this.entries.set(entries);
    // Usage figures are optional: unavailable on insecure origins, and never worth an error.
    try {
      const estimate = await navigator.storage?.estimate();
      this.used.set(estimate?.usage ?? 0);
      this.quota.set(estimate?.quota ?? 0);
      this.persisted.set((await navigator.storage?.persisted?.()) ?? false);
    } catch { /* keep the previous figures */ }
  }

  /** Asks the browser not to evict this data when disk space runs low. */
  async requestPersistence(): Promise<boolean> {
    const granted = (await navigator.storage?.persist?.()) ?? false;
    this.persisted.set(granted);
    return granted;
  }

  blob(id: string) { return this.db.blob(id); }
  createFolder(name: string, parentId: string | null) { return this.change(() => this.db.createFolder(name, parentId)); }
  rename(id: string, name: string) { return this.change(() => this.db.rename(id, name)); }
  move(ids: string[], parentId: string | null) { return this.change(() => this.db.move(ids, parentId)); }
  remove(ids: string[]) { return this.change(() => this.db.remove(ids)); }
  setStarred(ids: string[], starred: boolean) { return this.change(() => this.db.setStarred(ids, starred)); }

  /**
   * Saves files and folders below `parentId`. A failed file does not stop the others,
   * except when storage is full. The list refreshes once, at the end.
   */
  async importItems(items: UploadItem[], parentId: string | null) {
    const result = { saved: 0, failed: 0, full: false };
    await this.change(async () => {
      const folders = new Map<string, string>();
      for (const { dirs, file } of items) {
        try {
          let parent = parentId;
          let key = '';
          for (const dir of dirs) {
            key += `/${dir}`;
            let id = folders.get(key);
            if (!id) {
              id = await this.db.createFolder(safeName(dir), parent);
              folders.set(key, id);
            }
            parent = id;
          }
          if (file) {
            await this.db.addFile(file, parent);
            result.saved++;
          }
        } catch (error) {
          result.failed++;
          if ((error as { name?: string }).name === 'QuotaExceededError') {
            result.full = true;
            break;
          }
        }
      }
    });
    return result;
  }

  private async change(operation: () => Promise<unknown>): Promise<void> {
    try {
      await operation();
      this.channel.postMessage('changed');
    } finally {
      await this.refresh();
    }
  }
}
