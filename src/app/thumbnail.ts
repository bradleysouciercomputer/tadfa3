import { Component, computed, effect, inject, input, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { iconFor, previewKind } from './core/file-utils';
import type { Entry } from './core/models';
import { StorageService } from './core/storage.service';

const SIZE_LIMIT = 15 * 1024 * 1024;

/** An image preview for small image files, and a type icon for everything else. */
@Component({
  selector: 'app-thumbnail',
  imports: [MatIconModule],
  template: `
    @if (url(); as src) {
      <img [src]="src" alt="" loading="lazy" decoding="async" (error)="url.set(null)">
    } @else {
      <mat-icon>{{ icon() }}</mat-icon>
    }
  `,
  styles: `
    :host { display: flex; align-items: center; justify-content: center; overflow: hidden; }
    img { width: 100%; height: 100%; object-fit: contain; }
    mat-icon { font-size: 56px; width: 56px; height: 56px; color: var(--mat-sys-primary); }
  `,
})
export class Thumbnail {
  readonly entry = input.required<Entry>();
  readonly icon = computed(() => iconFor(this.entry()));
  readonly url = signal<string | null>(null);

  /** Null when there is nothing to load. A string, so list refreshes don't reload images. */
  private readonly imageId = computed(() => {
    const e = this.entry();
    return e.kind === 'file' && e.size <= SIZE_LIMIT && previewKind(e.type, e.name) === 'image'
      ? e.id : null;
  });

  constructor() {
    const store = inject(StorageService);
    effect((onCleanup) => {
      const id = this.imageId();
      let created: string | null = null;
      let cancelled = false;
      onCleanup(() => {
        cancelled = true;
        if (created) URL.revokeObjectURL(created);
        this.url.set(null);
      });
      if (id) {
        store.blob(id).then(
          (blob) => { if (!cancelled) this.url.set((created = URL.createObjectURL(blob))); },
          () => { /* the icon stays */ },
        );
      }
    });
  }
}
