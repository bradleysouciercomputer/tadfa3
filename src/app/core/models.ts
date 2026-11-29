export interface Entry {
  id: string;
  parentId: string | null; // null = top level
  kind: 'file' | 'folder';
  name: string;
  size: number;
  type: string;
  modified: number;
  starred?: boolean;
}

export interface UploadItem {
  dirs: string[]; // folders to create, relative to where the upload started
  file?: File; // omitted for an empty folder
}
