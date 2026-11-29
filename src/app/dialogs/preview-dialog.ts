import { Component, DestroyRef, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { previewKind } from '../core/file-utils';
import type { Entry } from '../core/models';

export interface PreviewDialogData { entry: Entry; blob: Blob; }

const TEXT_LIMIT = 200_000;

@Component({
  selector: 'app-preview-dialog',
  imports: [MatButtonModule, MatDialogModule],
  template: `
    <h2 mat-dialog-title>{{ data.entry.name }}</h2>
    <mat-dialog-content>
      @switch (failed() ? 'none' : kind) {
        @case ('image') { <img [src]="url" [alt]="data.entry.name" (error)="failed.set(true)"> }
        @case ('video') { <video [src]="url" controls (error)="failed.set(true)"></video> }
        @case ('audio') { <audio [src]="url" controls (error)="failed.set(true)"></audio> }
        @case ('pdf') { <iframe [src]="pdfUrl" title="PDF preview"></iframe> }
        @case ('text') { <pre>{{ text() }}</pre> }
        @default { <p>This file cannot be previewed. Download it to open it.</p> }
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton mat-dialog-close>Close</button>
      <button matButton="filled" [mat-dialog-close]="'download'">Download</button>
    </mat-dialog-actions>
  `,
  styles: `
    h2 { overflow-wrap: anywhere; }
    img, video { display: block; max-width: 100%; max-height: 60vh; margin: auto; }
    audio { width: 100%; }
    iframe { width: 100%; height: 60vh; border: 0; }
    pre { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; }
  `,
})
export class PreviewDialog {
  readonly data = inject<PreviewDialogData>(MAT_DIALOG_DATA);
  readonly kind = previewKind(this.data.entry.type, this.data.entry.name);
  readonly text = signal('Loading…');
  readonly failed = signal(false);
  readonly url: string;
  readonly pdfUrl: SafeResourceUrl | null = null;

  constructor() {
    // The PDF type is forced so the iframe can never treat stored content as HTML.
    const blob = this.kind === 'pdf'
      ? new Blob([this.data.blob], { type: 'application/pdf' })
      : this.data.blob;
    this.url = URL.createObjectURL(blob);
    if (this.kind === 'pdf') {
      this.pdfUrl = inject(DomSanitizer).bypassSecurityTrustResourceUrl(this.url);
    }
    if (this.kind === 'text') {
      const cut = this.data.blob.size > TEXT_LIMIT;
      this.data.blob.slice(0, TEXT_LIMIT).text().then(
        (t) => this.text.set(cut ? `${t}\n\n… preview truncated` : t),
        () => this.text.set('Could not read this file.'),
      );
    }
    inject(DestroyRef).onDestroy(() => URL.revokeObjectURL(this.url));
  }
}
