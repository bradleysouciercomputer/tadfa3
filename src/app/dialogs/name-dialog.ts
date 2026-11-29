import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';

export interface NameDialogData { title: string; action: string; value: string; }

@Component({
  selector: 'app-name-dialog',
  imports: [MatButtonModule, MatDialogModule, MatFormFieldModule, MatInputModule],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <form (submit)="submit($event)">
      <mat-dialog-content>
        <mat-form-field style="width: 100%">
          <mat-label>Name</mat-label>
          <input matInput cdkFocusInitial maxlength="200" autocomplete="off"
                 [value]="name()" (input)="name.set(field.value)" #field>
        </mat-form-field>
        @if (invalid()) {
          <p role="alert">Names cannot contain / or \\, or be "." or "..".</p>
        }
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button matButton type="button" mat-dialog-close>Cancel</button>
        <button matButton="filled" type="submit" [disabled]="!name().trim() || invalid()">{{ data.action }}</button>
      </mat-dialog-actions>
    </form>
  `,
})
export class NameDialog {
  readonly data = inject<NameDialogData>(MAT_DIALOG_DATA);
  private readonly ref = inject<MatDialogRef<NameDialog, string>>(MatDialogRef);
  readonly name = signal(this.data.value);

  readonly invalid = computed(() => /[\\/]/.test(this.name()) || /^\.\.?$/.test(this.name().trim()));

  submit(event: Event): void {
    event.preventDefault();
    const name = this.name().trim();
    if (name && !this.invalid()) this.ref.close(name);
  }
}
