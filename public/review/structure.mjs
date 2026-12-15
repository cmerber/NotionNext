// Positions always refer to the unmodified source. Masking is for recognition only.
const specials = {
  title: '标题',
  abstract: '摘要',
  keywords: '关键词',
  intro: '引言',
  related: '相关工作',
  methods: '方法',
  results: '结果',
  experiments: '实验',
  discussion: '讨论',
  conclusion: '结论',
  refs: '参考文献',
  appendix: '附录',
  thanks: '致谢',
  meta: '文档设置与作者',
  body: '正文'
}
const names = {
  title: 'title|标题|题目',
  abstract: 'abstract|summary|摘要',
  keywords: 'key words|keywords|index terms|关键词',
  intro: 'introduction|引言|绪论|前言',
  related: 'related work|related works|literature review|相关工作',
  methods:
    'method|methods|methodology|proposed method|materials and methods|方法|研究方法',
  results: 'results|experimental results|结果|实验结果',
  experiments: 'experiment|experiments|实验',
  discussion: 'discussion|讨论',
  conclusion: 'conclusion|conclusions|conclusion and future work|结论|总结',
  refs: 'references|bibliography|参考文献',
  appendix: 'appendix|附录',
  thanks: 'acknowledgments|acknowledgements|致谢'
}
const aliases = new Map(
  Object.entries(names).flatMap(([key, all]) =>
    all.split('|').map(n => [n, key])
  )
)
function clean(s) {
  return s
    .replace(/\\(?:label|thanks)\s*\{[^{}]*\}/g, '')
    .replace(/\\[a-zA-Z]+[*]?/g, '')
    .replace(/[{}~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
function category(name) {
  return (
    aliases.get(
      clean(name)
        .toLowerCase()
        .replace(/[:：.]$/, '')
    ) || 'section'
  )
}
function braces(s, start) {
  let count = 1
  for (let i = start + 1; i < s.length; i++) {
    if (s[i] === '\\') {
      i++
      continue
    }
    if (s[i] === '{') count++
    if (s[i] === '}' && !--count) return i + 1
  }
  return -1
}
const mask = s => s.replace(/[^\r\n]/g, ' ')
function texMarkers(s) {
  const marks = []
  const re =
    /\\(begin|end)\s*\{(abstract|keywords?|IEEEkeywords|document|thebibliography|frontmatter)\}|\\(documentclass|title|abstract|keywords?|chapter|(?:sub){0,2}section|bibliography|printbibliography|appendix|maketitle|author|affiliation|address|date)\b\*?(?:\s*\[[^\]]*\])?/gi
  for (const m of s.matchAll(re)) {
    if (m.index < (marks.at(-1)?.end || 0) || s[m.index - 1] === '\\') continue
    const cmd = (m[3] || m[2]).toLowerCase()
    const env = !!m[1]
    const marker = { start: m.index, end: m.index + m[0].length, depth: 0 }
    if (
      (env && m[1].toLowerCase() === 'end') ||
      [
        'documentclass',
        'document',
        'frontmatter',
        'maketitle',
        'author',
        'date',
        'affiliation',
        'address'
      ].includes(cmd)
    ) {
      marks.push({ ...marker, kind: 'meta' })
      continue
    }
    if (!env && !['printbibliography', 'appendix'].includes(cmd)) {
      const open = marker.end + s.slice(marker.end).match(/^\s*/)[0].length
      if (s[open] !== '{') continue
      const end = braces(s, open)
      if (end < 0) continue
      marker.value = s.slice(open + 1, end - 1)
      marker.end = end
    }
    if (['title', 'abstract'].includes(cmd) || cmd.includes('keyword')) {
      marker.kind = cmd.includes('keyword') ? 'keywords' : cmd
      marker.single = !env
    } else if (cmd.includes('bibliography') || cmd === 'appendix') {
      marker.kind = cmd === 'appendix' ? 'appendix' : 'refs'
    } else {
      marker.name = clean(marker.value)
      marker.kind = category(marker.name)
      marker.depth = cmd === 'subsection' ? 1 : cmd === 'subsubsection' ? 2 : 0
    }
    marks.push(marker)
  }
  return marks
}
function plainMarkers(s) {
  const marks = []
  for (const line of s.matchAll(/[^\r\n]+/g)) {
    const t = line[0].trim()
    if (!t) continue
    const start = line.index
    const field = t.match(
      /^(abstract|title|keywords?|key words|index terms|标题|摘要|关键词)\s*[:：—–-]\s*/i
    )
    const numbered = t.match(/^(\d+(?:\.\d+)*|[IVX]+)[.)、]?\s+(.{1,95})$/)
    const hash = t.match(/^(#{1,6})\s+(.+)/)
    let name = field?.[1] || numbered?.[2] || hash?.[2] || t
    let kind = category(name)
    if (hash?.[1] === '#' && !marks.length && kind === 'section') kind = 'title'
    if (
      !field &&
      !hash &&
      kind === 'section' &&
      (!numbered || /[.!?;。]$/.test(name))
    )
      continue
    const depth = hash
      ? Math.max(0, hash[1].length - 2)
      : numbered
        ? numbered[1].split('.').length - 1
        : 0
    const end = field
      ? start + line[0].indexOf(t) + field[0].length
      : start + line[0].length
    marks.push({
      start,
      end,
      kind,
      name,
      depth,
      single: kind === 'title' && !!hash
    })
  }
  if (marks.length && marks[0].kind === 'abstract') {
    const first = s.slice(0, marks[0].start).trim().split(/\r?\n/)[0]
    if (first && first.length < 210)
      marks.unshift({
        start: 0,
        end: s.indexOf(first) + first.length,
        kind: 'title',
        single: true,
        depth: 0
      })
  }
  return marks
}
function parts(source, masked, tex, start, end) {
  const range = masked.slice(start, end)
  const cuts = [0]
  const boundary = tex
    ? /\r?\n[ \t]*\r?\n\s*|\\par\b[ \t]*\r?\n?|(?=\\(?:item\b|bibitem\b|begin\{(?:figure|table|algorithm)\*?\}))/g
    : /\r?\n[ \t]*\r?\n\s*/g
  for (const m of range.matchAll(boundary)) {
    const at = m.index + m[0].length
    if (
      at > cuts.at(-1) &&
      at < range.length &&
      range.slice(cuts.at(-1), at).trim()
    )
      cuts.push(at)
  }
  cuts.push(range.length)
  return cuts
    .slice(1)
    .map((v, i) => ({
      s: source.slice(start + cuts[i], start + v),
      at: start + cuts[i]
    }))
}
export function structure(source) {
  const tex =
    /\\(?:documentclass|begin\s*\{|chapter|(?:sub)*section|title|abstract|keywords?|par)\b|\\begin\s*\{/i.test(
      source
    )
  const masked = tex
    ? source.replace(
        /\\%|%[^\r\n]*|\\begin\{(verbatim\*?|lstlisting|comment|minted)\}[\s\S]*?\\end\{\1\}/g,
        s => (s === '\\%' ? s : mask(s))
      )
    : source
  const marks = tex ? texMarkers(masked) : plainMarkers(masked)
  if (
    marks.length === 1 &&
    marks[0].kind === 'meta' &&
    /^\\documentclass/.test(source.slice(marks[0].start))
  ) {
    const end = source.indexOf('\n', marks[0].start)
    if (end >= 0 && source.slice(end).trim())
      marks.push({ kind: 'body', depth: 0, start: end + 1, end: end + 1 })
  }
  if (!marks.length && !/\r?\n[ \t]*\r?\n|\\par\b/.test(source)) return null
  const groups = []
  function add(m, start, end, headEnd = start) {
    if (end <= start) return
    const { kind, depth = 0 } = m
    let name = specials[kind] || m.name || '未命名章节'
    if (
      m.name &&
      kind !== 'section' &&
      m.name !== name &&
      !['title', 'abstract', 'keywords'].includes(kind)
    )
      name += ' · ' + m.name
    const group = {
      kind,
      name,
      depth,
      key: kind === 'section' ? clean(m.name).toLowerCase() : kind,
      blocks: []
    }
    if (kind === 'meta' || m.single) {
      group.blocks.push({
        at: start,
        s: source.slice(start, end),
        role: kind === 'meta' ? 'meta' : 'text'
      })
    } else {
      if (headEnd > start)
        group.blocks.push({
          at: start,
          s: source.slice(start, headEnd),
          role: 'heading'
        })
      if (end > headEnd)
        group.blocks.push(...parts(source, masked, tex, headEnd, end))
    }
    if (kind === 'meta' && groups.at(-1)?.kind === 'meta') {
      groups.at(-1).blocks[0].s += source.slice(start, end)
    } else groups.push(group)
  }
  const first = marks[0]?.start ?? source.length
  add({ kind: tex && marks.length ? 'meta' : 'body' }, 0, first)
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i],
      stop = marks[i + 1]?.start ?? source.length
    const headEnd =
      m.kind === 'body'
        ? m.start
        : m.end +
          source.slice(m.end, stop).match(/^\s*(?:\\label\s*\{[^{}]*\}\s*)*/)[0]
            .length
    if (m.single) {
      add(m, m.start, headEnd)
      add({ kind: tex ? 'meta' : 'body' }, headEnd, stop)
    } else if (
      m.kind === 'meta' &&
      /^(?:\\begin\s*\{document\}|\\maketitle|\\end\s*\{(?:abstract|keywords?|frontmatter|IEEEkeywords)\})/i.test(
        source.slice(m.start, m.end)
      ) &&
      masked.slice(headEnd, stop).trim() &&
      !masked.slice(headEnd, stop).trim().startsWith('\\')
    ) {
      add(m, m.start, headEnd)
      add({ kind: 'body' }, headEnd, stop)
    } else add(m, m.start, stop, headEnd)
  }
  let pos = 0,
    line = 1
  const path = []
  for (const g of groups) {
    // Equal subheadings such as “Setup” in different chapters are independent.
    path.length = g.depth
    g.parent = path.join('/')
    path.push(g.key)
    let number = 0
    for (const b of g.blocks) {
      line += (source.slice(pos, b.at).match(/\n/g) || []).length
      pos = b.at
      b.line = line
      if (!b.role) b.role = 'text'
      if (b.role === 'text') b.number = ++number
    }
  }
  return groups
}
export function displayText(s) {
  // Leave equations, citations and user macros intact. Raw source is always available.
  if (!/\\[a-z%]/i.test(s)) return s.replace(/\s+/g, ' ').trim()
  return s
    .replace(/\\%|%[^\r\n]*/g, m => (m === '\\%' ? '%' : ''))
    .replace(/\\label\s*\{[^{}]*\}/g, '')
    .replace(
      /^\s*\\(?:title|abstract|keywords?|chapter|(?:sub){0,2}section)\*?(?:\s*\[[^\]]*\])?\s*\{([\s\S]*)\}\s*$/i,
      '$1'
    )
    .replace(/\\(?:emph|textit|textbf|textrm|underline)\{([^{}]*)\}/g, '$1')
    .replace(/\\(?:noindent|par)\b/g, ' ')
    .replace(/\\\\/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
