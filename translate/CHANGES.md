# Translate for Zotero · Selection Fix

This is an unofficial modification by Wenhan Yu of [Translate for Zotero v2.4.8](https://github.com/windingwind/zotero-pdf-translate/tree/v2.4.8) by windingwind and contributors. The [AGPL-3.0-or-later license](LICENSE) applies to the translation plugin, including these changes. For the release source and build instructions, see [Zotero Paper Tools](https://github.com/yuwenhan07/zotero-paper-tools/tree/v2026.12.27).

## 2.4.8.1 · 16 October 2026

- Keep each popup tied to the selection that opened it. Refresh, manual translation and keyboard shortcuts use that task.
- Check both the reader instance and the attachment before reusing text. Concatenating selections creates a new request so an in-flight translation keeps its original input.
- Clear the previous word's audio on a new selection. Capture the source text and annotation when the user clicks to add a note.

## 2.4.8.2 · 16 October 2026

- Show only the translation and keep the source out of the loading state.
- Use 280 px for short selections and 420 px for longer passages, limited by the reader viewport. Scroll inside the popup after 240 px of translated text. Clamp restored dimensions too.

The implementation is in [popup.ts](src/modules/popup.ts), [hooks.ts](src/hooks.ts) and [task.ts](src/utils/task.ts). The [offline tests](test/selectionBinding.node.test.cjs) cover reader isolation, request timing, popup sizing, audio and notes. The version and display name are set in the package metadata.

## Public package · 27 December 2026

Added change notices, the license text and dependency notices to the distribution. Trimmed trailing spaces and blank lines in upstream locale and service files. Removed the upstream test token from `caiyun.ts`. This provider now requires your own token and uses the [documented HTTPS endpoint](https://docs.caiyunapp.com/lingocloud-api/index.html). The extension ID and upstream update URL are unchanged. Installing this build replaces the upstream extension. A later upstream update can replace this build.
