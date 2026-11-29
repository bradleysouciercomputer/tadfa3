import type { UploadItem } from './models';

/**
 * Turns a drag-and-drop into upload items, walking into folders.
 * The browser empties the drop list after the event, so it is read before any await.
 */
export function collectDropped(data: DataTransfer): Promise<UploadItem[]> {
  const roots = Array.from(data.items)
    .filter((item) => item.kind === 'file')
    .map((item) => ({ entry: item.webkitGetAsEntry?.() ?? null, file: item.getAsFile() }));

  return (async () => {
    const result: UploadItem[] = [];
    for (const { entry, file } of roots) {
      if (entry?.isDirectory) await walk(entry as FileSystemDirectoryEntry, [], result);
      else if (file) result.push({ dirs: [], file });
    }
    return result;
  })();
}

async function walk(folder: FileSystemDirectoryEntry, above: string[], result: UploadItem[]): Promise<void> {
  const dirs = [...above, folder.name];
  const reader = folder.createReader();
  const children: FileSystemEntry[] = [];
  // readEntries returns results in batches and an empty batch when finished.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((ok, fail) => reader.readEntries(ok, fail));
    if (!batch.length) break;
    children.push(...batch);
  }
  if (!children.length) result.push({ dirs });
  for (const child of children) {
    if (child.isDirectory) {
      await walk(child as FileSystemDirectoryEntry, dirs, result);
    } else {
      const file = await new Promise<File>((ok, fail) => (child as FileSystemFileEntry).file(ok, fail));
      result.push({ dirs, file });
    }
  }
}
