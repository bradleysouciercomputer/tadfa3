import { BreakpointObserver } from '@angular/cdk/layout';
import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatCheckboxModule } from '@angular/material/checkbox';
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
import { collectDropped } from './core/drop';
import { formatSize, iconFor, pathTo, safeName, subtreeIds, topLevel, uniqueName } from './core/file-utils';
import type { Entry, UploadItem } from './core/models';
import { StorageService } from './core/storage.service';
import { ConfirmDialog } from './dialogs/confirm-dialog';
import { MoveDialog } from './dialogs/move-dialog';
import { NameDialog, NameDialogData } from './dialogs/name-dialog';
import { PreviewDialog } from './dialogs/preview-dialog';
import { createZip, ZipItem } from './core/zip';
import { Thumbnail } from './thumbnail';

const MOBILE = '(max-width: 720px)';

@Component({
  selector: 'app-root',
  imports: [
    DatePipe, MatButtonModule, MatButtonToggleModule, MatCardModule, MatFormFieldModule,
    MatIconModule, MatInputModule, MatListModule, MatMenuModule, MatProgressBarModule,
    MatSidenavModule, MatSortModule, MatTableModule, MatToolbarModule, MatTooltipModule,
    MatCheckboxModule, Thumbnail,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  host: {
    // Stops a file dropped anywhere from replacing the app with that file.
    '(window:dragover)': 'onDragOver($event)',
    '(window:drop)': 'onDrop($event)',
    '(window:dragleave)': 'onDragLeave($event)',
    '(window:dragend)': 'dragging.set(false)',
    '(window:hashchange)': 'onHashChange()',
    '(window:keydown)': 'onKey($event)',
  },
})
export class App {
  readonly store = inject(StorageService);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);

  private readonly breakpoints = inject(BreakpointObserver);
  readonly isMobile = toSignal(
    this.breakpoints.observe(MOBILE).pipe(map((r) => r.matches)),
    // Reading the real value up front stops the sidebar flashing open on phones.
    { initialValue: this.breakpoints.isMatched(MOBILE) },
  );

  readonly formatSize = formatSize;
  readonly iconFor = iconFor;
  readonly columns = ['select', 'name', 'modified', 'size', 'actions'];
  readonly sortOptions = [
    { id: 'name', label: 'Name' }, { id: 'modified', label: 'Modified' }, { id: 'size', label: 'Size' },
  ];
  readonly trackById = (_: number, entry: Entry) => entry.id;

  readonly ready = signal(false);
  readonly busy = signal(false);
  readonly dragging = signal(false);
  readonly loadFailed = signal(false);
  /** Follows the device setting until the theme button is used. */
  readonly dark = signal(
    (readPref('theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark',
  );
  readonly view = signal(readPref('view') === 'grid' ? 'grid' : 'list');
  readonly query = signal('');
  readonly sort = signal<Sort>({ active: 'name', direction: 'asc' });
  /** The URL hash holds the location, so Back, Forward and refresh work. */
  private readonly route = signal(location.hash);
  readonly starredView = computed(() => this.route() === '#/starred');
  private readonly folderId = computed(() => /^#\/folder\/(\w+)$/.exec(this.route())?.[1] ?? null);

  readonly path = computed(() => pathTo(this.store.entries(), this.folderId()));
  /** Falls back to the top level if the open folder was deleted (e.g. in another tab). */
  readonly currentId = computed(() => this.path().at(-1)?.id ?? null);

  /** The open folder's contents, or matches from all folders while searching. */
  readonly items = computed(() => {
    const query = this.query().trim().toLowerCase();
    const parent = this.currentId();
    const starred = this.starredView();
    const { active, direction } = this.sort();
    const sign = direction === 'desc' ? -1 : 1;
    return this.store.entries()
      .filter((e) => query ? e.name.toLowerCase().includes(query)
        : starred ? !!e.starred : e.parentId === parent)
      .sort((a, b) => {
        if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
        const diff =
          active === 'size' ? a.size - b.size :
          active === 'modified' ? a.modified - b.modified : 0;
        return sign * (diff || a.name.localeCompare(b.name, undefined, { numeric: true }));
      });
  });

  private readonly selection = signal<ReadonlySet<string>>(new Set());
  /** Only visible items count as selected, so hidden ones are never acted on. */
  readonly selected = computed(() => this.items().filter((e) => this.selection().has(e.id)));
  readonly allSelected = computed(() => !!this.items().length && this.selected().length === this.items().length);

  readonly usedPercent = computed(() =>
    this.store.quota() ? Math.min(100, (this.store.used() / this.store.quota()) * 100) : 0);

  constructor() {
    effect(() => document.documentElement.classList.toggle('dark', this.dark()));
    effect(() => writePref('view', this.view()));
    void this.load();
  }

  async load(): Promise<void> {
    this.loadFailed.set(false);
    try {
      await this.store.refresh();
      this.ready.set(true);
    } catch (error) {
      console.error(error);
      this.loadFailed.set(true);
    }
  }

  toggleTheme(): void {
    this.dark.update((dark) => !dark);
    writePref('theme', this.dark() ? 'dark' : 'light');
  }

  goTo(id: string | null): void {
    this.navigate(id ? `#/folder/${id}` : '#/');
  }

  navigate(hash: string): void {
    location.hash = hash;
    this.onHashChange();
  }

  onHashChange(): void {
    if (this.route() === location.hash) return;
    this.route.set(location.hash);
    this.query.set('');
    this.clearSelection();
  }

  search(query: string): void {
    this.query.set(query);
    this.clearSelection();
  }

  isSelected(entry: Entry): boolean {
    return this.selection().has(entry.id);
  }

  toggle(entry: Entry): void {
    const next = new Set(this.selected().map((e) => e.id));
    if (!next.delete(entry.id)) next.add(entry.id);
    this.selection.set(next);
  }

  toggleAll(): void {
    this.selection.set(new Set(this.allSelected() ? [] : this.items().map((e) => e.id)));
  }

  clearSelection(): void {
    this.selection.set(new Set());
  }

  sortBy(active: string): void {
    this.sort.update((s) => ({
      active, direction: s.active === active && s.direction === 'asc' ? 'desc' : 'asc',
    }));
  }

  onKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement;
    if (event.defaultPrevented || this.dialog.openDialogs.length ||
        // A focused checkbox is an input too, but shortcuts must still work there.
        target.closest('input:not([type="checkbox"]), textarea, [role="menu"]')) return;
    if (event.key === '/' && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      document.querySelector<HTMLInputElement>('#search')?.focus();
    } else if (event.key === 'Escape') {
      this.clearSelection();
    } else if (event.key === 'Delete' && this.selected().length) {
      void this.remove(this.selected());
    }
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
      if ((await firstValueFrom(ref.afterClosed())) === 'download') await this.download([entry]);
    });
  }

  /** One file downloads as it is. Folders and multiple items download as a ZIP. */
  async download(chosen: Entry[]): Promise<void> {
    await this.run(async () => {
      const all = this.store.entries();
      const roots = topLevel(all, chosen);
      if (roots.length === 1 && roots[0].kind === 'file') {
        saveBlob(await this.store.blob(roots[0].id), roots[0].name);
        return;
      }
      const items: ZipItem[] = [];
      const taken: string[] = [];
      for (const root of roots) {
        const rootName = uniqueName(safeName(root.name), taken, root.kind === 'file');
        taken.push(rootName);
        const inside = subtreeIds(all, root.id);
        for (const entry of all.filter((e) => inside.has(e.id))) {
          const chain = pathTo(all, entry.id);
          const below = chain.slice(chain.findIndex((e) => e.id === root.id) + 1);
          const path = [rootName, ...below.map((e) => safeName(e.name))].join('/');
          items.push(entry.kind === 'folder'
            ? { path: `${path}/`, modified: entry.modified }
            : { path, modified: entry.modified, blob: await this.store.blob(entry.id) });
        }
      }
      saveBlob(await createZip(items), roots.length === 1 ? `${taken[0]}.zip` : 'local-drive.zip');
    });
  }

  async newFolder(): Promise<void> {
    const parent = this.currentId();
    const name = await this.askName({ title: 'New folder', action: 'Create', value: '' });
    if (!name) return;
    this.query.set('');
    if (this.starredView()) this.goTo(parent);
    await this.run(() => this.store.createFolder(name, parent));
  }

  async rename(entry: Entry): Promise<void> {
    const name = await this.askName({ title: 'Rename', action: 'Save', value: entry.name });
    if (name && name !== entry.name) await this.run(() => this.store.rename(entry.id, name));
  }

  async star(chosen: Entry[]): Promise<void> {
    const starred = !chosen.every((e) => e.starred);
    await this.run(() => this.store.setStarred(chosen.map((e) => e.id), starred));
  }

  async move(chosen: Entry[]): Promise<void> {
    const ref = this.dialog.open(MoveDialog, {
      data: { items: chosen, entries: this.store.entries() }, width: '420px', maxWidth: '95vw',
    });
    // Cancel returns nothing; a chosen target may have a null id (top level).
    const target: { id: string | null } | '' | undefined = await firstValueFrom(ref.afterClosed());
    if (!target) return;
    await this.run(async () => {
      await this.store.move(chosen.map((e) => e.id), target.id);
      this.clearSelection();
    });
  }

  async remove(chosen: Entry[]): Promise<void> {
    const subject = chosen.length === 1 ? `"${chosen[0].name}"` : `${chosen.length} items`;
    const nested = chosen.some((e) => e.kind === 'folder') ? ', including everything inside folders,' : '';
    const ref = this.dialog.open(ConfirmDialog, {
      data: `${subject}${nested} will be deleted. This cannot be undone.`, width: '420px', maxWidth: '95vw',
    });
    if ((await firstValueFrom(ref.afterClosed())) !== true) return;
    await this.run(async () => {
      await this.store.remove(chosen.map((e) => e.id));
      this.clearSelection();
    });
  }

  onPicked(input: HTMLInputElement): void {
    const items = Array.from(input.files ?? [], (file): UploadItem => ({
      // Set by the folder picker; empty for the file picker.
      dirs: file.webkitRelativePath.split('/').slice(0, -1),
      file,
    }));
    input.value = ''; // lets the same file be picked again
    void this.upload(items);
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
    const parent = this.currentId();
    // collectDropped reads the drop list before its first await, as the browser requires.
    void this.run(async () => this.upload(await collectDropped(data), parent));
  }

  async protect(): Promise<void> {
    await this.run(async () => {
      const granted = await this.store.requestPersistence();
      this.notify(granted
        ? 'The browser will keep this data even when disk space is low.'
        : 'The browser declined persistent storage. Keep backups of important files.');
    });
  }

  private async upload(items: UploadItem[], parent = this.currentId()): Promise<void> {
    if (!items.length || this.busy()) return;
    this.query.set('');
    this.clearSelection();
    if (this.starredView()) this.goTo(parent);
    this.busy.set(true);
    await this.run(async () => {
      const { saved, failed, full } = await this.store.importItems(items, parent);
      const added = `Added ${saved} ${saved === 1 ? 'file' : 'files'}`;
      this.notify(full ? `${added}. Browser storage is full, so the upload stopped.`
        : failed ? `${added}. ${failed} could not be saved.`
        : saved ? added : 'Folder added');
    });
    this.busy.set(false);
  }

  private askName(data: NameDialogData): Promise<string | undefined> {
    const ref = this.dialog.open(NameDialog, { data, width: '420px' });
    return firstValueFrom(ref.afterClosed());
  }

  private async run(action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
    } catch (error) {
      const err = error as { name?: string; message?: string } | null;
      this.notify(err?.name === 'QuotaExceededError'
        ? 'Not enough browser storage space.'
        : err?.message || 'Something went wrong.');
    }
  }

  private notify(message: string): void {
    this.snack.open(message, 'OK', { duration: 5000 });
  }
}

function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function readPref(key: string): string | null {
  try { return localStorage.getItem(`local-drive.${key}`); } catch { return null; }
}

function writePref(key: string, value: string): void {
  try { localStorage.setItem(`local-drive.${key}`, value); } catch { /* preference only */ }
}
