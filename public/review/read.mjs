import { unzipSync, strFromU8 } from './vendor/zip.mjs'
function archive(data, accept) {
  let size = 0
  const files = unzipSync(data, {
    filter: f => {
      if (!accept(f.name)) return false
      if ((size += f.originalSize) > 12000000)
        throw Error('解压后的文本过大，请只上传需要的章节。')
      return true
    }
  })
  return Object.fromEntries(
    Object.entries(files).map(([k, v]) => [
      k.replace(/^\.\//, ''),
      strFromU8(v)
    ])
  )
}
function latex(data) {
  const files = archive(data, n => /\.tex$/i.test(n) && !n.includes('__MACOSX'))
  const keys = Object.keys(files)
  const roots = keys.filter(k => /^[ \t]*\\documentclass/m.test(files[k]))
  const root =
    roots.find(n => /(^|\/)main\.tex$/i.test(n)) ||
    (roots.length === 1 ? roots[0] : keys.length === 1 ? keys[0] : null)
  if (!root) throw Error('未找到唯一主文件，请单独上传 main.tex 或对应章节。')
  const folder = s => s.slice(0, s.lastIndexOf('/') + 1)
  const seen = new Set()
  function expand(name) {
    if (seen.has(name) || seen.size >= 150)
      throw Error('检测到重复引用或项目过大，请按章节导入。')
    seen.add(name)
    return files[name].replace(
      /^([^%\n]*?)\\(?:input|include)\s*\{([^}]+)\}/gm,
      (m, start, part) => {
        const path =
          part
            .trim()
            .replace(/^\.\//, '')
            .replace(/\.tex$/i, '') + '.tex'
        const sub = [folder(root) + path, folder(name) + path].find(k =>
          Object.hasOwn(files, k)
        )
        if (!sub) throw Error('找不到子文件 ' + path + '，请按章节对比。')
        return start + '\n' + expand(sub) + '\n'
      }
    )
  }
  const text = expand(root)
  return {
    text,
    notice:
      '已展开 ' +
      seen.size +
      ' 个 TeX 文件。未展开的文件 ' +
      (keys.length - seen.size) +
      ' 个。导出为合并文本。'
  }
}
function word(data) {
  const file = archive(data, n => n === 'word/document.xml')
  if (!file['word/document.xml']) throw Error('没有找到 Word 正文。')
  const doc = new DOMParser().parseFromString(
    file['word/document.xml'],
    'application/xml'
  )
  const w = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  const text = Array.from(doc.getElementsByTagNameNS(w, 'p'), p =>
    Array.from(p.getElementsByTagName('*'))
      .map(n =>
        n.localName === 't'
          ? n.textContent
          : n.localName === 'tab'
            ? '\t'
            : n.localName === 'br'
              ? '\n'
              : ''
      )
      .join('')
  ).join('\n\n')
  return { text, notice: '只对比 Word 正文文本，排版与公式结构未保留。' }
}
function extractAnchor(items, a) {
  const q = a.quadPoints
  if (!q?.length) return ''
  const boxes = []
  for (let i = 0; i + 7 < q.length; i += 8) {
    const xs = [q[i], q[i + 2], q[i + 4], q[i + 6]],
      ys = [q[i + 1], q[i + 3], q[i + 5], q[i + 7]]
    boxes.push([
      Math.min(...xs),
      Math.min(...ys),
      Math.max(...xs),
      Math.max(...ys)
    ])
  }
  const parts = []
  for (const t of items) {
    const x = t.transform[4],
      y = t.transform[5] + t.height * 0.35
    for (const [left, bottom, right, top] of boxes) {
      if (
        y < bottom - 1 ||
        y > top + 1 ||
        x + t.width <= left ||
        x >= right ||
        !t.width
      )
        continue
      const scale = t.str.length / t.width
      parts.push(
        t.str.slice(
          Math.max(0, Math.round((left - x) * scale)),
          Math.ceil((right - x) * scale)
        )
      )
    }
  }
  return parts.join(' ').trim()
}
async function pdf(data, annotations, progress) {
  const lib = await import('./vendor/pdf.min.mjs')
  lib.GlobalWorkerOptions.workerSrc = new URL(
    './vendor/pdf.worker.min.mjs',
    import.meta.url
  ).href
  const doc = await lib.getDocument({
    data,
    isEvalSupported: false,
    enableXfa: false,
    useWorkerFetch: false
  }).promise
  const pages = [],
    notes = []
  try {
    for (let page = 1; page <= doc.numPages; page++) {
      progress('正在读取第 ' + page + ' / ' + doc.numPages + ' 页')
      const p = await doc.getPage(page)
      const items = (await p.getTextContent()).items.filter(t => t.str)
      // Keep heading lines and larger vertical gaps so PDF text can still
      // participate in the section parser without treating a wrap as a paragraph.
      let text = '',
        prev
      for (const item of items) {
        if (prev) {
          const height = Math.max(item.height, prev.height, 1)
          const dy = prev.transform[5] - item.transform[5]
          const lineBreak = prev.hasEOL || Math.abs(dy) > height * 0.6
          if (lineBreak && /[a-z]-$/i.test(text) && /^[a-z]/.test(item.str))
            text = text.slice(0, -1)
          else if (lineBreak)
            text += dy > height * 1.65 || dy < -height * 2 ? '\n\n' : '\n'
          else if (!/\s$/.test(text)) text += ' '
        }
        text += item.str
        prev = item
      }
      pages.push(text)
      if (annotations)
        for (const a of await p.getAnnotations()) {
          if (['Link', 'Widget', 'Popup'].includes(a.subtype)) continue
          const comment = a.contentsObj?.str?.trim() || ''
          const anchor = extractAnchor(items, a)
          const kind =
            {
              Text: '便签',
              Highlight: '高亮',
              FreeText: '文本',
              Ink: '手写',
              Underline: '下划线',
              StrikeOut: '删除线',
              Squiggly: '波浪线'
            }[a.subtype] || '标记'
          notes.push({
            page,
            kind,
            anchor,
            comment: comment || '此标记没有文字说明，请查看 PDF 原页。'
          })
        }
      p.cleanup()
    }
  } finally {
    await doc.destroy()
  }
  if (annotations)
    return {
      notes,
      notice: notes.length
        ? '读取到 ' + notes.length + ' 条批注，位置匹配需复核。'
        : '未发现可读取的 PDF 批注。扁平化标记或扫描件无法自动提取。'
    }
  return {
    text: pages.join('\n\n'),
    notice: 'PDF 仅提取文字，双栏顺序、公式和断行请核对原页。'
  }
}
export async function read(file, annotations, progress) {
  if (file.size > 60 * 1024 * 1024)
    throw Error('文件超过 60 MB，请拆分后重试。')
  const ext = file.name.split('.').pop().toLowerCase()
  if (annotations && ext !== 'pdf') throw Error('导师批注请使用 PDF。')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (ext === 'pdf') return pdf(bytes, annotations, progress)
  if (ext === 'zip') return latex(bytes)
  if (ext === 'docx') return word(bytes)
  if (!['tex', 'md', 'txt'].includes(ext))
    throw Error('请上传 TeX、ZIP、PDF、DOCX、TXT 或 MD 文件。')
  return {
    text: new TextDecoder('utf-8', { fatal: true }).decode(bytes),
    notice: ''
  }
}
