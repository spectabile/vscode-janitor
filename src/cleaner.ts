import * as fs from 'fs/promises';
import * as fsSync from 'fs';
import * as path from 'path';
import { ScanResult, CleanResult } from './types';
import {
  getDirSize,
  groupExtensionsByName,
  compareVersions,
} from './scanner';

export async function cleanTarget(result: ScanResult): Promise<CleanResult> {
  const outcome: CleanResult = { bytesFreed: 0, itemsDeleted: 0, errors: [] };

  for (const targetPath of result.paths) {
    if (!fsSync.existsSync(targetPath)) continue;
    try {
      switch (result.target.cleanMode) {
        case 'directory':
          await rmBestEffort(targetPath, outcome);
          outcome.itemsDeleted++;
          break;
        case 'duplicate-extensions':
          await cleanDuplicates(targetPath, outcome);
          break;
        case 'obsolete':
          await cleanObsolete(targetPath, outcome);
          break;
        case 'orphaned-workspace-storage':
          outcome.bytesFreed += await getDirSize(targetPath);
          await fs.rm(targetPath, { recursive: true, force: true });
          outcome.itemsDeleted++;
          break;
        case 'workspace-storage-picker':
          // paths are individual hash folders resolved by the secondary picker
          outcome.bytesFreed += await getDirSize(targetPath);
          await fs.rm(targetPath, { recursive: true, force: true });
          outcome.itemsDeleted++;
          break;
        case 'history-workspace-picker':
          outcome.bytesFreed += await getDirSize(targetPath);
          await fs.rm(targetPath, { recursive: true, force: true });
          outcome.itemsDeleted++;
          break;
      }
    } catch (err) {
      outcome.errors.push(`${path.basename(targetPath)}: ${String(err)}`);
    }
  }

  return outcome;
}

async function cleanDuplicates(extensionsPath: string, outcome: CleanResult): Promise<void> {
  const groups = await groupExtensionsByName(extensionsPath);
  for (const versions of groups.values()) {
    if (versions.length <= 1) continue;
    versions.sort((a, b) => compareVersions(b.version, a.version));
    for (const old of versions.slice(1)) {
      const oldPath = path.join(extensionsPath, old.folderName);
      try {
        outcome.bytesFreed += await getDirSize(oldPath);
        await fs.rm(oldPath, { recursive: true, force: true });
        outcome.itemsDeleted++;
      } catch (err) {
        outcome.errors.push(`${old.folderName}: ${String(err)}`);
      }
    }
  }
}

async function cleanObsolete(extensionsPath: string, outcome: CleanResult): Promise<void> {
  const obsoleteFile = path.join(extensionsPath, '.obsolete');
  try {
    const content = await fs.readFile(obsoleteFile, 'utf8');
    const obsolete: Record<string, boolean> = JSON.parse(content);
    for (const [folderName, shouldRemove] of Object.entries(obsolete)) {
      if (!shouldRemove) continue;
      const folderPath = path.join(extensionsPath, folderName);
      if (fsSync.existsSync(folderPath)) {
        outcome.bytesFreed += await getDirSize(folderPath);
        await fs.rm(folderPath, { recursive: true, force: true });
        outcome.itemsDeleted++;
      }
    }
    await fs.unlink(obsoleteFile);
    outcome.itemsDeleted++;
  } catch {
    // No .obsolete file or nothing to process - not an error
  }
}


async function rmBestEffort(dirPath: string, outcome: CleanResult): Promise<void> {
  let entries: import('fs').Dirent[];
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const entryPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      await rmBestEffort(entryPath, outcome);
      try { await fs.rmdir(entryPath); } catch { /* not empty or locked */ }
    } else {
      try {
        const stat = await fs.stat(entryPath).catch(() => null);
        await fs.unlink(entryPath);
        if (stat) outcome.bytesFreed += stat.size;
      } catch (err: any) {
        if (err?.code !== 'EBUSY' && err?.code !== 'EPERM' && err?.code !== 'EACCES') {
          outcome.errors.push(`${entry.name}: ${String(err)}`);
        }
        // EBUSY / EPERM / EACCES = file locked by running VS Code - skip silently
      }
    }
  }
  try { await fs.rmdir(dirPath); } catch { /* not empty - fine */ }
}

