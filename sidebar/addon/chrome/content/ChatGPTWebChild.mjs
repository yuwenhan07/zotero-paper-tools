// Restricted to the addon's own ChatGPT browsers by registerWindowActor.
// This actor only edits the visible composer or selects a user-requested file.
export class ZoteroLocalChatWebChild extends JSWindowActorChild {
  handleEvent() {
    this.applyReadingLayout();
    if (!this._layoutObserver && this.document.location.origin === 'https://chatgpt.com') {
      this._layoutObserver = new this.contentWindow.MutationObserver(() => this.applyReadingLayout());
      this._layoutObserver.observe(this.document.documentElement, {childList:true, subtree:true});
    }
  }

  didDestroy() { this._layoutObserver?.disconnect(); }

  applyReadingLayout() {
    if (this.document.location.origin !== 'https://chatgpt.com') return;
    const input = this.composer();
    if (!input || input === this._sizedComposer) return;
    this._sizedComposer = input;
    // Style the actual visible editor: the official site can change its element ID.
    const styles = {'min-height':'112px', 'max-height':'min(320px, 40vh)',
      'overflow-y':'auto', resize:'vertical', width:'100%', 'box-sizing':'border-box',
      'font-size':'15px', 'line-height':'1.65'};
    for (const [property,value] of Object.entries(styles)) input.style.setProperty(property,value,'important');
    input.setAttribute('data-zlc-composer','true');
    const form = input.closest('form');
    if (form) {
      form.style.setProperty('max-width','none','important');
      form.style.setProperty('width','100%','important');
    }
    let parent = input.parentElement;
    for (let depth=0; parent && depth<5; depth++,parent=parent.parentElement) {
      const computed = this.contentWindow.getComputedStyle(parent);
      const max = parseFloat(computed.maxHeight);
      if (max > 0 && max < 360) parent.style.setProperty('max-height','min(360px, 46vh)','important');
      if (parseFloat(computed.borderTopLeftRadius) > 24) parent.style.setProperty('border-radius','16px','important');
      if (parent === form) break;
    }
  }

  async receiveMessage({name, data}) {
    try {
      if (this.document.location.origin !== 'https://chatgpt.com') {
        throw new Error('请先在 ChatGPT 官网完成登录。');
      }
      if (name === 'layoutInfo') {
        const input = this.composer();
        return {ok:true, editorHeight:input?.getBoundingClientRect().height || 0,
          minimumHeight:input ? this.contentWindow.getComputedStyle(input).minHeight : null,
          editorTag:input?.localName, editorID:input?.id, resize:input ? this.contentWindow.getComputedStyle(input).resize : null,
          viewportHeight:this.contentWindow.innerHeight};
      }
      this.applyReadingLayout();
      if (name === 'insertText') return this.insertText(data.text);
      if (name === 'attachPdf') return await this.attachPdf(data.file);
      throw new Error('不支持的网页操作。');
    } catch (error) { return {ok:false, error:error.message}; }
  }

  composer() {
    const doc = this.document;
    return [...doc.querySelectorAll('#prompt-textarea,textarea[placeholder],main [contenteditable="true"]')]
      .find(node => node.getClientRects().length && !node.disabled);
  }

  insertText(text) {
    if (typeof text !== 'string' || !text.trim() || text.length > 100000) {
      throw new Error('选区为空或过长，请缩小选区。');
    }
    const input = this.composer();
    if (!input) throw new Error('未找到提问框，请先完成登录或等待网页加载。');
    const win = this.contentWindow;
    input.focus();
    if (input.localName === 'textarea') {
      const old = input.value;
      const setter = Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement.prototype, 'value').set;
      setter.call(input, old + (old.trim() ? '\n\n' : '') + text);
      input.dispatchEvent(new win.Event('input', {bubbles:true}));
    } else {
      const range = this.document.createRange();
      range.selectNodeContents(input); range.collapse(false);
      const selection = win.getSelection(); selection.removeAllRanges(); selection.addRange(range);
      const prefix = input.textContent.trim() ? '\n\n' : '';
      if (!this.document.execCommand('insertText', false, prefix + text)) {
        throw new Error('网页未接受选区，请使用“复制选区”后粘贴到提问框。');
      }
    }
    return {ok:true, chars:text.length}; // No automatic send.
  }

  async attachPdf(original) {
    if (!original || !/\.pdf$/i.test(original.name || '') || !Number.isFinite(original.size)) throw new Error('需要 PDF 原文件。');
    if (!this.composer()) throw new Error('请先完成登录并等待提问框出现。');
    // The parent process opens the original File. The content actor receives it
    // via structured clone; it never tries to open an nsIFile in a content process.
    const input = [...this.document.querySelectorAll('input[type="file"]')].find(node => {
      const accept = (node.accept || '').toLowerCase();
      return !node.disabled && (!accept || accept.includes('pdf') || accept.includes('*') || accept.includes('.doc'));
    });
    if (!input) throw new Error('网页上传入口尚未就绪；请点网页“＋ → 添加照片和文件”，可用“复制 PDF 路径”定位原文件。');
    input.mozSetFileArray([original]);
    input.dispatchEvent(new this.contentWindow.Event('input', {bubbles:true}));
    input.dispatchEvent(new this.contentWindow.Event('change', {bubbles:true}));
    return {ok:true, name:original.name, bytes:original.size};
  }
}
