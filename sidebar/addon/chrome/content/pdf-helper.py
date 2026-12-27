"""Read a PDF text layer, render original pixels, and upload scoped assets. No OCR."""
import base64
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
import uuid

MAX_PDF = 80 * 1024 * 1024
MAX_UPLOAD = 20 * 1024 * 1024


def fingerprint(path):
    path = Path(path).resolve(strict=True)
    if path.suffix.lower() != '.pdf' or path.stat().st_size > MAX_PDF:
        raise ValueError('需要不超过 80 MiB 的本地 PDF。')
    with path.open('rb') as f:
        if f.read(5) != b'%PDF-':
            raise ValueError('附件不是 PDF。')
        f.seek(0)
        digest = hashlib.file_digest(f, 'sha256').hexdigest()
    return path, digest


def pdf(request):
    from pypdf import PdfReader
    path, digest = fingerprint(request['path'])
    if request.get('documentId') and request['documentId'] != digest:
        raise ValueError('PDF 已发生变化，请重新附上 PDF。')
    reader = PdfReader(path)
    if reader.is_encrypted:
        raise ValueError('暂不支持加密 PDF，请使用已解密副本。')
    return path, digest, reader


def captions(text):
    lines = text.splitlines()
    return [line.strip()[:300] for line in lines
            if re.match(r'^\s*(Fig(?:ure)?\.?|T\s*able|图|表)\s*\d+', line, re.I)][:20]


def metadata(request):
    path, digest, reader = pdf(request)
    if len(reader.pages) > 500:
        raise ValueError('暂支持不超过 500 页的 PDF。')
    index = []
    for i, page in enumerate(reader.pages):
        text = page.extract_text() or ''
        index.append({'page': i + 1, 'captionCandidates': captions(text),
                      'textChars': len(text)})
    return {'documentId': digest, 'filename': path.name, 'pageCount': len(reader.pages),
            'bytes': path.stat().st_size, 'pages': index, 'ocr': False}


def text_layer(request):
    _path, _digest, reader = pdf(request)
    text = '\n\n'.join(page.extract_text() or '' for page in reader.pages)
    return {'text': text[:120000], 'truncated': len(text) > 120000, 'ocr': False}


def render(request):
    from PIL import Image
    path, digest, reader = pdf(request)
    page = request['page']
    if not isinstance(page, int) or isinstance(page, bool) or not 1 <= page <= len(reader.pages):
        raise ValueError('PDF 页码超出范围。')
    rect = request.get('rect')
    if rect is not None:
        if (len(rect) != 4 or any(not isinstance(v, (int, float)) or isinstance(v, bool) for v in rect)
                or not (0 <= rect[0] < rect[2] <= 1 and 0 <= rect[1] < rect[3] <= 1)
                or rect[2] - rect[0] < .02 or rect[3] - rect[1] < .02):
            raise ValueError('裁切范围应为页面左上角起算的 [左, 上, 右, 下]，数值在 0 至 1 之间。')
    text = reader.pages[page - 1].extract_text() or ''
    caption = request.get('caption', '').strip()
    normalized = lambda s: re.sub(r'\s+', '', s).replace('\u00ad', '')
    if caption and normalized(caption) not in normalized(text):
        raise ValueError('图注必须逐字来自该页 PDF 文本层；不能自行改写或补造原始图注。')
    directory = Path(request['directory']).resolve()
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    executable = request['renderer']
    asset_id = uuid.uuid4().hex
    with tempfile.TemporaryDirectory(prefix='render-', dir=directory) as temporary:
        prefix = str(Path(temporary) / 'page')
        subprocess.run([executable, '-f', str(page), '-l', str(page), '-r', '150',
                        '-scale-to', '2400', '-singlefile', '-png', str(path), prefix],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=50)
        with Image.open(prefix + '.png') as source:
            image = source.convert('RGB')
            if rect is not None:
                w, h = image.size
                image = image.crop((round(rect[0] * w), round(rect[1] * h),
                                    round(rect[2] * w), round(rect[3] * h)))
            output = directory / (asset_id + '.png')
            image.save(output, 'PNG')
            os.chmod(output, 0o600)
            width, height = image.size
    data = output.read_bytes()
    if len(data) > 5 * 1024 * 1024:
        output.unlink()
        raise ValueError('页面图像过大，请缩小裁切范围。')
    return {'assetId': asset_id, 'documentId': digest, 'path': str(output),
            'page': page, 'rect': rect, 'caption': caption, 'width': width, 'height': height,
            'text': text[:30000], 'ocr': False,
            'imageUrl': 'data:image/png;base64,' + base64.b64encode(data).decode('ascii')}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def upload(request):
    path = Path(request['path']).resolve(strict=True)
    if path.stat().st_size > MAX_UPLOAD:
        raise ValueError('Notion 单文件上传限 20 MiB。')
    ticket = request['ticket']
    url = urllib.parse.urlsplit(ticket['upload_url'])
    expected = '/v1/mcp/file_uploads/' + ticket['file_upload_id'] + '/send'
    if (url.scheme != 'https' or url.hostname != 'api.notion.com' or url.port not in (None, 443)
            or url.username or url.password or url.path != expected or url.query or url.fragment
            or ticket.get('upload_method') != 'POST' or ticket.get('upload_form_field') != 'file'):
        raise ValueError('拒绝不属于 Notion 单文件上传接口的地址。')
    headers = ticket.get('upload_headers', {})
    if set(k.lower() for k in headers) != {'authorization'}:
        raise ValueError('Notion 上传凭据格式不符合预期。')
    boundary = 'zotero-' + uuid.uuid4().hex
    filename = 'figure-' + path.stem + '.png'
    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{filename}"\r\n'
            'Content-Type: image/png\r\n\r\n').encode() + path.read_bytes() + f'\r\n--{boundary}--\r\n'.encode()
    req = urllib.request.Request(ticket['upload_url'], data=body, method='POST',
                                 headers={**headers, 'Content-Type': 'multipart/form-data; boundary=' + boundary})
    try:
        with urllib.request.build_opener(NoRedirect()).open(req, timeout=60) as response:
            result = json.load(response)
    except urllib.error.HTTPError as error:
        raise ValueError(f'Notion 文件上传失败（HTTP {error.code}），请重试以获取新的上传凭据。') from None
    if result.get('status') != 'uploaded':
        raise ValueError('Notion 尚未确认文件上传完成。')
    # Do not return or log upload credentials or short-lived URLs.
    return {k: result[k] for k in ('id', 'status', 'markdown_source', 'suggested_markdown') if k in result}


def main(request):
    operations = {'metadata': metadata, 'text': text_layer, 'render': render, 'upload': upload}
    if request.get('operation') not in operations:
        raise ValueError('未知 PDF 操作。')
    return operations[request['operation']](request)


if __name__ == '__main__':
    try:
        request = json.loads(sys.stdin.readline(2 * 1024 * 1024))
        print(json.dumps({'ok': True, 'result': main(request)}, ensure_ascii=False))
    except Exception as error:
        print(json.dumps({'ok': False, 'error': str(error)[:500]}, ensure_ascii=False))
        sys.exit(1)
