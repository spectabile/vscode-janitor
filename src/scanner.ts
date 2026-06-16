import * as fs from 'fs/promises';
import * as fsSync from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { VSCodeInstall, TargetDef, ScanResult, WorkspaceEntry } from './types';
import { TARGETS } from './targets';

export async function scanAll(installs: VSCodeInstall[]): Promise<ScanResult[]> {
  const results: ScanResult[] = [];

  for (const install of installs) {
    for (const target of TARGETS) {
      const existingPaths = target.getPaths(install).filter(p => fsSync.existsSync(p));
      if (existingPaths.length === 0) {
        results.push({ target, install, paths: [], sizeBytes: 0, itemCount: 0 });
        continue;
      }

      let sizeBytes = 0;
      let itemCount = 0;
      let workspaceEntries: WorkspaceEntry[] | undefined;

      try {
        if (target.cleanMode === 'directory') {
          for (const p of existingPaths) {
            sizeBytes += await getDirSize(p);
          }
          itemCount = sizeBytes > 0 ? 1 : 0;
        } else if (target.cleanMode === 'extensions-cleanup') {
          const result = await scanExtensionsCleanup(existingPaths[0]);
          sizeBytes = result.sizeBytes;
          itemCount = result.count;
        } else if (target.cleanMode === 'orphaned-workspace-storage') {
          const currentPaths = getOpenWorkspacePaths();
          const entries = await findAllWorkspaceEntries(existingPaths[0], currentPaths);
          const orphaned = entries.filter(e => e.isOrphaned);
          for (const e of orphaned) sizeBytes += e.sizeBytes;
          itemCount = orphaned.length;
          workspaceEntries = orphaned;
        } else if (target.cleanMode === 'workspace-storage-picker') {
          const currentPaths = getOpenWorkspacePaths();
          const entries = await findAllWorkspaceEntries(existingPaths[0], currentPaths);
          const active = entries.filter(e => !e.isOrphaned);
          for (const e of active) sizeBytes += e.sizeBytes;
          itemCount = active.length;
          workspaceEntries = active;
        } else if (target.cleanMode === 'history-workspace-picker') {
          const wsStoragePath = path.join(install.userDataPath, 'User', 'workspaceStorage');
          const entries = await findHistoryByWorkspace(existingPaths[0], wsStoragePath);
          for (const e of entries) sizeBytes += e.sizeBytes;
          itemCount = entries.length;
          workspaceEntries = entries;
        }
      } catch {
        continue;
      }

      results.push({ target, install, paths: existingPaths, sizeBytes, itemCount, workspaceEntries });
    }
  }

  return results;
}

// --- Directory size ---

export async function getDirSize(dirPath: string): Promise<number> {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    const sizes = await Promise.all(
      entries.map(async (entry) => {
        const entryPath = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
          return getDirSize(entryPath);
        }
        const stat = await fs.stat(entryPath).catch(() => null);
        return stat ? stat.size : 0;
      })
    );
    return sizes.reduce((sum, n) => sum + n, 0);
  } catch {
    return 0;
  }
}

// --- Duplicate extensions ---

export interface ExtensionVersion {
  folderName: string;
  publisher: string;
  name: string;
  version: string;
  platform: string;
}

export async function groupExtensionsByName(
  extensionsPath: string
): Promise<Map<string, ExtensionVersion[]>> {
  const groups = new Map<string, ExtensionVersion[]>();
  try {
    const entries = await fs.readdir(extensionsPath, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const parsed = parseExtensionFolderName(entry.name);
      if (!parsed) continue;
      const key = `${parsed.publisher}.${parsed.name}@${parsed.platform}`;
      const group = groups.get(key) ?? [];
      group.push(parsed);
      groups.set(key, group);
    }
  } catch {
    // ignore
  }
  return groups;
}

export async function scanExtensionsCleanup(
  extensionsPath: string
): Promise<{ sizeBytes: number; count: number }> {
  const pathsToRemove = new Set<string>();

  // Old versions (duplicates) - keep only the newest of each publisher.name
  const groups = await groupExtensionsByName(extensionsPath);
  for (const versions of groups.values()) {
    if (versions.length <= 1) continue;
    versions.sort((a, b) => compareVersions(b.version, a.version));
    for (const old of versions.slice(1)) {
      pathsToRemove.add(path.join(extensionsPath, old.folderName));
    }
  }

  // Obsolete file entries - folders VS Code itself wants removed
  const obsoleteFile = path.join(extensionsPath, '.obsolete');
  try {
    const content = await fs.readFile(obsoleteFile, 'utf8');
    const obsolete: Record<string, boolean> = JSON.parse(content);
    for (const [folderName, shouldRemove] of Object.entries(obsolete)) {
      if (!shouldRemove) continue;
      const folderPath = path.join(extensionsPath, folderName);
      if (fsSync.existsSync(folderPath)) pathsToRemove.add(folderPath);
    }
  } catch {
    // No .obsolete file or unreadable
  }

  let sizeBytes = 0;
  for (const p of pathsToRemove) {
    if (fsSync.existsSync(p)) sizeBytes += await getDirSize(p);
  }
  return { sizeBytes, count: pathsToRemove.size };
}

export async function scanDuplicateExtensions(
  extensionsPath: string
): Promise<{ sizeBytes: number; count: number }> {
  const groups = await groupExtensionsByName(extensionsPath);
  let sizeBytes = 0;
  let count = 0;
  for (const versions of groups.values()) {
    if (versions.length <= 1) continue;
    versions.sort((a, b) => compareVersions(b.version, a.version));
    for (const old of versions.slice(1)) {
      sizeBytes += await getDirSize(path.join(extensionsPath, old.folderName));
      count++;
    }
  }
  return { sizeBytes, count };
}

// --- Obsolete extensions ---

async function scanObsolete(
  extensionsPath: string
): Promise<{ sizeBytes: number; count: number }> {
  const obsoleteFile = path.join(extensionsPath, '.obsolete');
  try {
    const content = await fs.readFile(obsoleteFile, 'utf8');
    const obsolete: Record<string, boolean> = JSON.parse(content);
    let sizeBytes = 0;
    let count = 0;
    for (const [folderName, shouldRemove] of Object.entries(obsolete)) {
      if (!shouldRemove) continue;
      const folderPath = path.join(extensionsPath, folderName);
      if (fsSync.existsSync(folderPath)) {
        sizeBytes += await getDirSize(folderPath);
        count++;
      }
    }
    return { sizeBytes, count };
  } catch {
    return { sizeBytes: 0, count: 0 };
  }
}

// --- Orphaned workspace storage ---

export async function findOrphanedWorkspaceFolders(storagePath: string): Promise<string[]> {
  const orphans: string[] = [];
  try {
    const entries = await fs.readdir(storagePath, { withFileTypes: true });
    await Promise.all(
      entries.map(async (entry) => {
        if (!entry.isDirectory()) return;
        const entryPath = path.join(storagePath, entry.name);
        const workspaceJson = path.join(entryPath, 'workspace.json');
        try {
          const content = await fs.readFile(workspaceJson, 'utf8');
          const data: Record<string, unknown> = JSON.parse(content);
          const raw = data['folder'] ?? data['configuration'] ?? data['workspace'];

          let rawUri: string | null = null;
          if (typeof raw === 'string') {
            rawUri = raw;
          } else if (typeof raw === 'object' && raw !== null) {
            const obj = raw as Record<string, unknown>;
            if (typeof obj['uri'] === 'string') {
              rawUri = obj['uri'];
            } else if (typeof obj['external'] === 'string') {
              rawUri = obj['external'];
            } else if (typeof obj['scheme'] === 'string' && typeof obj['path'] === 'string') {
              const auth = typeof obj['authority'] === 'string' ? obj['authority'] : '';
              rawUri = `${obj['scheme']}://${auth}${obj['path']}`;
            }
          }
          if (!rawUri) return;

          const normalized = uriToPath(rawUri);
          if (normalized && !fsSync.existsSync(normalized)) {
            orphans.push(entryPath);
          }
        } catch {
          // Unreadable or missing workspace.json - skip to avoid false positives
        }
      })
    );
  } catch {
    // ignore
  }
  return orphans;
}

// --- All workspace entries (for picker) ---

function getOpenWorkspacePaths(): string[] {
  const paths: string[] = [];
  vscode.workspace.workspaceFolders?.forEach(f => paths.push(f.uri.fsPath.toLowerCase()));
  if (vscode.workspace.workspaceFile) paths.push(vscode.workspace.workspaceFile.fsPath.toLowerCase());
  return paths;
}

export async function findAllWorkspaceEntries(
  storagePath: string,
  excludePaths: string[] = []
): Promise<WorkspaceEntry[]> {
  const entries: WorkspaceEntry[] = [];
  try {
    const dirs = (await fs.readdir(storagePath, { withFileTypes: true }))
      .filter(d => d.isDirectory());

    // Process in batches: launching 600+ concurrent getDirSize calls overwhelms
    // the Windows I/O queue, causing most to silently return 0.
    const BATCH = 32;
    for (let i = 0; i < dirs.length; i += BATCH) {
      await Promise.all(
        dirs.slice(i, i + BATCH).map(async (dir) => {
          const entryPath = path.join(storagePath, dir.name);
          const workspaceJson = path.join(entryPath, 'workspace.json');
          // Always measure size regardless of workspace.json readability
          const sizeBytes = await getDirSize(entryPath);

          let projectPath: string;
          let isOrphaned: boolean;

          try {
            const content = await fs.readFile(workspaceJson, 'utf8');
            const data: Record<string, unknown> = JSON.parse(content);
            const raw = data['folder'] ?? data['configuration'] ?? data['workspace'];

            // VS Code serializes URIs as plain strings (old) or as vscode.Uri objects
            // (new). Objects carry the string form in 'external', or can be reconstructed
            // from 'scheme'+'path'. If no string can be extracted, treat as active/remote
            // (same as non-file: URIs) rather than orphaned - we simply can't verify it.
            let rawUri: string | null = null;
            if (typeof raw === 'string') {
              rawUri = raw;
            } else if (typeof raw === 'object' && raw !== null) {
              const obj = raw as Record<string, unknown>;
              if (typeof obj['uri'] === 'string') {
                rawUri = obj['uri'];
              } else if (typeof obj['external'] === 'string') {
                rawUri = obj['external'];
              } else if (typeof obj['scheme'] === 'string' && typeof obj['path'] === 'string') {
                const auth = typeof obj['authority'] === 'string' ? obj['authority'] : '';
                rawUri = `${obj['scheme']}://${auth}${obj['path']}`;
              }
            }

            if (!raw) {
              projectPath = '(empty workspace.json)';
              isOrphaned = true;
            } else if (!rawUri) {
              // Object URI in unrecognized format - cannot verify, treat as active
              projectPath = '(unverifiable workspace)';
              isOrphaned = false;
            } else {
              const filePath = uriToPath(rawUri);
              if (filePath) {
                if (excludePaths.includes(filePath.toLowerCase())) return;
                isOrphaned = !fsSync.existsSync(filePath);
                projectPath = filePath;
              } else {
                // Non-file: URI - remote workspace (WSL, SSH, container, Codespace…)
                projectPath = rawUri;
                isOrphaned = false;
              }
            }
          } catch {
            projectPath = '(no workspace data)';
            isOrphaned = true;
          }

          entries.push({ storagePath: entryPath, projectPath, isOrphaned, sizeBytes });
        })
      );
    }
  } catch {
    // ignore
  }
  return entries;
}

// --- History by workspace ---

export async function findHistoryByWorkspace(
  historyPath: string,
  workspaceStoragePath: string
): Promise<WorkspaceEntry[]> {
  const knownWorkspaces = await buildKnownWorkspacePaths(workspaceStoragePath);
  const groups = new Map<string, { hashFolders: string[]; sizeBytes: number }>();

  try {
    const topEntries = await fs.readdir(historyPath, { withFileTypes: true });
    const BATCH = 32;

    for (let i = 0; i < topEntries.length; i += BATCH) {
      await Promise.all(
        topEntries.slice(i, i + BATCH).map(async (entry) => {
          if (!entry.isDirectory()) return;
          const hashPath = path.join(historyPath, entry.name);
          const entriesJson = path.join(hashPath, 'entries.json');
          let workspaceKey = '(no workspace)';

          try {
            const content = await fs.readFile(entriesJson, 'utf8');
            const data = JSON.parse(content) as Record<string, unknown>;
            const resource = data['resource'];
            if (typeof resource === 'string') {
              const filePath = uriToPath(resource);
              if (filePath) {
                workspaceKey = matchWorkspaceRoot(filePath, knownWorkspaces)
                  ?? deriveProjectRoot(filePath)
                  ?? workspaceKey;
              }
            }
          } catch {
            // Unreadable entries.json - stays in (no workspace)
          }

          const size = await getDirSize(hashPath);
          const group = groups.get(workspaceKey) ?? { hashFolders: [], sizeBytes: 0 };
          group.hashFolders.push(hashPath);
          group.sizeBytes += size;
          groups.set(workspaceKey, group);
        })
      );
    }
  } catch {
    // ignore
  }

  const entries: WorkspaceEntry[] = [];
  for (const [projectPath, { hashFolders, sizeBytes }] of groups) {
    const isKnown = projectPath !== '(no workspace)';
    entries.push({
      storagePath: projectPath,
      projectPath,
      isOrphaned: isKnown && !fsSync.existsSync(projectPath),
      sizeBytes,
      hashFolders,
    });
  }

  return entries.sort((a, b) => b.sizeBytes - a.sizeBytes);
}

async function buildKnownWorkspacePaths(workspaceStoragePath: string): Promise<string[]> {
  const known: string[] = [];
  try {
    const dirs = await fs.readdir(workspaceStoragePath, { withFileTypes: true });
    await Promise.all(
      dirs.map(async (dir) => {
        if (!dir.isDirectory()) return;
        const wsJson = path.join(workspaceStoragePath, dir.name, 'workspace.json');
        try {
          const content = await fs.readFile(wsJson, 'utf8');
          const data = JSON.parse(content) as Record<string, unknown>;
          const raw = data['folder'] ?? data['configuration'] ?? data['workspace'];
          let rawUri: string | null = null;
          if (typeof raw === 'string') {
            rawUri = raw;
          } else if (typeof raw === 'object' && raw !== null) {
            const obj = raw as Record<string, unknown>;
            if (typeof obj['external'] === 'string') rawUri = obj['external'];
            else if (typeof obj['uri'] === 'string') rawUri = obj['uri'];
            else if (typeof obj['scheme'] === 'string' && typeof obj['path'] === 'string') {
              const auth = typeof obj['authority'] === 'string' ? obj['authority'] : '';
              rawUri = `${obj['scheme']}://${auth}${obj['path']}`;
            }
          }
          if (!rawUri) return;
          const p = uriToPath(rawUri);
          if (p) known.push(p);
        } catch { /* skip */ }
      })
    );
  } catch { /* ignore */ }
  return known.sort((a, b) => b.length - a.length);
}

function matchWorkspaceRoot(filePath: string, workspaces: string[]): string | null {
  const fp = filePath.toLowerCase().replace(/\\/g, '/');
  for (const ws of workspaces) {
    const lower = ws.toLowerCase().replace(/\\/g, '/');
    if (fp.startsWith(lower + '/') || fp === lower) {
      return ws;
    }
  }
  return null;
}

function deriveProjectRoot(filePath: string): string | null {
  const parts = filePath.replace(/\\/g, '/').split('/');
  // Windows path: ["d:", "web", "squarelabel-cms", "src", "file.ts"] -> "d:/web/squarelabel-cms"
  if (/^[a-zA-Z]:$/.test(parts[0])) {
    return parts.length >= 3 ? `${parts[0]}/${parts[1]}/${parts[2]}` : null;
  }
  // Mac/Linux path: ["", "Users", "sorin", "projects", "myapp", "file.ts"] -> "/Users/sorin/projects/myapp"
  return parts.length >= 6 ? `/${parts[1]}/${parts[2]}/${parts[3]}/${parts[4]}` : null;
}

// --- Helpers ---

function parseExtensionFolderName(folderName: string): ExtensionVersion | null {
  // Matches: publisher.name-1.2.3  or  publisher.name-1.2.3-win32-x64
  const match = folderName.match(
    /^(.+?)-(\d+\.\d+\.\d+(?:-[a-zA-Z0-9.]+)?)(?:-([a-zA-Z0-9]+-[a-zA-Z0-9]+))?$/
  );
  if (!match) return null;
  const fullName = match[1];
  const dotIndex = fullName.indexOf('.');
  if (dotIndex === -1) return null;
  return {
    folderName,
    publisher: fullName.substring(0, dotIndex),
    name: fullName.substring(dotIndex + 1),
    version: match[2],
    platform: match[3] ?? '',
  };
}

export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => v.split('-')[0].split('.').map(Number);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function uriToPath(uri: string): string | null {
  try {
    // Handles file:///C:/... (Windows) and file:///home/... (Linux/Mac)
    const url = new URL(uri);
    if (url.protocol !== 'file:') return null;
    let p = decodeURIComponent(url.pathname);
    // On Windows, URL pathname starts with /C:/ - strip leading slash
    if (process.platform === 'win32' && /^\/[A-Za-z]:/.test(p)) {
      p = p.substring(1);
    }
    return p;
  } catch {
    return null;
  }
}
