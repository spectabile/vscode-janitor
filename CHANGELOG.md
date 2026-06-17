# Changelog

All notable changes to Maintenance Butler will be documented here.

## [Unreleased]

## [1.10.18] - 2026-06-17

### Changed
- Disk Usage panel now closes automatically whenever the Clean command runs (from any source), preventing stale data from remaining visible after cleaning

## [1.10.17] - 2026-06-17

### Changed
- Clean panel now opens immediately with a "Scanning…" state before the scan begins, pre-warming the Electron renderer process; panel content appears near-instantly after the scan completes instead of after a ~2 sec blank
- Disk Usage panel closes when Clean opens (stale data prevention introduced here; formalised in v1.10.18)

## [1.10.16] - 2026-06-17

### Fixed
- Intermediate build: attempted to resolve blank-panel delay via an HTML loading placeholder (superseded by v1.10.17)

## [1.10.15] - 2026-06-17

### Fixed
- Intermediate build: attempted to keep the "Scanning…" notification alive until the webview signalled readiness (reverted; had timing issues with pre-existing panels)

## [1.10.14] - 2026-06-17

### Fixed
- "Canceled" notification appearing after clicking "Restart Extensions" with the Clean panel open; VS Code was cancelling the still-pending async command handler on extension restart; fixed by using fire-and-forget (`void`) for `showCleanPanel`

## [1.10.13] - 2026-06-17

### Fixed
- Clean panel content went blank for 2–4 seconds each time switching editor tabs; the webview JS context was being destroyed on hide; fixed with `retainContextWhenHidden: true` on both panels

## [1.10.12] - 2026-06-17

### Changed
- Tab icons now use VS Code's product icon system (`ThemeIcon`) so they automatically adopt the inactive-tab foreground color when the panel is not focused
- Increased spacing between icon and text on all Clean buttons (margin-right 5px → 8px)

## [1.10.11] - 2026-06-16

### Changed
- Tab icons are now theme-aware: `icon-small.svg` (black) for light themes, `icon-small-dark.svg` (#c5c5c5) for dark themes

## [1.10.10] - 2026-06-16

### Changed
- Tab icons for both webview panels switched to dedicated `icon-small.svg` (24px bow-tie)
- Removed unused `images/icons/` folder from the VSIX

## [1.10.9] - 2026-06-16

### Changed
- Both Clean buttons now display the bow-tie icon (U+E903) from `font-icons.woff`, loaded via a secure webview URI with `font-src` added to the Content Security Policy
- `innerHTML` used to save/restore the Clean button label so the icon is preserved through cancel/restore cycles

## [1.10.8] - 2026-06-16

### Added
- Clean button added to the Disk Usage panel; clicking it opens the Clean panel (or reveals it if already open)
- Button placed directly below the results list

## [1.10.7] - 2026-06-16

### Fixed
- Description text in Clean panel items was cut with an ellipsis; changed to `white-space: normal` so full text wraps naturally
- Old & Obsolete Extensions size was double-counted when a folder appeared in both the old-versions list and `.obsolete`; scanner now collects unique paths via a `Set` before summing sizes

### Changed
- Disk Usage rows: count now appears before size (e.g. "27 items 434.4 MB") so all sizes align in the same visual column
- Removed the "permanent" warning badge from Disk Usage rows; it is not actionable from that panel

## [1.10.6] - 2026-06-16

### Changed
- README Settings table updated: added `maintenanceButler.showStatusBar`, removed defunct `maintenanceButler.historyMaxAgeDays`, replaced `cleanDuplicateExtensions` and `cleanObsoleteExtensions` with `cleanOldExtensions`, corrected `cleanHistory` description

## [1.10.5] - 2026-06-16

### Changed
- Descriptions for all clean targets rewritten to be more informative; README descriptions table updated to match

## [1.10.4] - 2026-06-16

### Changed
- "Old Extension Versions" and "Obsolete Extensions" merged into a single "Old & Obsolete Extensions" entry with one combined size, one setting (`cleanOldExtensions`), and one label
- Removed `cleanDuplicateExtensions` and `cleanObsoleteExtensions` settings from `package.json`
- Scanner uses a `Set` to deduplicate paths from both sources before calculating size, preventing double-counting

## [1.10.3] - 2026-06-16

### Changed
- README now includes 4 screenshots: the Clean panel, status bar with tooltip, Disk Usage report, and Settings panel
- Added Claude Code credit line at the bottom of README

## [1.10.2] - 2026-06-16

### Fixed
- Checkbox checkmark not centered: replaced percentage-based positioning with `inset: 0; margin: auto` so the checkmark is always geometrically centered regardless of font or zoom level
- Polished tooltip, notification, and warning message text throughout the extension UI

## [1.10.1] - 2026-06-16

### Fixed
- Double border at the bottom of an open accordion: `.ws-entry:last-child` no longer has a bottom border, leaving only the `.item-entry-wrap` wrapper separator visible
- "Select All" label size increased to `1em` (was `0.84em`) - clearly distinguishable from the `0.84em` sub-entries below it

## [1.10.0] - 2026-06-16

### Changed
- **Webview layout restructure** - each section's items are now wrapped in a `.section-body` container; in "YOUR HISTORY", each option (header row + accordion) is wrapped in an `.item-entry-wrap` so the dashed separator appears below the full option group, not between the row and the open accordion
- `.content-inner` gets `padding-bottom: 20px` - last option no longer touches the card bottom edge

## [1.9.9] - 2026-06-16

### Changed
- Empty items (nothing to clean) now display the option's description text instead of the generic "No items, nothing to clean"
- Dashed separator lines added between all rows in the "Caches & Logs" section, matching the sub-entry style used in accordion pickers

## [1.9.8] - 2026-06-15

### Changed
- Timeline History detail text updated to "grouped by folder. Pick which folders to delete history for."
- Empty items (zero size and count) now remain visible after cleaning with a faint "clean" badge instead of disappearing from the list

### Fixed
- Items disappearing from the Clean panel after a clean: when VS Code removes an emptied directory, the next scan no longer skips that target entirely; a zero-result entry is pushed so the item stays visible

## [1.9.7] - 2026-06-15

### Changed
- Timeline History accordion uses "folder" / "folders" label instead of "workspace" / "workspaces" to differentiate from the Workspace Storage pickers

## [1.9.6] - 2026-06-15

### Fixed
- "(no workspace)" bucket size inflated to 300+ MB: `buildKnownWorkspacePaths` now handles the modern VS Code URI object format `{scheme: "file", path: "..."}` that was previously unrecognised; bucket typically drops below 2 MB
- Path-based fallback heuristic (`deriveProjectRoot`) added: history files with no workspace.json match are grouped by project root - depth 3 from drive root on Windows, depth 4 from filesystem root on Mac/Linux

## [1.9.5] - 2026-06-15

### Added
- **Timeline History workspace picker** - Local History is now grouped by folder (project root) instead of deleted by age; a collapsible accordion lets you select which folders to clear history for; folder matching cross-references workspace storage `entries.json` URIs with a path-based fallback for unmatched files
- Scan speed improvement: reading `entries.json` per hash folder is approximately 4x faster than per-file stat calls and covers all history regardless of age

### Removed
- `historyMaxAgeDays` setting removed - replaced by the folder picker UI
- Age-based `cleanHistory()` function and `history-age` CleanMode replaced with `history-workspace-picker`

## [1.9.4] - 2026-06-14

### Fixed
- Post-clean "Scan Again" state not reset correctly: returning from the results screen via "Scan Again" could leave section checkboxes in indeterminate state and the footer button showing the previous "Clean N items" text even with nothing selected; both now reflect actual selection state on re-render

## [1.9.3] - 2026-06-14

### Fixed
- **Indeterminate checkbox mark washed out / invisible**: replaced the browser's native checkbox rendering (`accent-color`) with a fully custom CSS implementation (`appearance: none` + `::after` pseudo-elements); all three states (unchecked/checked/indeterminate) now render consistently: empty border when unchecked, solid `--vscode-button-background` fill when checked or partially selected, white checkmark or white dash on top

## [1.9.2] - 2026-06-14

### Fixed
- **Select All / section checkbox stuck in indeterminate (`—`) state**: clicking the label area (div, not the checkbox itself) programmatically flips `checked` but the browser does not clear `indeterminate` in that path; `doToggle()` and `selectAllToggle()` now explicitly reset `indeterminate = false` so the checkbox always reflects the true all-checked or all-unchecked state after a toggle
- **Faded `—` when nothing is selected**: same root cause; `indeterminate` could remain `true` even when zero sub-entries were selected, showing a washed-out dash instead of a clean empty checkbox

## [1.9.1] - 2026-06-14

### Changed
- **Workspace pickers (Orphaned / Active Workspaces) parent row** replaced the misleading checkbox with a `▶`/`▼` collapse toggle: the parent row is no longer treated as a clean candidate; only individual sub-workspace checkboxes count

### Fixed
- **Footer count wrong when sub-entries are selected**: selecting individual workspaces inside an accordion now immediately increments the footer count; previously the parent checkbox had to be checked first before any sub-entries registered
- **Phantom "Clean 2 items · 0 B" on fresh load**: workspace picker parent rows were being counted via the `checked` set even when no sub-entries were selected; `computeSelection()` now counts workspace pickers exclusively from their sub-entry selections (`wsChecked`)
- **Section badge (YOUR HISTORY) not updating on sub-entry toggle**: `updateSectionBadges()` had the same parent-gate bug; workspace sizes now reflect only what is actually selected in the accordion

## [1.9.0] - 2026-06-14

### Added
- **`showStatusBar` setting** (General, default: `true`): when disabled, the status bar item is hidden and no startup scan is performed; the Clean and Disk Usage commands still work on demand; responds live without a reload
- **Section-level Select All**: the "Caches & Logs" section header now has a checkbox that selects or deselects all items at once; supports indeterminate state when only some items are checked

### Changed
- Clean panel header subtitle changed from "X available" to "X to reclaim"
- Status bar icon updated to `bow-tie-stars-outline` (E903) from the rebuilt IcoMoon font (`font-icons.woff`)

### Fixed
- **Footer showed "Clean 2 items · 0 B" when nothing was selected**: zero-size items (`Old Extension Versions`, `Obsolete Extensions`) with `defaultEnabled: true` were silently included in the checked Set but render no checkbox; they are now skipped in `computeSelection()` when both `sizeBytes` and `itemCount` are zero
- **Workspace picker counted as 1 item instead of N**: selecting 7 individual workspaces now correctly shows "Clean 7 items"; the count now uses the number of selected sub-entries (`paths.size`) instead of the parent entry
- **Permanent deletion warning fired for Orphaned Workspaces**: confirmation dialog now only triggers for items that have a `warning` field in their target definition (`Timeline History`, `Active Workspaces`); Orphaned Workspaces no longer require confirmation since their folders no longer exist on disk

## [1.8.6] - 2026-06-12

### Fixed
- **Orphaned Workspaces incorrectly showing `(empty workspace.json)`**: 1.8.5 only extracted the `uri` property from object-form workspace URIs, missing the `external` and `scheme`+`path` properties that VS Code also uses; entries with those formats were wrongly classified as orphaned; now all three forms are tried, and any entry with workspace data that can't be resolved is kept as active (non-orphaned) rather than silently moved to orphaned

## [1.8.5] - 2026-06-12

### Fixed
- **Workspace labels showing `[object Object]`**: newer VS Code versions store the workspace URI as a `{uri: "..."}` object in `workspace.json` instead of a plain string; the parser now handles both formats, extracting the `uri` property when needed

## [1.8.4] - 2026-06-12

### Fixed
- Workspace storage size still reported incorrectly after 1.8.3: launching 600+ concurrent `getDirSize` calls via `Promise.all` overwhelmed the Windows I/O queue, causing most calls to silently return 0 via `catch { return 0 }`; switched to batched processing (32 entries at a time) so file system reads complete correctly

## [1.8.3] - 2026-06-12

### Fixed
- **Workspace storage size bug**: `findAllWorkspaceEntries` previously silently skipped any entry whose `workspace.json` was missing, unreadable, or contained a non-`file:` URI (remote/WSL/SSH/container workspaces); only ~20 parseable local entries were counted out of 618 total, causing wildly understated sizes (19.7 MB shown vs 957 MB actual) and zero orphaned workspaces reported
- All workspace storage entries are now counted: missing/unreadable `workspace.json` entries are marked orphaned with label `(no workspace data)`; non-`file:` URI entries (remote workspaces) are kept as non-orphaned and display their raw URI
- `getDirSize` is now called for every entry before attempting `workspace.json` parsing, so no entry is silently dropped from the total
- Note: **Timeline History showing "No items"** is expected: `historyMaxAgeDays` defaults to 30 days; entries newer than that are not shown

## [1.8.2] - 2026-06-12

### Fixed
- Light theme card shadow replaced with a subtle outline ring (`0 0 0 1px rgba(128,128,128,0.2)`): drop shadow was too heavy on white and its edges were clipped by the scroll container
- Added horizontal padding (`16px`) to `.content` in both panels so the dark-theme drop shadow is never cropped at viewport edges

## [1.8.1] - 2026-06-12

### Fixed
- Removed `border-bottom` from page header and `border-top` from footer in both panels: layout now relies on card shadow alone for separation
- `content-inner` card shadow strengthened (`0 0 0 1px` outline ring + `0 6px 24px` drop) so the card visually floats without needing border dividers
- `--mb-danger` color (section labels and badges) replaced with theme-brightness-aware hardcoded values, no longer sourced from `--vscode-problemsWarningIcon-foreground` which was washed out in Spectabile Material Dark and most light themes; dark themes use `#d4920a`, light themes `#8f4500`, high-contrast `#ffc000`
- Badge text color (`--mb-badge-fg`) switched from `--vscode-badge-foreground` to `--vscode-foreground`; badge background changed to neutral `rgba(128,128,128,0.15)`: eliminates washed-out text in themes that set `--vscode-badge-foreground` to a dim value

## [1.8.0] - 2026-06-12

### Changed
- Webview UI now fully adapts to any VS Code theme (dark, light, high-contrast, custom): card background, danger/warning colors, badges, and success indicator all source from VS Code semantic CSS variables (`--vscode-editorWidget-background`, `--vscode-problemsWarningIcon-foreground`, `--vscode-editorWarning-foreground`, `--vscode-badge-background/foreground`, `--vscode-testing-iconPassed`) instead of hardcoded values; no more separate light/dark palettes

## [1.7.8] - 2026-06-11

### Fixed
- Status bar bow-tie icon now renders at the correct size: regenerated using IcoMoon Classic with a fill-outline SVG; switched font format from woff2 to woff

## [1.7.2] - 2026-06-11

### Changed
- Status bar now shows the Maintenance Butler bow-tie icon instead of the broom emoji

## [1.7.1] - 2026-06-11

### Fixed
- Clean and Disk Usage panels now reuse the existing tab instead of opening a new one each time: if the panel is already open, it is revealed and its content refreshed with a new scan

## [1.7.0] - 2026-06-11

### Added
- **Status bar indicator**: shows total cleanable size (e.g. `🧹 1.2 GB`) in the status bar on startup; clicking opens the Clean panel; updates after each clean
- `confirmPermanentDelete` setting (General, default: true): gates all permanent-deletion confirmation dialogs; set to `false` to skip confirmations for power users; now also covers Orphaned Workspaces (previously unguarded)
- `showDescriptions` setting (General, default: true): toggle description text under each item in the Clean panel

### Removed
- `dryRun` setting - redundant with the existing Clean panel UI

## [1.6.7] - 2026-06-10

### Fixed
- `getDirSize` returned wrong size for any directory containing subdirectories: a JavaScript pre-await read race caused the directory subtotal to overwrite accumulated file sizes when running inside `Promise.all`; fixed by collecting sizes into an array and summing with `reduce`

## [1.6.6] - 2026-06-10

### Changed
- Key phrases in item descriptions now rendered in bold: `historyMaxAgeDays`, `no longer exist on disk`, `still exist on disk`
- Orphaned Workspaces and Active Workspaces descriptions harmonised: fully symmetric wording, differing only on the bolded disk-existence phrase

## [1.6.5] - 2026-06-10

### Changed
- **Disk Usage Report now opens in a WebviewPanel tab**: same visual style as the Clean panel, grouped by installation, with size and item count per target; the VS Code Output channel is no longer used

## [1.6.4] - 2026-06-10

### Fixed
- Workspace-picker size badge showed full size instead of `0 B` when the parent item was unchecked on initial render

## [1.6.3] - 2026-06-10

### Fixed
- Select All badge was missing the `/ total` portion: now always shows `X / Y` format regardless of how the toggle was triggered

## [1.6.2] - 2026-06-10

### Added
- Checkbox state is now remembered across "Scan Again": items that were manually checked or unchecked stay that way after a rescan; state resets only when the tab is closed

## [1.6.1] - 2026-06-10

### Changed
- Permanent-deletion warning dialog is no longer shown for Orphaned Workspaces (those folders no longer exist on disk); dialog is retained for Active Workspaces

## [1.6.0] - 2026-06-10

### Changed
- **Clean panel stays open at all times**: clicking "Clean" no longer closes the tab; the panel remains visible throughout the operation
- Cleaning progress and results are now shown inside the panel tab instead of the VS Code Output channel
- After cleaning: result view displays bytes freed and any errors (capped at 5), with "Scan Again" and "Close" buttons
- "Scan Again" rescans all installations and reopens the panel with updated sizes

## [1.5.6] - 2026-06-10

### Fixed
- Permanent-deletion warning dialog showed a duplicate Cancel button and a duplicate ⚠️ icon: only the large orange icon is now shown

## [1.5.1–1.5.5] - 2026-06-10

### Changed
- CSS updates to improve overall readability and visual polish

## [1.5.0] - 2026-06-09

### Changed
- Header and footer now correctly centered in a 900px column (`max-width: 900px; margin: 0 auto` on the zones themselves, the approach that actually works in VS Code webviews)
- Header title and subtitle centered and enlarged (title 1.2em, subtitle 1em)
- Content list rendered inside a rounded card (border-radius 0.8rem, dark teal background `#1c2c35`)
- Section labels: vertical padding increased to 16px for better breathing room
- Footer buttons centered with 22px vertical padding

## [1.4.9] - 2026-06-09

### Changed
- Header/footer centering: switched to `display: flex; justify-content: center` on outer zones

## [1.4.8] - 2026-06-09

### Changed
- Added `width: 100%` to body to establish defined cross-axis width for flex children in webview context

## [1.4.7] - 2026-06-09

### Changed
- Content items rendered inside a `content-inner` div; `.content` uses `display: flex; flex-direction: column; align-items: center` for centering

## [1.4.6] - 2026-06-09

### Changed
- Size badges: removed pill background/border-radius, font size increased to 0.92em, color changed to foreground (white on dark themes)
- Header and footer content wrapped in centered inner divs (`max-width: 900px`): first centering attempt
- Footer vertical padding increased

## [1.4.5] - 2026-06-09

### Changed
- Section labels ("Caches & Logs" / "Your History") now have a solid bottom border: clear visual separator before their items
- Workspace accordion entries (orphaned/active workspace rows) now separated by subtle dashed borders
- Removed dashed border from main item rows (was incorrectly placed there in 1.4.4)

## [1.4.4] - 2026-06-09

### Changed
- "YOUR HISTORY" section now has extra top margin: clear visual breathing room from Caches & Logs
- Content area constrained to max-width 900px so size badges sit close to item labels instead of floating at the far edge
- Item rows taller (7px padding) and separated by a subtle dashed border for easier row-scanning

## [1.4.3] - 2026-06-09

### Changed
- "Orphaned Workspace Storage" renamed to "Orphaned Workspaces": now shows its own accordion with only orphaned entries, all pre-checked by default
- "Existing Workspace Storage" renamed to "Existing/Active Workspaces": accordion shows only active entries, nothing pre-checked by default
- Both workspace pickers have a "Select All" checkbox, no sub-sections inside each accordion
- "YOUR HISTORY" section label color changed to vivid red (#ff4040) for better readability
- Orphaned workspace path color changed to bright amber (#ffa726) instead of muted mustard

## [1.4.2] - 2026-06-09

### Changed
- "⚠️ Your History" section label now uses error-red color: much more readable than the previous muted yellow
- Section header font size increased to be visibly larger than item text
- "Local History (Timeline)" renamed to "Timeline History"
- "Workspace Storage…" renamed to "Existing Workspace Storage…" with a clearer detail: explicitly states these are workspaces whose project folders still exist on disk

## [1.4.1] - 2026-06-09

### Fixed
- "Clean Orphaned Workspace Storage" and "Clean Timeline History" no longer disappear from the panel when the scan finds nothing on disk - they now appear (with 0 B badge) whenever enabled in Settings

## [1.4.0] - 2026-06-09

### Changed
- **Clean picker replaced with a WebviewPanel UI**: opens as a proper editor tab instead of the cramped QuickPick dropdown
- Each item row shows a checkbox, name, detail, and live size badge
- Two clear sections: "Caches & Logs" and "⚠️ Your History: permanently deleted, cannot be recovered"
- Workspace Storage picker is now an inline accordion inside the panel - expands when the row is checked, orphaned entries pre-checked, Select All toggle with indeterminate state
- Footer button reads "Clean N items · Y MB" and updates live as items are checked/unchecked
- Permanent deletion warning modal fires after the panel closes (same disruptive UX as before)

## [1.3.2] - 2026-06-08

### Added
- Group separators in the Clean picker: "Caches & Logs" and "Your History" sections now clearly labelled
- Workspace Storage picker: choose exactly which workspace states to permanently delete, with Select All toggle, orphaned entries pre-checked, and currently open workspace excluded

## [1.3.1] - 2026-06-08

### Added
- Disclaimer section in README: clarifies user responsibility for permanent deletions

## [1.3.0] - 2026-06-08

### Added
- Extension icon for the VS Code Marketplace

### Changed
- **Renamed from VS Code Janitor to Maintenance Butler**: new extension ID (`spectabile.maintenance-butler`), command IDs (`maintenanceButler.*`), and configuration keys (`maintenanceButler.*`)
- **Smart install detection**: the extension now automatically detects and cleans only the VS Code install it is currently running in (portable via `VSCODE_PORTABLE`, Insiders via `vscode.env.appName`); no manual configuration needed
- Removed `portableDataPath` setting - no longer needed with automatic detection
- Removed `includeInsiders` setting - no longer needed with automatic detection

### Fixed
- `.obsolete` extension item count was inflated by 1 when orphaned entries were found

## [1.0.0] - 2026-06-06

### Added
- Initial release
- Command: **Maintenance Butler: Clean…** - multi-select QuickPick with size preview, risk labels, and dry-run support
- Command: **Maintenance Butler: Show Disk Usage** - full disk usage report in the Output panel
- Zero-risk targets (enabled by default): CachedData, Code Cache, HTTP Cache, WebStorage, GPU Caches, Crashpad, Logs, Duplicate Extension Versions, Obsolete Extensions
- Low-risk targets (opt-in, with warning): Cached Extension VSIXs, Network Cache, Service Worker Cache, Orphaned Workspace Storage, Local History (age-based)
- Full OS support: Windows, macOS, Linux
- Portable VS Code support via `VSCODE_PORTABLE` env var
- 17 configurable settings
