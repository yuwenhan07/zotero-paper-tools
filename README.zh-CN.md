# Zotero 论文阅读工具

[English](README.md) · [发布页](https://github.com/yuwenhan07/zotero-paper-tools/releases/latest) · [翻译插件改动记录](translate/CHANGES.md)

读论文时，碰到没看懂的推导，我会把原文和页码带到右侧追问。只想查一个词时，直接划选就能看到译文。两个插件可以单独安装。

| 插件 | 适合做什么 | 安装包 |
| --- | --- | --- |
| [论文侧栏](sidebar) | 在 PDF 旁边使用 ChatGPT 网页或本机 Codex，每份附件保留各自的对话。 | [0.4.4 · XPI](https://github.com/yuwenhan07/zotero-paper-tools/releases/download/v2026.12.27/zotero-local-chat-0.4.4.xpi) |
| [划词翻译修复版](translate) | 在多篇论文间快速划词，让每个浮窗都显示对应选区的译文。 | [2.4.8.2 · XPI](https://github.com/yuwenhan07/zotero-paper-tools/releases/download/v2026.12.27/translate-for-zotero-selection-fix-2.4.8.2.xpi) |

## 安装

1. 从上表下载需要的 **XPI** 文件。源码压缩包供开发使用。
2. 在 Zotero 里打开 **工具 → 插件 → 齿轮 → 从文件安装插件**，选择 XPI，按提示重启。
3. 打开一篇 PDF，展开右侧栏，或选中一段文字试用翻译浮窗。

**如果已经装了 Translate for Zotero，安装修复版会覆盖原版。** 两者共用插件 ID 和更新地址，后续上游更新也可能覆盖修复版。需要恢复时，可重新安装[上游发布的版本](https://github.com/windingwind/zotero-pdf-translate/releases)。论文侧栏需要手动更新。

两个插件都是非官方版本。清单声明兼容 Zotero 7.9.9–10.9.9，主要开发环境是 macOS 上的 Zotero 10，其他组合仍需实测。

## 论文侧栏

**ChatGPT 网页**是默认模式。首次打开「更多 → 网页登录」，在 Zotero 内登录并刷新侧栏。划选一句话，点击「带入选区」或「翻译选区」，核对提问框中的原文和页码后再发送。网页模式不需要安装 Codex。历史对话保存在 ChatGPT 账号中，插件按附件记住对话链接。

**点击「附上当前 PDF」就会开始上传原文件，无需等到发送问题。** 请只上传有权分享的文件。如果网页改版导致快捷上传失效，可使用网页自带的文件选择器。

**本机 Codex** 使用已登录的 Codex CLI。切换模式后点「检查连接」，带入选区或附上 PDF 上下文，按 Cmd/Ctrl + Enter 发送。回答支持 Markdown 和公式。0.4.4 请求 `gpt-6.3-astra`，推理强度为中等，能否调用取决于账号权限。

- 本机模式通过 app-server 调用模型服务，会发送问题和所选材料，使用账号额度。对话记录位于 Zotero 数据目录下的 `zotero-local-chat/conversations.json`。
- PDF 工具读取文字层，按需渲染页面，不做 OCR。需安装 Python 的 `pypdf`、`Pillow` 和 Poppler 的 `pdftoppm`。整理到 Notion 需要连接对应服务并有目标页面的写入权限。
- 如果找不到程序，可在 Zotero 高级配置中设置 `extensions.zoterolocalchat.codexPath`、`extensions.zoterolocalchat.pythonPath` 和 `extensions.zoterolocalchat.pdftoppmPath`，填入对应可执行文件路径。

<details>
<summary>查看侧栏效果，使用模拟论文与对话</summary>

<img src="docs/sidebar-preview.png" alt="论文侧栏的离线模拟界面" width="360">

[离线预览](sidebar/preview.html)不连接真实账号或文献库。

</details>

## 划词翻译修复版

在翻译插件设置中选择自己的翻译服务。选中的内容会发送给该服务，和侧栏对话相互独立。部分上游服务仍使用 HTTP，请先核对服务地址，避免发送敏感内容。公开版使用彩云时需要自行填写令牌。

可以在第一篇文章中选一个词，趁译文还没返回，切到另一篇文章选一整段。每个浮窗会跟随原来的阅读器、附件和选区。添加到笔记时，保留的是点击当时的原文和标注。

浮窗只显示译文，短词宽 280 像素，长段宽 420 像素，受阅读器可用宽度限制。超过 240 像素的译文在窗内滚动。

## 开发与致谢

[构建和离线测试命令](README.md#build-and-check)分别生成 `sidebar/dist/` 与 `translate/build/` 中的安装包。构建翻译插件时，独立窗口的 `close-shortcut` 可能触发本地化提示，该窗口也会加载宿主的 `browserSets.ftl`。

论文侧栏由我开发。翻译修复版基于 windingwind 和贡献者的 [Translate for Zotero v2.4.8](https://github.com/windingwind/zotero-pdf-translate/tree/v2.4.8)，沿用 [AGPL-3.0-or-later](translate/LICENSE)。两个安装包均附第三方许可。反馈问题时请移除论文原文、账号信息和服务密钥。
