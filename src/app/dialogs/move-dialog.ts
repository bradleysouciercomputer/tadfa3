import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { pathTo, subtreeIds } from '../core/file-utils';
import type { Entry } from '../core/models';

export interface MoveDialogData { items: Entry[]; entries: Entry[]; }

@Component({
  selector: 'app-move-dialog',
  imports: [MatButtonModule, MatDialogModule, MatIconModule, MatListModule],
  template: `
    <h2 mat-dialog-title>{{ title }}</h2>
    <mat-dialog-content>
      <mat-nav-list>
        @for (target of targets; track target.id) {
          <button mat-list-item type="button" [disabled]="isCurrent(target.id)"
                  [mat-dialog-close]="target">
            <mat-icon matListItemIcon>folder</mat-icon>
            <span matListItemTitle>{{ target.label }}</span>
          </button>
        }
      </mat-nav-list>
      @if (targets.length === 1 && isCurrent(null)) {
        <p>There is nowhere else to move this yet. Create a folder first.</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton mat-dialog-close>Cancel</button>
    </mat-dialog-actions>
  `,
})
export class MoveDialog {
  readonly data = inject<MoveDialogData>(MAT_DIALOG_DATA);
  readonly targets: { id: string | null; label: string }[];

  readonly title: string;

  isCurrent(id: string | null): boolean {
    return this.data.items.every((item) => item.parentId === id);
  }

  constructor() {
    const { items, entries } = this.data;
    this.title = items.length === 1 ? `Move "${items[0].name}"` : `Move ${items.length} items`;
    const blocked = new Set(items.flatMap((item) => [...subtreeIds(entries, item.id)]));
    const folders = entries
      .filter((e) => e.kind === 'folder' && !blocked.has(e.id))
      .map((e) => ({ id: e.id, label: pathTo(entries, e.id).map((p) => p.name).join(' / ') }))
      .sort((a, b) => a.label.localeCompare(b.label));
    this.targets = [{ id: null, label: 'My files' }, ...folders];
  }
}
