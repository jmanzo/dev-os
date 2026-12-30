import { existsSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, sep } from 'node:path';
import { checkDocumentPath, checkFolder } from '../core/work/paths.ts';
import type { FolderProblem, PathProblem } from '../core/work/paths.ts';

export type FolderOnDisk = 'not_found' | 'not_a_directory';
export type DocumentOnDisk = 'outside_folder' | 'not_found' | 'not_a_file';

export function folderOnDisk(path: string): FolderOnDisk | undefined {
  if (!existsSync(path)) return 'not_found';
  return statSync(path).isDirectory() ? undefined : 'not_a_directory';
}

function realPath(path: string): string {
  let existing = path;
  const missing: string[] = [];
  while (!existsSync(existing)) {
    missing.unshift(basename(existing));
    const parent = dirname(existing);
    if (parent === existing) break;
    existing = parent;
  }
  return join(realpathSync(existing), ...missing);
}

export function documentOnDisk(folder: string, path: string): DocumentOnDisk | undefined {
  const full = join(folder, path);
  if (!realPath(full).startsWith(realPath(folder) + sep)) return 'outside_folder';
  if (!existsSync(full)) return 'not_found';
  return statSync(full).isFile() ? undefined : 'not_a_file';
}

export function checkFolderOnMac(path: string): FolderProblem | FolderOnDisk | undefined {
  return checkFolder(path) ?? folderOnDisk(path);
}

export function checkDocumentOnMac(folder: string, path: string): PathProblem | DocumentOnDisk | undefined {
  return checkDocumentPath(folder, path) ?? documentOnDisk(folder, path);
}
