import * as vscode from 'vscode';
import { ScanResult, VSCodeInstall } from './types';

export interface CleanSelection {
  selected: ScanResult[];
  workspaceStorageMap?: Record<string, string[]>;
}

interface SerializedItem {
  key: string;
  label: string;
  detail: string;
  sizeBytes: number;
  itemCount: number;
  risk: 'safe' | 'permanent';
  defaultChecked: boolean;
  isWorkspacePicker: boolean;
  pickerItemLabel?: string;
  workspaceEntries?: {
    storagePath: string;
    projectPath: string;
    isOrphaned: boolean;
    sizeBytes: number;
  }[];
}

export interface RememberedState {
  checked: string[];
  wsChecked: Record<string, string[]>;
}

export interface CleanPanelHandlers {
  onClean(selection: CleanSelection, panel: vscode.WebviewPanel): Promise<void>;
  onRescan(panel: vscode.WebviewPanel, rememberedState?: RememberedState): Promise<void>;
}

let activeCleanPanel: vscode.WebviewPanel | undefined;
let activeCleanMsgDisposable: vscode.Disposable | undefined;
let activeDiskUsagePanel: vscode.WebviewPanel | undefined;

function buildLoadingHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<style>
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  display: flex; align-items: center; justify-content: center;
  height: 100vh;
  font-family: var(--vscode-font-family);
  font-size: var(--vscode-font-size);
  color: var(--vscode-descriptionForeground);
  background: var(--vscode-editor-background);
}
</style>
</head>
<body>Scanning…</body>
</html>`;
}

export function createCleanPanelShell(extensionUri: vscode.Uri): void {
  if (activeCleanPanel) {
    activeCleanPanel.reveal(vscode.ViewColumn.One);
    return;
  }
  const panel = vscode.window.createWebviewPanel(
    'maintenanceButlerClean',
    'Maintenance Butler: Clean',
    vscode.ViewColumn.One,
    { enableScripts: true, retainContextWhenHidden: true }
  );
  panel.iconPath = new vscode.ThemeIcon('maintenance-butler-icon');
  if (!_fontUri) {
    _fontUri = panel.webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'images', 'font-icons', 'font-icons.woff')).toString();
    _cspSource = panel.webview.cspSource;
  }
  panel.webview.html = buildLoadingHtml();
  activeCleanPanel = panel;
  panel.onDidDispose(() => {
    activeCleanPanel = undefined;
    activeCleanMsgDisposable?.dispose();
    activeCleanMsgDisposable = undefined;
  });
}

export function disposeCleanPanel(): void {
  activeCleanPanel?.dispose();
}

export function disposeDiskUsagePanel(): void {
  activeDiskUsagePanel?.dispose();
}
let _fontUri = '';
let _cspSource = '';

function registerCleanPanelHandler(
  panel: vscode.WebviewPanel,
  results: ScanResult[],
  handlers: CleanPanelHandlers
): vscode.Disposable {
  return panel.webview.onDidReceiveMessage(async msg => {
    if (msg.type === 'clean') {
      const keySet = new Set<string>(msg.selected as string[]);
      const selected = results.filter(r => keySet.has(`${r.target.id}:${r.install.name}`));
      await handlers.onClean({ selected, workspaceStorageMap: msg.workspaceStorageMap }, panel);
    } else if (msg.type === 'cancel' || msg.type === 'close') {
      panel.dispose();
    } else if (msg.type === 'rescan') {
      const remembered: RememberedState | undefined = msg.rememberedChecked
        ? { checked: msg.rememberedChecked as string[], wsChecked: (msg.rememberedWsChecked ?? {}) as Record<string, string[]> }
        : undefined;
      await handlers.onRescan(panel, remembered);
    }
  });
}

export async function showCleanPanel(
  results: ScanResult[],
  config: vscode.WorkspaceConfiguration,
  multiInstall: boolean,
  extensionUri: vscode.Uri,
  handlers: CleanPanelHandlers
): Promise<void> {
  if (activeCleanPanel) {
    activeCleanMsgDisposable?.dispose();
    activeCleanPanel.webview.html = buildCleanPanelHtml(results, config, multiInstall);
    activeCleanPanel.reveal(vscode.ViewColumn.One);
    activeCleanMsgDisposable = registerCleanPanelHandler(activeCleanPanel, results, handlers);
    return;
  }

  const panel = vscode.window.createWebviewPanel(
    'maintenanceButlerClean',
    'Maintenance Butler: Clean',
    vscode.ViewColumn.One,
    { enableScripts: true, retainContextWhenHidden: true }
  );
  panel.iconPath = new vscode.ThemeIcon('maintenance-butler-icon');
  if (!_fontUri) {
    _fontUri = panel.webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'images', 'font-icons', 'font-icons.woff')).toString();
    _cspSource = panel.webview.cspSource;
  }
  panel.webview.html = buildCleanPanelHtml(results, config, multiInstall);
  activeCleanPanel = panel;
  activeCleanMsgDisposable = registerCleanPanelHandler(panel, results, handlers);

  return new Promise<void>(resolve => {
    panel.onDidDispose(() => {
      activeCleanPanel = undefined;
      activeCleanMsgDisposable = undefined;
      resolve();
    });
  });
}

export function buildCleanPanelHtml(
  results: ScanResult[],
  config: vscode.WorkspaceConfiguration,
  multiInstall: boolean,
  rememberedState?: RememberedState
): string {
  const totalBytes = results.reduce((sum, r) => sum + r.sizeBytes, 0);
  const nonce = generateNonce();
  const rememberedSet = rememberedState ? new Set(rememberedState.checked) : null;
  const serialized: SerializedItem[] = results.map(r => {
    const isEnabled: boolean = config.get(r.target.configKey, r.target.defaultEnabled);
    const installPrefix = multiInstall ? `[${r.install.name}] ` : '';
    const key = `${r.target.id}:${r.install.name}`;
    const item: SerializedItem = {
      key,
      label: `${installPrefix}${r.target.label}`,
      detail: r.target.detail,
      sizeBytes: r.sizeBytes,
      itemCount: r.itemCount,
      risk: r.target.risk,
      defaultChecked: rememberedSet ? rememberedSet.has(key) : isEnabled,
      isWorkspacePicker: r.workspaceEntries !== undefined,
      pickerItemLabel: r.target.cleanMode === 'history-workspace-picker' ? 'folder' : 'workspace',
    };
    if (item.isWorkspacePicker && r.workspaceEntries) {
      item.workspaceEntries = r.workspaceEntries.map(e => ({
        storagePath: e.storagePath,
        projectPath: e.projectPath,
        isOrphaned: e.isOrphaned,
        sizeBytes: e.sizeBytes,
      }));
    }
    return item;
  });
  const showDescriptions: boolean = config.get('showDescriptions', true);
  return buildHtml(serialized, totalBytes, nonce, rememberedState?.wsChecked, showDescriptions);
}

// ── Disk Usage Panel ──────────────────────────────────────────────────────

export function showDiskUsagePanel(
  results: ScanResult[],
  installs: VSCodeInstall[],
  extensionUri: vscode.Uri,
  onOpenClean: () => void
): void {
  if (activeDiskUsagePanel) {
    activeDiskUsagePanel.webview.html = buildDiskUsageHtml(results, installs);
    activeDiskUsagePanel.reveal(vscode.ViewColumn.One);
    return;
  }

  const panel = vscode.window.createWebviewPanel(
    'maintenanceButlerDiskUsage',
    'Maintenance Butler: Disk Usage',
    vscode.ViewColumn.One,
    { enableScripts: true, retainContextWhenHidden: true }
  );
  panel.iconPath = new vscode.ThemeIcon('maintenance-butler-icon');
  if (!_fontUri) {
    _fontUri = panel.webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'images', 'font-icons', 'font-icons.woff')).toString();
    _cspSource = panel.webview.cspSource;
  }
  panel.webview.html = buildDiskUsageHtml(results, installs);
  activeDiskUsagePanel = panel;
  panel.webview.onDidReceiveMessage(msg => {
    if (msg.type === 'openClean') onOpenClean();
  });
  panel.onDidDispose(() => { activeDiskUsagePanel = undefined; });
}

function buildDiskUsageHtml(results: ScanResult[], installs: VSCodeInstall[]): string {
  const nonce = generateNonce();
  let grandTotal = 0;
  const sections: string[] = [];

  for (const install of installs) {
    const installResults = results.filter(r => r.install.name === install.name && r.sizeBytes > 0);
    if (installResults.length === 0) continue;

    let installTotal = 0;
    const rows: string[] = [];

    for (const r of installResults) {
      installTotal += r.sizeBytes;
      const itemsHtml = r.itemCount > 1 ? `<span class="item-count">${r.itemCount} items</span>` : '';
      rows.push(`<div class="item-row">
  <div class="item-meta"><span class="item-name">${esc(r.target.label)}</span></div>
  <div class="item-right">${itemsHtml ? itemsHtml + ' ' : ''}${esc(fmtBytes(r.sizeBytes))}</div>
</div>`);
    }

    grandTotal += installTotal;
    sections.push(`<div class="install-block">
  <div class="install-header">
    <span class="install-name">[${esc(install.name)}]</span>
    <span class="install-path">${esc(install.userDataPath)}</span>
  </div>
  ${rows.join('\n  ')}
  <div class="total-row"><span>Total</span><span>${esc(fmtBytes(installTotal))}</span></div>
</div>`);
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; font-src ${_cspSource};">
<style>
* { box-sizing: border-box; margin: 0; padding: 0; }
@font-face { font-family: 'mb-icons'; src: url('${_fontUri}') format('woff'); }
.mb-icon { font-family: 'mb-icons'; font-style: normal; font-size: 1.1em; line-height: 1; vertical-align: middle; margin-right: 8px; }
:root {
  --mb-card-bg: var(--vscode-editorWidget-background, #1c2c35);
  --mb-card-shadow: 0 0 0 1px rgba(128, 128, 128, 0.12), 0 6px 24px rgba(0, 0, 0, 0.28);
  --mb-danger: #d4920a;
}
body {
  display: flex; flex-direction: column; height: 100vh;
  font-family: var(--vscode-font-family); font-size: var(--vscode-font-size);
  color: var(--vscode-foreground); background: var(--vscode-editor-background);
}
body.vscode-light, body.vscode-high-contrast-light {
  --mb-danger: #8f4500;
  --mb-card-shadow: 0 0 0 1px rgba(128, 128, 128, 0.2);
}
body.vscode-high-contrast { --mb-danger: #ffc000; }
.page-header {
  width: 100%; max-width: 900px; margin: 0 auto;
  display: flex; justify-content: center; flex-shrink: 0;
}
.page-header-inner { text-align: center; padding: 20px 20px 16px; }
.page-title { font-size: 1.2em; font-weight: 600; margin-bottom: 4px; }
.page-subtitle { font-size: 1em; color: var(--vscode-descriptionForeground); }
.content {
  flex: 1; overflow-y: auto; padding: 16px 16px 24px;
  display: flex; flex-direction: column; align-items: center;
}
.content-inner { width: 100%; max-width: 900px; border-radius: .8rem; background-color: var(--mb-card-bg); box-shadow: var(--mb-card-shadow); }
.install-block { margin-bottom: 4px; }
.install-header {
  padding: 14px 20px; font-weight: 600;
  border-bottom: 1px solid rgba(128,128,128,0.3);
  display: flex; align-items: baseline; gap: 10px;
}
.install-name { color: var(--vscode-foreground); }
.install-path { font-size: 0.84em; color: var(--vscode-descriptionForeground); font-weight: 400; }
.item-row {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 7px 20px;
  border-bottom: 1px solid rgba(128,128,128,0.08);
}
.item-meta { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; }
.item-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.item-right {
  flex-shrink: 0; display: flex; align-items: center; gap: 8px;
  font-size: 0.9em; color: var(--vscode-descriptionForeground); white-space: nowrap;
}
.item-count { font-size: 0.84em; opacity: 0.6; }
.total-row {
  display: flex; justify-content: space-between;
  padding: 10px 20px; font-weight: 600;
  border-top: 1px solid rgba(128,128,128,0.3); margin-top: 2px;
}
.btn-row { padding: 20px 0 8px; display: flex; justify-content: center; }
.btn {
  padding: 8px 24px; border: none; border-radius: 2px; cursor: pointer;
  font-size: var(--vscode-font-size); font-family: var(--vscode-font-family);
}
.btn-primary {
  background: var(--vscode-button-background);
  color: var(--vscode-button-foreground);
}
.btn-primary:hover:not(:disabled) { background: var(--vscode-button-hoverBackground); }
.btn-primary:disabled { opacity: 0.45; cursor: not-allowed; }
@font-face { font-family: 'mb-icons'; src: url('${_fontUri}') format('woff'); }
.mb-icon { font-family: 'mb-icons'; font-style: normal; font-size: 1.1em; line-height: 1; vertical-align: middle; margin-right: 8px; }
</style>
</head>
<body>
<div class="page-header">
  <div class="page-header-inner">
    <div class="page-title">Maintenance Butler: Disk Usage</div>
    <div class="page-subtitle">Grand total: ${esc(fmtBytes(grandTotal))}</div>
  </div>
</div>
<div class="content">
  <div class="content-inner">
    ${sections.join('\n    ')}
  </div>
  <div class="btn-row">
    <button class="btn btn-primary" id="cleanBtn"><span class="mb-icon"></span>Clean…</button>
  </div>
</div>
<script nonce="${nonce}">
(function () {
  var vscode = acquireVsCodeApi();
  document.getElementById('cleanBtn').addEventListener('click', function () {
    this.disabled = true;
    this.textContent = 'Opening…';
    vscode.postMessage({ type: 'openClean' });
  });
}());
</script>
</body>
</html>`;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── Clean Panel internals ─────────────────────────────────────────────

function generateNonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from({ length: 32 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

function fmtBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function buildHtml(items: SerializedItem[], totalBytes: number, nonce: string, rememberedWsChecked?: Record<string, string[]>, showDescriptions = true): string {
  const itemsJson = JSON.stringify(items);
  const rememberedWsJson = JSON.stringify(rememberedWsChecked ?? null);
  const totalStr = fmtBytes(totalBytes);
  const showDescriptionsJs = showDescriptions ? 'true' : 'false';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; font-src ${_cspSource};">
<style>
* { box-sizing: border-box; margin: 0; padding: 0; }
@font-face { font-family: 'mb-icons'; src: url('${_fontUri}') format('woff'); }
.mb-icon { font-family: 'mb-icons'; font-style: normal; font-size: 1.1em; line-height: 1; vertical-align: middle; margin-right: 8px; }
:root {
  --mb-card-bg: var(--vscode-editorWidget-background, #1c2c35);
  --mb-card-shadow: 0 0 0 1px rgba(128, 128, 128, 0.12), 0 6px 24px rgba(0, 0, 0, 0.28);
  --mb-danger: #d4920a;
  --mb-orphaned: var(--vscode-editorWarning-foreground, #ba8749);
  --mb-badge-bg: rgba(128, 128, 128, 0.15);
  --mb-badge-fg: var(--vscode-foreground);
  --mb-success: var(--vscode-testing-iconPassed, var(--vscode-terminal-ansiGreen, #4ec9b0));
}

body {
  display: flex;
  flex-direction: column;
  height: 100vh;
  width: 100%;
  overflow: hidden;
  font-family: var(--vscode-font-family);
  font-size: var(--vscode-font-size);
  color: var(--vscode-foreground);
  background: var(--vscode-editor-background);
}

body.vscode-light, body.vscode-high-contrast-light {
  --mb-danger: #8f4500;
  --mb-card-shadow: 0 0 0 1px rgba(128, 128, 128, 0.2);
}
body.vscode-high-contrast { --mb-danger: #ffc000; }

.page-header {
  width: 100%;
  max-width: 900px;
  margin: 0 auto;
  display: flex;
  justify-content: center;
  flex-shrink: 0;
}

.page-header-inner {
  text-align: center;
  width: fit-content;
  max-width: 900px;
  padding: 20px 20px 16px;
}

.page-title {
  font-size: 1.2em;
  font-weight: 600;
  margin-bottom: 4px;
}

.page-subtitle {
  font-size: 1em;
  color: var(--vscode-descriptionForeground);
}

.content {
  flex: 1;
  overflow-y: auto;
  padding: 8px 16px 4px;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.content-inner {
  width: 100%;
  max-width: 900px;
  border-radius: .8rem;
  background-color: var(--mb-card-bg);
  box-shadow: var(--mb-card-shadow);
  padding-bottom: 20px;
}

.section-label {
  padding: 16px 20px 16px;
  font-size: 1.05em;
  font-weight: 500;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--vscode-descriptionForeground);
  border-bottom: 1px solid rgba(128, 128, 128, 0.4);
  margin-bottom: 4px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.section-label.danger {
  color: var(--mb-danger);
  margin-top: 30px;
}

.section-badge {
  flex-shrink: 0;
  font-size: 0.82em;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 10px;
  background: var(--mb-badge-bg);
  color: var(--mb-badge-fg);
  white-space: nowrap;
  text-transform: none;
  letter-spacing: 0;
}

.section-badge.danger {
  color: var(--mb-danger);
}

.item-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 20px;
  cursor: pointer;
  user-select: none;
  border-bottom: 1px dashed rgba(128, 128, 128, 0.25);
}

.item-row:hover { background: var(--vscode-list-hoverBackground); }

.item-entry-wrap {
  border-bottom: 1px dashed rgba(128, 128, 128, 0.25);
}

.item-entry-wrap .item-row {
  border-bottom: none;
}

input[type="checkbox"] {
  -webkit-appearance: none;
  appearance: none;
  position: relative;
  flex-shrink: 0;
  cursor: pointer;
  border: 1.5px solid rgba(128, 128, 128, 0.55);
  border-radius: 3px;
  background: transparent;
  box-sizing: border-box;
}
input[type="checkbox"]:checked,
input[type="checkbox"]:indeterminate {
  background: var(--vscode-button-background);
  border-color: var(--vscode-button-background);
}
input[type="checkbox"]:checked::after {
  content: '';
  position: absolute;
  inset: 0;
  margin: auto;
  width: 30%;
  height: 55%;
  border: 1.5px solid #fff;
  border-top: none;
  border-left: none;
  transform: translateY(-10%) rotate(43deg);
}
input[type="checkbox"]:indeterminate::after {
  content: '';
  position: absolute;
  left: 15%;
  top: 50%;
  transform: translateY(-50%);
  width: 70%;
  height: 2px;
  background: #fff;
  border-radius: 1px;
}

.item-row input[type="checkbox"] {
  width: 14px;
  height: 14px;
}

.item-meta { flex: 1; min-width: 0; }

.item-name {
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.item-detail {
  font-size: 0.84em;
  color: var(--vscode-descriptionForeground);
  margin-top: 2px;
  white-space: normal;
  line-height: 1.45;
}

.item-badge {
  flex-shrink: 0;
  font-size: 0.82em;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: 10px;
  background: var(--mb-badge-bg);
  color: var(--mb-badge-fg);
  white-space: nowrap;
}

.item-row-empty {
  padding: 4px 20px 4px 44px;
  font-size: 0.84em;
  color: var(--vscode-descriptionForeground);
  opacity: 0.65;
  font-style: italic;
}

/* Workspace accordion */
.ws-accordion {
  display: none;
  margin: 0 20px 4px 44px;
  padding: 4px 0 4px 12px;
  border-left: 2px solid var(--vscode-panel-border, var(--vscode-editorGroup-border));
}

.ws-accordion.open { display: block; }

.ws-entry {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
  cursor: pointer;
  user-select: none;
  border-bottom: 1px dashed rgba(128, 128, 128, 0.30);
}

.ws-entry:last-child {
  border-bottom: none;
}

.ws-entry:hover { background: var(--vscode-list-hoverBackground); }

.ws-entry input[type="checkbox"] {
  width: 12px;
  height: 12px;
}

.ws-entry-path {
  flex: 1;
  font-size: 0.84em;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ws-entry-path.orphaned { color: var(--mb-orphaned); }

.ws-entry-size {
  flex-shrink: 0;
  font-size: 0.8em;
  color: var(--vscode-descriptionForeground);
}

.ws-empty {
  font-size: 0.84em;
  color: var(--vscode-descriptionForeground);
  padding: 6px 0;
  opacity: 0.7;
}

/* Footer */
.footer {
  width: 100%;
  max-width: 900px;
  margin: 0 auto;
  display: flex;
  justify-content: center;
  flex-shrink: 0;
}

.footer-inner {
  display: flex;
  align-items: center;
  gap: 10px;
  width: fit-content;
  max-width: 900px;
  padding: 22px 20px 22px;
}

.btn {
  padding: 6px 14px;
  border: none;
  border-radius: 2px;
  cursor: pointer;
  font-size: var(--vscode-font-size);
  font-family: var(--vscode-font-family);
}

.btn:focus { outline: 1px solid var(--vscode-focusBorder); outline-offset: 1px; }

.btn-primary {
  background: var(--vscode-button-background);
  color: var(--vscode-button-foreground);
}

.btn-primary:hover:not(:disabled) { background: var(--vscode-button-hoverBackground); }

.btn-primary:disabled { opacity: 0.45; cursor: not-allowed; }

.btn-secondary {
  background: var(--vscode-button-secondaryBackground);
  color: var(--vscode-button-secondaryForeground);
}

.btn-secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
</style>
</head>
<body>

<div class="page-header">
  <div class="page-header-inner">
    <div class="page-title">Maintenance Butler: Clean</div>
    <div class="page-subtitle">${totalStr} to reclaim</div>
  </div>
</div>

<div class="content" id="content"></div>

<div class="footer">
  <div class="footer-inner">
    <button class="btn btn-primary" id="cleanBtn" disabled>Nothing selected</button>
    <button class="btn btn-secondary" id="cancelBtn">Cancel</button>
  </div>
</div>

<script nonce="${nonce}">
(function () {
  const vscode = acquireVsCodeApi();
  const ITEMS = ${itemsJson};
  const REMEMBERED_WS = ${rememberedWsJson};
  const SHOW_DESCRIPTIONS = ${showDescriptionsJs};

  // ── State ──────────────────────────────────────────────────────────────────
  const checked = new Set();      // Set<itemKey>
  const wsChecked = new Map();    // Map<itemKey, Set<storagePath>>
  var lastCleanBtnText = '';

  ITEMS.forEach(function (item) {
    if (item.defaultChecked) checked.add(item.key);
    if (item.isWorkspacePicker && item.workspaceEntries) {
      var remembered = REMEMBERED_WS && REMEMBERED_WS[item.key] ? REMEMBERED_WS[item.key] : [];
      var existingPaths = new Set(item.workspaceEntries.map(function(e) { return e.storagePath; }));
      wsChecked.set(item.key, new Set(remembered.filter(function(p) { return existingPaths.has(p); })));
    }
  });

  // ── Helpers ────────────────────────────────────────────────────────────────
  function fmtBytes(b) {
    if (b === 0) return '0 B';
    if (b < 1024) return b + ' B';
    if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
    if (b < 1073741824) return (b / 1048576).toFixed(1) + ' MB';
    return (b / 1073741824).toFixed(2) + ' GB';
  }

  function refreshSectionCb(risk) {
    var info = sectionInfo[risk];
    if (!info || !info.saCb) return;
    var arr = info.itemCbs;
    var n = arr.filter(function(x) { return x.cb.checked; }).length;
    info.saCb.checked = n > 0 && n === arr.length;
    info.saCb.indeterminate = n > 0 && n < arr.length;
  }

  function wsSelectedSize(item) {
    var paths = wsChecked.get(item.key);
    if (!paths || paths.size === 0) return 0;
    return (item.workspaceEntries || [])
      .filter(function (e) { return paths.has(e.storagePath); })
      .reduce(function (s, e) { return s + e.sizeBytes; }, 0);
  }

  function computeSelection() {
    var selectedKeys = [], wsMap = {}, totalSize = 0, count = 0;
    ITEMS.forEach(function (item) {
      if (item.isWorkspacePicker) {
        var paths = wsChecked.get(item.key);
        if (!paths || paths.size === 0) return;
        wsMap[item.key] = Array.from(paths);
        totalSize += wsSelectedSize(item);
        selectedKeys.push(item.key);
        count += paths.size;
      } else {
        if (!checked.has(item.key)) return;
        if (item.sizeBytes === 0 && item.itemCount === 0) return;
        totalSize += item.sizeBytes;
        selectedKeys.push(item.key);
        count++;
      }
    });
    return { selectedKeys: selectedKeys, wsMap: wsMap, totalSize: totalSize, count: count };
  }

  function updateFooter() {
    var s = computeSelection();
    var btn = document.getElementById('cleanBtn');
    if (s.count === 0) {
      btn.disabled = true;
      btn.textContent = 'Nothing selected';
    } else {
      btn.disabled = false;
      btn.innerHTML = '<span class="mb-icon"></span>Clean ' + s.count + ' item' + (s.count !== 1 ? 's' : '') + '  ·  ' + fmtBytes(s.totalSize);
    }
    updateSectionBadges();
  }

  function updateSectionBadges() {
    var sums = {};
    ITEMS.forEach(function(item) {
      if (!sums[item.risk]) sums[item.risk] = 0;
      if (item.isWorkspacePicker) {
        sums[item.risk] += wsSelectedSize(item);
      } else if (checked.has(item.key)) {
        sums[item.risk] += item.sizeBytes;
      }
    });
    Object.keys(sectionInfo).forEach(function(risk) {
      var info = sectionInfo[risk];
      var sel = sums[risk] || 0;
      info.badgeEl.textContent = fmtBytes(sel) + ' / ' + fmtBytes(info.totalBytes);
    });
  }

  // ── DOM build ──────────────────────────────────────────────────────────────
  var contentInner = document.createElement('div');
  contentInner.className = 'content-inner';
  document.getElementById('content').appendChild(contentInner);
  var content = contentInner;
  var lastRisk = null;
  var currentSectionBody = null;
  var sectionInfo = {};

  ITEMS.forEach(function (item) {
    // Section header on risk transition
    if (item.risk !== lastRisk) {
      var sectionTotal = ITEMS
        .filter(function(i) { return i.risk === item.risk; })
        .reduce(function(s, i) { return s + i.sizeBytes; }, 0);
      var hdr = document.createElement('div');
      hdr.className = 'section-label' + (item.risk === 'permanent' ? ' danger' : '');
      var hdrText = document.createElement('span');
      hdrText.textContent = item.risk === 'permanent'
        ? '⚠️  Your History: permanently deleted, cannot be recovered'
        : 'Caches & Logs: auto-regenerated, safe to clean';
      var hdrBadge = document.createElement('span');
      hdrBadge.className = 'section-badge' + (item.risk === 'permanent' ? ' danger' : '');
      if (item.risk === 'safe') {
        var safeAll = ITEMS.filter(function(i) { return i.risk === 'safe' && (i.sizeBytes > 0 || i.itemCount > 0); });
        var initN = safeAll.filter(function(i) { return checked.has(i.key); }).length;
        var sectCb = document.createElement('input');
        sectCb.type = 'checkbox';
        sectCb.style.cssText = 'width:14px;height:14px;';
        sectCb.checked = initN > 0 && initN === safeAll.length;
        sectCb.indeterminate = initN > 0 && initN < safeAll.length;
        var hdrLeft = document.createElement('div');
        hdrLeft.style.cssText = 'display:flex;align-items:center;gap:10px;cursor:pointer;user-select:none;flex:1';
        hdrLeft.appendChild(sectCb);
        hdrLeft.appendChild(hdrText);
        hdr.appendChild(hdrLeft);
        sectionInfo[item.risk] = { badgeEl: hdrBadge, totalBytes: sectionTotal, saCb: sectCb, itemCbs: [] };
        (function(cb) {
          function doToggle() {
            cb.indeterminate = false;
            sectionInfo['safe'].itemCbs.forEach(function(x) {
              x.cb.checked = cb.checked;
              if (cb.checked) checked.add(x.item.key); else checked.delete(x.item.key);
            });
            updateFooter();
          }
          cb.addEventListener('change', doToggle);
          hdrLeft.addEventListener('click', function(e) { if (e.target !== cb) { cb.checked = !cb.checked; doToggle(); } });
        }(sectCb));
      } else {
        hdr.appendChild(hdrText);
        sectionInfo[item.risk] = { badgeEl: hdrBadge, totalBytes: sectionTotal };
      }
      hdr.appendChild(hdrBadge);
      content.appendChild(hdr);
      currentSectionBody = document.createElement('div');
      currentSectionBody.className = 'section-body';
      content.appendChild(currentSectionBody);
      lastRisk = item.risk;
    }

    var itemContainer;
    if (item.risk === 'permanent') {
      itemContainer = document.createElement('div');
      itemContainer.className = 'item-entry-wrap';
      currentSectionBody.appendChild(itemContainer);
    } else {
      itemContainer = currentSectionBody;
    }

    // Empty state
    if (item.sizeBytes === 0 && item.itemCount === 0) {
      var emptyRow = document.createElement('div');
      emptyRow.className = 'item-row';
      emptyRow.style.cursor = 'default';
      var spacer = document.createElement('div');
      spacer.style.cssText = 'width:14px;flex-shrink:0';
      var emptyMeta = document.createElement('div');
      emptyMeta.className = 'item-meta';
      var emptyName = document.createElement('div');
      emptyName.className = 'item-name';
      emptyName.textContent = item.label;
      emptyMeta.appendChild(emptyName);
      if (SHOW_DESCRIPTIONS) {
        var emptyDetail = document.createElement('div');
        emptyDetail.className = 'item-detail';
        emptyDetail.textContent = item.detail;
        emptyMeta.appendChild(emptyDetail);
      }
      var emptyBadge = document.createElement('span');
      emptyBadge.className = 'item-badge';
      emptyBadge.textContent = 'clean';
      emptyBadge.style.opacity = '0.45';
      emptyRow.appendChild(spacer);
      emptyRow.appendChild(emptyMeta);
      emptyRow.appendChild(emptyBadge);
      itemContainer.appendChild(emptyRow);
      return;
    }

    // Row
    var row = document.createElement('div');
    row.className = 'item-row';

    var meta = document.createElement('div');
    meta.className = 'item-meta';

    var nameEl = document.createElement('div');
    nameEl.className = 'item-name';
    nameEl.textContent = item.label;

    meta.appendChild(nameEl);
    if (SHOW_DESCRIPTIONS) {
      var detailEl = document.createElement('div');
      detailEl.className = 'item-detail';
      detailEl.innerHTML = item.detail;
      meta.appendChild(detailEl);
    }

    var badge = document.createElement('span');
    badge.className = 'item-badge';

    if (item.isWorkspacePicker) {
      // Collapse toggle - not a clean candidate itself; sub-entries drive the count
      var collapseIcon = document.createElement('span');
      collapseIcon.style.cssText = 'flex-shrink:0;width:14px;text-align:center;font-size:0.75em;color:var(--vscode-descriptionForeground);user-select:none';
      var wsInitPaths = wsChecked.get(item.key) || new Set();
      collapseIcon.textContent = wsInitPaths.size > 0 ? '▼' : '▶';
      badge.textContent = fmtBytes(wsSelectedSize(item)) + ' / ' + fmtBytes(item.sizeBytes);
      row.appendChild(collapseIcon);
      row.appendChild(meta);
      row.appendChild(badge);
      itemContainer.appendChild(row);

      var accordion = buildWsAccordion(item, badge);
      itemContainer.appendChild(accordion);
      if (wsInitPaths.size > 0) accordion.classList.add('open');

      row.addEventListener('click', function () {
        if (accordion.classList.contains('open')) {
          accordion.classList.remove('open');
          collapseIcon.textContent = '▶';
        } else {
          accordion.classList.add('open');
          collapseIcon.textContent = '▼';
        }
      });
    } else {
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = checked.has(item.key);
      if (sectionInfo[item.risk] && sectionInfo[item.risk].itemCbs) {
        sectionInfo[item.risk].itemCbs.push({ cb: cb, item: item });
      }
      badge.textContent = fmtBytes(checked.has(item.key) ? item.sizeBytes : 0) + ' / ' + fmtBytes(item.sizeBytes);
      row.appendChild(cb);
      row.appendChild(meta);
      row.appendChild(badge);
      itemContainer.appendChild(row);

      var handleToggle = function () {
        if (cb.checked) {
          checked.add(item.key);
          badge.textContent = fmtBytes(item.sizeBytes) + ' / ' + fmtBytes(item.sizeBytes);
        } else {
          checked.delete(item.key);
          badge.textContent = '0 B / ' + fmtBytes(item.sizeBytes);
        }
        refreshSectionCb(item.risk);
        updateFooter();
      };
      row.addEventListener('click', function (e) { if (e.target !== cb) { cb.checked = !cb.checked; handleToggle(); } });
      cb.addEventListener('change', handleToggle);
    }
  });

  // ── Workspace accordion builder ────────────────────────────────────────────
  function buildWsAccordion(item, badge) {
    var entries = item.workspaceEntries || [];
    var container = document.createElement('div');
    container.className = 'ws-accordion';

    if (entries.length === 0) {
      var empty = document.createElement('div');
      empty.className = 'ws-empty';
      empty.textContent = 'No workspace storage entries found.';
      container.appendChild(empty);
      return container;
    }

    var entryCbs = [];

    // Select All row
    var saRow = document.createElement('div');
    saRow.className = 'ws-entry';
    var saCb = document.createElement('input');
    saCb.type = 'checkbox';
    var initPaths = wsChecked.get(item.key) || new Set();
    saCb.checked = initPaths.size > 0 && initPaths.size === entries.length;
    saCb.indeterminate = initPaths.size > 0 && initPaths.size < entries.length;
    var saLabel = document.createElement('span');
    saLabel.className = 'ws-entry-path';
    saLabel.style.fontWeight = '500';
    saLabel.style.fontSize = '1em';
    var pickerLabel = item.pickerItemLabel || 'workspace';
    saLabel.textContent = 'Select All  (' + entries.length + ' ' + pickerLabel + (entries.length !== 1 ? 's' : '') + ')';
    saRow.appendChild(saCb);
    saRow.appendChild(saLabel);
    container.appendChild(saRow);

    function refreshSelectAll() {
      var cur = wsChecked.get(item.key) || new Set();
      saCb.checked = cur.size > 0 && cur.size === entries.length;
      saCb.indeterminate = cur.size > 0 && cur.size < entries.length;
      badge.textContent = fmtBytes(wsSelectedSize(item)) + ' / ' + fmtBytes(item.sizeBytes);
      updateFooter();
    }

    function addEntry(entry) {
      var eRow = document.createElement('div');
      eRow.className = 'ws-entry';

      var eCb = document.createElement('input');
      eCb.type = 'checkbox';
      var initSet = wsChecked.get(item.key) || new Set();
      eCb.checked = initSet.has(entry.storagePath);

      var ePath = document.createElement('span');
      ePath.className = 'ws-entry-path' + (entry.isOrphaned ? ' orphaned' : '');
      ePath.textContent = entry.projectPath;
      ePath.title = entry.projectPath;

      var eSize = document.createElement('span');
      eSize.className = 'ws-entry-size';
      eSize.textContent = fmtBytes(entry.sizeBytes);

      eRow.appendChild(eCb);
      eRow.appendChild(ePath);
      eRow.appendChild(eSize);
      container.appendChild(eRow);
      entryCbs.push(eCb);

      function toggle() {
        var set = wsChecked.get(item.key) || new Set();
        if (eCb.checked) set.add(entry.storagePath); else set.delete(entry.storagePath);
        wsChecked.set(item.key, set);
        refreshSelectAll();
      }

      eCb.addEventListener('change', toggle);
      eRow.addEventListener('click', function (e) { if (e.target !== eCb) { eCb.checked = !eCb.checked; toggle(); } });
    }

    entries.forEach(addEntry);

    function selectAllToggle() {
      saCb.indeterminate = false;
      var newSet = new Set();
      if (saCb.checked) entries.forEach(function (e) { newSet.add(e.storagePath); });
      wsChecked.set(item.key, newSet);
      entryCbs.forEach(function (eCb) { eCb.checked = saCb.checked; });
      badge.textContent = fmtBytes(wsSelectedSize(item)) + ' / ' + fmtBytes(item.sizeBytes);
      updateFooter();
    }

    saCb.addEventListener('change', selectAllToggle);
    saRow.addEventListener('click', function (e) { if (e.target !== saCb) { saCb.checked = !saCb.checked; selectAllToggle(); } });

    return container;
  }

  // ── Footer buttons ─────────────────────────────────────────────────────────
  document.getElementById('cleanBtn').addEventListener('click', function () {
    lastCleanBtnText = this.innerHTML;
    var s = computeSelection();
    vscode.postMessage({
      type: 'clean',
      selected: s.selectedKeys,
      workspaceStorageMap: Object.keys(s.wsMap).length > 0 ? s.wsMap : undefined,
    });
  });

  document.getElementById('cancelBtn').addEventListener('click', function () {
    vscode.postMessage({ type: 'cancel' });
  });

  // ── Receive messages from extension ──────────────────────────────────────
  window.addEventListener('message', function(event) {
    var msg = event.data;
    if (msg.type === 'cleanCancelled') {
      var btn = document.getElementById('cleanBtn');
      btn.disabled = false;
      btn.innerHTML = lastCleanBtnText;
      var cbtn = document.getElementById('cancelBtn');
      cbtn.disabled = false;
      cbtn.style.opacity = '';
    } else if (msg.type === 'cleanStart') {
      var btn = document.getElementById('cleanBtn');
      btn.disabled = true;
      btn.textContent = 'Cleaning…';
      var cbtn = document.getElementById('cancelBtn');
      cbtn.disabled = true;
      cbtn.style.opacity = '0.4';
    } else if (msg.type === 'cleanDone') {
      showResults(msg.bytesFreed, msg.errors);
    }
  });

  function showResults(bytesFreed, errors) {
    var contentEl = document.getElementById('content');
    contentEl.innerHTML = '';
    var inner = document.createElement('div');
    inner.className = 'content-inner';
    inner.style.cssText = 'display:flex;flex-direction:column;align-items:center;justify-content:center;padding:60px 20px;gap:16px;min-height:200px;';
    var icon = document.createElement('div');
    icon.style.cssText = 'font-size:2.5em;color:var(' + (errors && errors.length > 0 ? '--mb-danger' : '--mb-success') + ');';
    icon.textContent = (errors && errors.length > 0) ? '⚠' : '✓';
    var titleEl = document.createElement('div');
    titleEl.style.cssText = 'font-size:1.4em;font-weight:600;';
    titleEl.textContent = 'Freed ' + fmtBytes(bytesFreed);
    inner.appendChild(icon);
    inner.appendChild(titleEl);
    if (errors && errors.length > 0) {
      var errWrap = document.createElement('div');
      errWrap.style.cssText = 'width:100%;max-width:600px;margin-top:8px;';
      var errHdr = document.createElement('div');
      errHdr.style.cssText = 'font-size:0.88em;color:var(--vscode-descriptionForeground);margin-bottom:6px;';
      errHdr.textContent = errors.length + ' file' + (errors.length !== 1 ? 's' : '') + ' skipped (locked by VS Code):';
      errWrap.appendChild(errHdr);
      for (var i = 0; i < Math.min(errors.length, 5); i++) {
        var errLine = document.createElement('div');
        errLine.style.cssText = 'font-size:0.82em;color:var(--vscode-descriptionForeground);padding:1px 0;opacity:0.7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
        errLine.textContent = '• ' + errors[i];
        errWrap.appendChild(errLine);
      }
      if (errors.length > 5) {
        var moreEl = document.createElement('div');
        moreEl.style.cssText = 'font-size:0.82em;color:var(--vscode-descriptionForeground);padding:1px 0;opacity:0.55;';
        moreEl.textContent = '… and ' + (errors.length - 5) + ' more';
        errWrap.appendChild(moreEl);
      }
      inner.appendChild(errWrap);
    }
    contentEl.appendChild(inner);
    var footerInner = document.querySelector('.footer-inner');
    footerInner.innerHTML = '';
    var scanBtn = document.createElement('button');
    scanBtn.className = 'btn btn-secondary';
    scanBtn.textContent = 'Scan Again';
    scanBtn.addEventListener('click', function() {
      var remWs = {};
      wsChecked.forEach(function(paths, key) { remWs[key] = Array.from(paths); });
      vscode.postMessage({ type: 'rescan', rememberedChecked: Array.from(checked), rememberedWsChecked: remWs });
    });
    var closeBtn = document.createElement('button');
    closeBtn.className = 'btn btn-primary';
    closeBtn.textContent = 'Close';
    closeBtn.addEventListener('click', function() { vscode.postMessage({ type: 'close' }); });
    footerInner.appendChild(scanBtn);
    footerInner.appendChild(closeBtn);
  }

  updateFooter();
}());
</script>
</body>
</html>`;
}
