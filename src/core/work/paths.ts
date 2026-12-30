import { isAbsolute, normalize } from 'node:path/posix';

export type FolderProblem = 'not_absolute' | 'not_normalized';
export type PathProblem = 'absolute_path' | 'parent_segment' | 'not_normalized' | 'outside_folder';

export function checkFolder(path: string): FolderProblem | undefined {
  if (!isAbsolute(path)) return 'not_absolute';
  if (path !== '/' && (normalize(path) !== path || path.endsWith('/'))) return 'not_normalized';
  return undefined;
}

export function checkDocumentPath(folder: string, path: string): PathProblem | undefined {
  if (isAbsolute(path)) return 'absolute_path';
  const segments = path.split('/');
  if (segments.includes('..')) return 'parent_segment';
  if (segments.some((segment) => segment === '' || segment === '.') || normalize(path) !== path) return 'not_normalized';
  const base = normalize(folder).replace(/\/+$/, '');
  return normalize(`${base}/${path}`).startsWith(`${base}/`) ? undefined : 'outside_folder';
}
