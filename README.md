# Zotero Paper Tools

[中文说明](README.zh-CN.md) · [Downloads](https://github.com/yuwenhan07/zotero-paper-tools/releases/latest) · [Translation changes](translate/CHANGES.md)

I use two plugins while reading papers. For a difficult paragraph, I can ask a question without losing my place. For a quick translation, I can select a term and keep reading while the result comes back.

| Plugin | What it does | Install |
| --- | --- | --- |
| [Paper Sidebar](sidebar) | Open ChatGPT or Codex beside a PDF and keep conversations separate for each attachment. | [0.4.4 · XPI](https://github.com/yuwenhan07/zotero-paper-tools/releases/download/v2026.12.27/zotero-local-chat-0.4.4.xpi) |
| [Translate for Zotero · Selection Fix](translate) | Keep translations attached to the right selection, even across two open readers. | [2.4.8.2 · XPI](https://github.com/yuwenhan07/zotero-paper-tools/releases/download/v2026.12.27/translate-for-zotero-selection-fix-2.4.8.2.xpi) |

These are independent, unofficial plugins. You can install either one. The sidebar controls are in Chinese.

## Install

1. Download an **XPI** above. The source archive is for development.
2. In Zotero, open **Tools → Plugins**, click the gear and choose **Install Plugin From File…**. Select the XPI and restart if prompted.
3. Open a PDF. Expand the right pane for the sidebar, or select text to try the translation popup.

**Already using Translate for Zotero?** The fix shares the original plugin ID and replaces it on installation. It keeps the upstream update URL, so a later upstream update may replace the fix. To return to the original build, install an [upstream release](https://github.com/windingwind/zotero-pdf-translate/releases). Sidebar updates are manual.

Both manifests declare Zotero 7.9.9–10.9.9. Development focused on Zotero 10 on macOS. Other versions and platforms need testing.

## Ask about a passage

**ChatGPT web** is the default. Use **更多 → 网页登录** to sign in inside Zotero, then refresh the pane. Select text and click **带入选区** to draft a question with the page number. Edit it before sending. Click **翻译选区** to draft a translation request. You do not need the Codex CLI for this mode.

**Attaching a PDF starts an upload immediately.** Clicking **附上当前 PDF** sends the original file to ChatGPT even before you submit a question. Only attach files you have permission to share. If the web interface changes, use its own file picker. Web conversations live in your ChatGPT account. The plugin keeps the conversation link for each attachment.

**Local Codex** uses a signed-in Codex CLI through its app server. Choose **本机 Codex → 检查连接**, add a selection or PDF context and press **Cmd/Ctrl + Enter** to send. Replies support Markdown and KaTeX. This mode uses your account's model access and quota. Version 0.4.4 requests `gpt-6.3-astra` with medium reasoning effort. Availability depends on your account.

- Codex receives extracted text and can request rendered pages. The plugin performs no OCR. Optional PDF tools require Python with `pypdf` and `Pillow`, plus Poppler's `pdftoppm`.
- If automatic detection fails, set executable paths in Zotero's Config Editor using `extensions.zoterolocalchat.codexPath`, `extensions.zoterolocalchat.pythonPath` or `extensions.zoterolocalchat.pdftoppmPath`.
- The plugin keeps Codex history in `zotero-local-chat/conversations.json` under the Zotero data directory. Running the CLI locally still sends prompts and selected material to the model service. Notion export requires a connected account with permission to write to the destination.

<details>
<summary>See the sidebar with a simulated paper and conversation</summary>

<img src="docs/sidebar-preview.png" alt="Offline sidebar preview showing a sample paper, a response and the question box" width="360">

The [preview](sidebar/preview.html) uses a simulated host. No account or library is connected.

</details>

## Translate a selection

Choose a provider in the translation plugin settings. The selected text goes to that provider independently of the sidebar. Check the provider before sharing sensitive material. Some inherited providers still use HTTP. For Caiyun, enter your own token in settings.

Try selecting a word in one reader and a longer passage in another before the first request finishes. Each popup follows its own selection. Adding to a note preserves the text and annotation you clicked on.

The popup shows just the translation. It uses 280 or 420 px depending on selection length, stays within the reader and scrolls after 240 px of text.

## Build and check

Use a recent Node.js with npm, plus `zip` and `unzip`. Run each block from the repository root in a POSIX shell. These checks use simulated readers and require no account.

```sh
cd sidebar
npm ci --ignore-scripts
npm run build
npm test
```

```sh
cd translate
npm ci --ignore-scripts
NODE_ENV=production npm run build
node --test test/selectionBinding.node.test.cjs
```

Find the packages in `sidebar/dist/` and `translate/build/`. The translation XPI is renamed for distribution. The translation build can warn about `close-shortcut` in the standalone window, which also loads the host's `browserSets.ftl`.

## Credits

I built the sidebar and modified [Translate for Zotero v2.4.8](https://github.com/windingwind/zotero-pdf-translate/tree/v2.4.8) by windingwind and contributors. The [AGPL-3.0-or-later license](translate/LICENSE) covers the translation plugin and my changes to it. Both XPIs include dependency notices. Please omit private papers, account details and provider keys from issue reports.
