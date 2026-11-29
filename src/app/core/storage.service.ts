import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { DriveDb } from './db';
import type { Entry } from './models';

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
    this.channel.onmessage = () => void this.refresh();
    inject(DestroyRef).onDestroy(() => this.channel.close());
  }

  async refresh(): Promise<void> {
    this.entries.set(await this.db.list());
    // Not available on insecure (non-localhost HTTP) origins.
    const estimate = await navigator.storage?.estimate();
    this.used.set(estimate?.usage ?? 0);
    this.quota.set(estimate?.quota ?? 0);
    this.persisted.set((await navigator.storage?.persisted?.()) ?? false);
  }

  /** Asks the browser not to evict this data when disk space runs low. */
  async requestPersistence(): Promise<boolean> {
    const granted = (await navigator.storage?.persist?.()) ?? false;
    this.persisted.set(granted);
    return granted;
  }

  blob(id: string) { return this.db.blob(id); }
  addFile(file: File, parentId: string | null) { return this.change(this.db.addFile(file, parentId)); }
  createFolder(name: string, parentId: string | null) { return this.change(this.db.createFolder(name, parentId)); }
  rename(id: string, name: string) { return this.change(this.db.rename(id, name)); }
  move(id: string, parentId: string | null) { return this.change(this.db.move(id, parentId)); }
  remove(id: string) { return this.change(this.db.remove(id)); }

  private async change(operation: Promise<void>): Promise<void> {
    try {
      await operation;
      this.channel.postMessage('changed');
    } finally {
      await this.refresh();
    }
  }
}
