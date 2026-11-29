import { BreakpointObserver } from '@angular/cdk/layout';
import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatListModule } from '@angular/material/list';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom, map } from 'rxjs';
import { formatSize, iconFor, pathTo } from './core/file-utils';
import type { Entry } from './core/models';
import { StorageService } from './core/storage.service';
import { ConfirmDialog } from './dialogs/confirm-dialog';
import { MoveDialog } from './dialogs/move-dialog';
import { NameDialog, NameDialogData } from './dialogs/name-dialog';
import { PreviewDialog } from './dialogs/preview-dialog';

@Component({
  selector: 'app-root',
  imports: [
    DatePipe, MatButtonModule, MatButtonToggleModule, MatCardModule, MatFormFieldModule,
    MatIconModule, MatInputModule, MatListModule, MatMenuModule, MatProgressBarModule,
    MatSidenavModule, MatSortModule, MatTableModule, MatToolbarModule, MatTooltipModule,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  host: {
    // Stops a file dropped anywhere from replacing the app with that file.
    '(window:dragover)': 'onDragOver($event)',
    '(window:drop)': 'onDrop($event)',
    '(window:dragleave)': 'onDragLeave($event)',
    '(window:dragend)': 'dragging.set(false)',
  },
})
export class App {
  readonly store = inject(StorageService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  readonly isMobile = toSignal(
    inject(BreakpointObserver).observe('(max-width: 720px)').pipe(map((r) => r.matches)),
    { initialValue: false },
  );

  readonly formatSize = formatSize;
  readonly iconFor = iconFor;
  readonly columns = ['name', 'modified', 'size', 'actions'];

  readonly ready = signal(false);
  readonly busy = signal(false);
  readonly dragging = signal(false);
  readonly dark = signal(readPref('theme') === 'dark');
  readonly view = signal(readPref('view') === 'grid' ? 'grid' : 'list');
  readonly query = signal('');
  readonly sort = signal<Sort>({ active: 'name', direction: 'asc' });
  private readonly folderId = signal<string | null>(null);

  readonly path = computed(() => pathTo(this.store.entries(), this.folderId()));
  /** Falls back to the top level if the open folder was deleted (e.g. in another tab). */
  readonly currentId = computed(() => this.path().at(-1)?.id ?? null);

  /** The open folder's contents, or matches from all folders while searching. */
  readonly items = computed(() => {
    const query = this.query().trim().toLowerCase();
    const parent = this.currentId();
    const { active, direction } = this.sort();
    const sign = direction === 'desc' ? -1 : 1;
    return this.store.entries()
      .filter((e) => (query ? e.name.toLowerCase().includes(query) : e.parentId === parent))
      .sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
        const diff =
          active === 'size' ? a.size - b.size :
          active === 'modified' ? a.modified - b.modified : 0;
        return sign * (diff || a.name.localeCompare(b.name, undefined, { numeric: true }));
      });
  });

  readonly usedPercent = computed(() =>
    this.store.quota() ? Math.min(100, (this.store.used() / this.store.quota()) * 100) : 0);

  constructor() {
    effect(() => {
      document.documentElement.classList.toggle('dark', this.dark());
      writePref('theme', this.dark() ? 'dark' : 'light');
    });
    effect(() => writePref('view', this.view()));
    void this.run(async () => {
      await this.store.refresh();
      this.ready.set(true);
    });
  }

  goTo(id: string | null): void {
    this.query.set('');
    this.folderId.set(id);
  }

  location(entry: Entry): string {
    return ['My files', ...pathTo(this.store.entries(), entry.parentId).map((e) => e.name)].join(' / ');
  }

  async open(entry: Entry): Promise<void> {
    if (entry.kind === 'folder') return this.goTo(entry.id);
    await this.run(async () => {
      const blob = await this.store.blob(entry.id);
      const ref = this.dialog.open(PreviewDialog, {
        data: { entry, blob }, width: '800px', maxWidth: '95vw',
      });
      if ((await firstValueFrom(ref.afterClosed())) === 'download') await this.download(entry);
    });
  }

  async download(entry: Entry): Promise<void> {
    await this.run(async () => {
      const url = URL.createObjectURL(await this.store.blob(entry.id));
      const link = document.createElement('a');
      link.href = url;
      link.download = entry.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    });
  }

  async newFolder(): Promise<void> {
    const parent = this.currentId();
    const name = await this.askName({ title: 'New folder', action: 'Create', value: '' });
    if (name) {
      this.query.set('');
      await this.run(() => this.store.createFolder(name, parent));
    }
  }

  async rename(entry: Entry): Promise<void> {
    const name = await this.askName({ title: 'Rename', action: 'Save', value: entry.name });
    if (name && name !== entry.name) await this.run(() => this.store.rename(entry.id, name));
  }

  async move(entry: Entry): Promise<void> {
    const ref = this.dialog.open(MoveDialog, {
      data: { item: entry, entries: this.store.entries() }, width: '420px',
    });
    // Cancel returns nothing; a chosen target may have a null id (top level).
    const target: { id: string | null } | '' | undefined = await firstValueFrom(ref.afterClosed());
    if (target) await this.run(() => this.store.move(entry.id, target.id));
  }

  async remove(entry: Entry): Promise<void> {
    const message = entry.kind === 'folder'
      ? `"${entry.name}" and everything inside it will be deleted. This cannot be undone.`
      : `"${entry.name}" will be deleted. This cannot be undone.`;
    const ref = this.dialog.open(ConfirmDialog, { data: message, width: '420px' });
    if ((await firstValueFrom(ref.afterClosed())) === true) {
      await this.run(() => this.store.remove(entry.id));
    }
  }

  onPicked(input: HTMLInputElement): void {
    const files = Array.from(input.files ?? []);
    input.value = ''; // lets the same file be picked again
    void this.upload(files);
  }

  onDragOver(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    const blocked = !this.ready() || this.busy() || this.dialog.openDialogs.length > 0;
    event.dataTransfer.dropEffect = blocked ? 'none' : 'copy';
    this.dragging.set(!blocked);
  }

  onDragLeave(event: DragEvent): void {
    if (!event.relatedTarget) this.dragging.set(false); // pointer left the window
  }

  onDrop(event: DragEvent): void {
    this.dragging.set(false);
    const data = event.dataTransfer;
    if (!data?.types.includes('Files')) return;
    event.preventDefault();
    if (!this.ready() || this.busy() || this.dialog.openDialogs.length) return;
    // Must be read synchronously; the list is emptied after the event.
    let skipped = 0;
    const files: File[] = [];
    for (const item of Array.from(data.items)) {
      if (item.kind !== 'file') continue;
      if (item.webkitGetAsEntry?.()?.isDirectory) { skipped++; continue; }
      const file = item.getAsFile();
      if (file) files.push(file);
    }
    if (skipped) this.notify('Folders cannot be dropped yet. Create a folder, then add its files.');
    void this.upload(files);
  }

  async protect(): Promise<void> {
    await this.run(async () => {
      const granted = await this.store.requestPersistence();
      this.notify(granted
        ? 'The browser will keep this data even when disk space is low.'
        : 'The browser declined persistent storage. Keep backups of important files.');
    });
  }

  private async upload(files: File[]): Promise<void> {
    if (!files.length || this.busy()) return;
    const parent = this.currentId();
    this.query.set('');
    this.busy.set(true);
    let saved = 0;
    await this.run(async () => {
      for (const file of files) {
        await this.store.addFile(file, parent);
        saved++;
      }
      this.notify(`Added ${saved} ${saved === 1 ? 'file' : 'files'}`);
    }, () => `Saved ${saved} of ${files.length} files. `);
    this.busy.set(false);
  }

  private askName(data: NameDialogData): Promise<string | undefined> {
    const ref = this.dialog.open(NameDialog, { data, width: '420px' });
    return firstValueFrom(ref.afterClosed());
  }

  private async run(action: () => Promise<unknown>, prefix: () => string = () => ''): Promise<void> {
    try {
      await action();
    } catch (error) {
      const err = error as { name?: string; message?: string } | null;
      this.notify(prefix() + (err?.name === 'QuotaExceededError'
        ? 'Not enough browser storage space.'
        : err?.message || 'Something went wrong.'));
    }
  }

  private notify(message: string): void {
    this.snack.open(message, 'OK', { duration: 5000 });
  }
}

function readPref(key: string): string | null {
  try { return localStorage.getItem(`local-drive.${key}`); } catch { return null; }
}

function writePref(key: string, value: string): void {
  try { localStorage.setItem(`local-drive.${key}`, value); } catch { /* preference only */ }
}
