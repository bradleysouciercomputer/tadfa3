export interface Entry {
  id: string;
  parentId: string | null; // null = top level
  kind: 'file' | 'folder';
  name: string;
  size: number;
  type: string;
  modified: number;
}
