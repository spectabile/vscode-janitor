import * as vscode from 'vscode';
import { detectInstalls } from './paths';
import { scanAll } from './scanner';
import { cleanTarget } from './cleaner';
import { ScanResult } from './types';
import { showCleanPanel, buildCleanPanelHtml, showDiskUsagePanel, createCleanPanelShell, disposeCleanPanel, disposeDiskUsagePanel } from './webview';

let statusBarItem: vscode.StatusBarItem | undefined;
let _extensionUri: vscode.Uri;

export function activate(context: vscode.ExtensionContext): void {
  _extensionUri = context.extensionUri;
  statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBarItem.command = 'maintenanceButler.clean';
  statusBarItem.tooltip = 'Maintenance Butler: Click to open cleaner';
  context.subscriptions.push(statusBarItem);

  context.subscriptions.push(
    vscode.commands.registerCommand('maintenanceButler.clean', runClean),
    vscode.commands.registerCommand('maintenanceButler.showDiskUsage', runShowDiskUsage)
  );

  if (vscode.workspace.getConfiguration('maintenanceButler').get<boolean>('showStatusBar', true)) {
    refreshStatusBar();
  }

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(e => {
      if (!e.affectsConfiguration('maintenanceButler.showStatusBar')) return;
      if (vscode.workspace.getConfiguration('maintenanceButler').get<boolean>('showStatusBar', true)) {
        refreshStatusBar();
      } else {
        statusBarItem?.hide();
      }
    })
  );
}

export function deactivate(): void {}

// ---------------------------------------------------------------------------

async function refreshStatusBar(): Promise<void> {
  if (!statusBarItem) return;
  const installs = detectInstalls();
  if (installs.length === 0) {
    statusBarItem.hide();
    return;
  }
  statusBarItem.text = '$(maintenance-butler-icon) …';
  statusBarItem.show();
  try {
    const results = await scanAll(installs);
    const total = results.reduce((sum, r) => sum + r.sizeBytes, 0);
    statusBarItem.text = total > 0 ? `$(maintenance-butler-icon) ${formatBytes(total)}` : '$(maintenance-butler-icon) Clean';
  } catch {
    statusBarItem.hide();
  }
}

async function runClean(): Promise<void> {
  const installs = detectInstalls();
  if (installs.length === 0) {
    vscode.window.showWarningMessage(
      'Maintenance Butler: No VS Code installations found. Check the portableDataPath setting.'
    );
    return;
  }

  createCleanPanelShell(_extensionUri);
  disposeDiskUsagePanel();

  let results: ScanResult[] = [];
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'Maintenance Butler: Scanning…', cancellable: false },
    async () => { results = await scanAll(installs); }
  );

  const config = vscode.workspace.getConfiguration('maintenanceButler');
  const multiInstall = installs.length > 1;

  if (results.every(r => r.sizeBytes === 0 && r.itemCount === 0)) {
    disposeCleanPanel();
    vscode.window.showInformationMessage('Maintenance Butler: Nothing to clean, already tidy!');
    return;
  }

  void showCleanPanel(results, config, multiInstall, _extensionUri, {
    onClean: async (selection, panel) => {
      const { selected: selectedResults, workspaceStorageMap } = selection;

      const confirmPermanentDelete: boolean = config.get('confirmPermanentDelete', true);
      if (confirmPermanentDelete) {
        const permanent = selectedResults.filter(r => r.target.risk === 'permanent' && !!r.target.warning);
        if (permanent.length > 0) {
          const lines = permanent.map(r => {
            const note = r.target.warning ?? 'Permanently deleted - cannot be recovered.';
            return `• ${r.target.label}: ${note}`;
          }).join('\n');
          const choice = await vscode.window.showWarningMessage(
            `WARNING: Permanent deletion!\n\nThe following cannot be recovered after cleaning:\n\n${lines}\n\nAre you sure you want to continue?`,
            { modal: true },
            'Yes, delete permanently'
          );
          if (choice !== 'Yes, delete permanently') {
            panel.webview.postMessage({ type: 'cleanCancelled' });
            return;
          }
        }
      }

      panel.webview.postMessage({ type: 'cleanStart' });

      let totalFreed = 0;
      const allErrors: string[] = [];

      for (const scanResult of selectedResults) {
        const itemKey = `${scanResult.target.id}:${scanResult.install.name}`;
        const pickerPaths = workspaceStorageMap?.[itemKey];
        let effectiveScanResult = scanResult;
        if (pickerPaths?.length) {
          if (scanResult.target.cleanMode === 'history-workspace-picker') {
            const allHashFolders: string[] = [];
            for (const entry of scanResult.workspaceEntries ?? []) {
              if (pickerPaths.includes(entry.storagePath) && entry.hashFolders?.length) {
                allHashFolders.push(...entry.hashFolders);
              }
            }
            if (allHashFolders.length) {
              effectiveScanResult = { ...scanResult, paths: allHashFolders };
            }
          } else {
            effectiveScanResult = { ...scanResult, paths: pickerPaths };
          }
        }
        const result = await cleanTarget(effectiveScanResult);
        totalFreed += result.bytesFreed;
        allErrors.push(...result.errors);
      }

      panel.webview.postMessage({ type: 'cleanDone', bytesFreed: totalFreed, errors: allErrors });
      refreshStatusBar();
    },

    onRescan: async (panel, rememberedState) => {
      let newResults: ScanResult[] = [];
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'Maintenance Butler: Scanning…', cancellable: false },
        async () => { newResults = await scanAll(installs); }
      );
      const newConfig = vscode.workspace.getConfiguration('maintenanceButler');
      panel.webview.html = buildCleanPanelHtml(newResults, newConfig, multiInstall, rememberedState);
    },
  });
}

// ---------------------------------------------------------------------------

async function runShowDiskUsage(): Promise<void> {
  const installs = detectInstalls();
  if (installs.length === 0) {
    vscode.window.showWarningMessage('Maintenance Butler: No VS Code installations found.');
    return;
  }

  let results: ScanResult[] = [];
  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'Maintenance Butler: Scanning…', cancellable: false },
    async () => { results = await scanAll(installs); }
  );

  showDiskUsagePanel(results, installs, _extensionUri, () => {
    vscode.commands.executeCommand('maintenanceButler.clean');
  });
}

// ---------------------------------------------------------------------------

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
