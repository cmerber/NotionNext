import diff from './vendor/diff.mjs'

const norm = s => s.trim().replace(/\s+/gu, ' ')
const readable = s =>
  s
    .toLowerCase()
    .normalize('NFKC')
    .replace(/\\[a-z]+[*]?/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
const words = s => new Set(readable(s).split(' ').filter(Boolean))
function similarity(a, b) {
  if (!a.size || !b.size) return 0
  let n = 0
  for (const w of a) if (b.has(w)) n++
  return (2 * n) / (a.size + b.size)
}
// Encode each complete token as one character for a bounded Myers diff.
function sequence(a, b, key = x => x) {
  const ids = new Map()
  const encode = xs =>
    xs
      .map(x => {
        const k = key(x)
        if (!ids.has(k)) ids.set(k, String.fromCharCode(0x1000 + ids.size))
        return ids.get(k)
      })
      .join('')
  if (a.length + b.length > 9500)
    return [
      [-1, a],
      [1, b]
    ]
  let i = 0,
    j = 0
  return diff(encode(a), encode(b)).map(([op, chars]) => {
    const n = chars.length
    const tokens = op === 1 ? b.slice(j, j + n) : a.slice(i, i + n)
    if (op !== 1) i += n
    if (op !== -1) j += n
    return [op, tokens]
  })
}
export function wordChanges(a, b) {
  const tokenize = s =>
    s.match(
      /\\[A-Za-z]+|\d+(?:\.\d+)?|[\p{Script=Han}]|[\p{L}\p{M}]+|\s+|./gu
    ) || []
  return sequence(tokenize(a.trim()), tokenize(b.trim())).map(([k, v]) => [
    k,
    v.join('')
  ])
}
// Keep original whitespace in every span. Joining all left or right spans must be lossless.
function split(source) {
  const rows = []
  let section = '正文',
    offset = 0
  const boundary =
    /(?<=\n)(?=\\(?:chapter|(?:sub)*section|begin|end|item|input|include|caption|label|bibitem|title)\b)|\n[ \t]*\n\s*|(?<=[.!?。！？])(?:[ \t]+|\n+)(?=[A-Z\\$"'“\u3400-\u9fff])|(?<=[。！？])(?=\S)|(?<=\n)(?=[ \t]*%)/gu
  const add = end => {
    const s = source.slice(offset, end)
    if (!s) return
    const h = s.match(/^\s*\\(?:chapter|(?:sub)*section)\*?\{([^}]+)\}/)
    if (h) section = h[1].slice(0, 80)
    rows.push({ s, section, line: 1 })
    offset = end
  }
  for (const m of source.matchAll(boundary)) {
    if (
      /(?:\b(?:Fig|Tab|Eq|Ref|Sec|Dr|Prof|al|e\.g|i\.e)|\b[A-Z])\.$/.test(
        source.slice(Math.max(0, m.index - 12), m.index)
      )
    )
      continue
    add(m.index + m[0].length)
  }
  add(source.length)
  let line = 1
  for (const r of rows) {
    r.line = line
    line += (r.s.match(/\n/g) || []).length
  }
  return rows
}
function align(left, right) {
  const rows = []
  const put = (a, b) => {
    const old = a.map(x => x.s).join(''),
      now = b.map(x => x.s).join('')
    const meta = a[0] || b[0]
    rows.push({
      old,
      now,
      section: meta.section,
      line: a[0]?.line,
      newLine: b[0]?.line,
      changed: norm(old) !== norm(now),
      notes: []
    })
  }
  function gap(a, b) {
    if (!a.length || !b.length) {
      for (const x of a) put([x], [])
      for (const y of b) put([], [y])
      return
    }
    if ((a.length <= 1 && b.length <= 3) || (b.length <= 1 && a.length <= 3)) {
      put(a, b)
      return
    }
    // Bounded lookahead realigns inserted and deleted sentences in a rewritten block.
    let i = 0,
      j = 0
    const A = a.map(x => words(x.s)),
      B = b.map(x => words(x.s))
    while (i < a.length || j < b.length) {
      if (i === a.length) {
        put([], [b[j++]])
        continue
      }
      if (j === b.length) {
        put([a[i++]], [])
        continue
      }
      let x = i,
        y = j,
        best = 0.3
      for (let p = i; p < Math.min(i + 6, a.length); p++)
        for (let q = j; q < Math.min(j + 6, b.length); q++) {
          const v = similarity(A[p], B[q]) - 0.07 * (p - i + q - j)
          if (v > best) {
            best = v
            x = p
            y = q
          }
        }
      while (i < x || j < y) put(i < x ? [a[i++]] : [], j < y ? [b[j++]] : [])
      put([a[i++]], [b[j++]])
    }
  }
  let a = [],
    b = [],
    li = 0,
    ri = 0
  for (const [op, tokens] of sequence(left, right, r => norm(r.s))) {
    if (op === 0) {
      gap(a, b)
      a = []
      b = []
      for (const token of tokens) put([left[li++]], [right[ri++]])
    } else if (op < 0) {
      a = tokens
      li += tokens.length
    } else {
      b = tokens
      ri += tokens.length
    }
  }
  gap(a, b)
  return rows
}
export function compare(old, now, notes = []) {
  if (old.length + now.length > 1400000)
    throw Error('稿件过长，请按章节对比（两稿合计不超过 140 万字符）。')
  const rows = align(split(old), split(now))
  const targets = rows.map(r => readable(r.old))
  const sets = targets.map(words)
  for (const note of notes) {
    const text = readable(note.anchor || '')
    const tokens = words(text)
    let best = 0,
      second = 0,
      id = -1
    if (text.length >= 10 && (tokens.size >= 3 || /[\u3400-\u9fff]/.test(text)))
      targets.forEach((s, i) => {
        const score = s.includes(text) ? 1 : similarity(sets[i], tokens)
        if (score > best) {
          second = best
          best = score
          id = i
        } else second = Math.max(second, score)
      })
    if (id >= 0 && best >= 0.65 && best - second > 0.12)
      rows[id].notes.push(note)
    else
      rows.push({
        unmatched: true,
        old: '',
        now: '',
        notes: [note],
        section: '未定位'
      })
  }
  return rows
}
export function details(r) {
  if (r.unmatched)
    return [
      '未定位',
      '需要手动关联',
      '批注缺少明确的文字范围，或有多个相似位置。请对照页码选择对应原句。',
      true
    ]
  if (!r.changed && !r.notes.length)
    return ['无修改', '无修改', '两版文字一致。', false]
  if (!r.changed)
    return [
      '原句未改',
      '核对批注',
      '这句话没有实质文字变化。请查看相邻段落，确认是否在其他位置回应了意见。',
      true
    ]
  if (!r.old.trim() || !r.now.trim())
    return !r.old.trim()
      ? ['新增', '新增内容', '原稿中没有对应文字，请核对新陈述的依据。', false]
      : [
          '删除',
          '删除内容',
          '修改稿中没有对应文字，请检查是否移到了其他段落或遗漏了限定条件。',
          true
        ]
  const dif = wordChanges(r.old, r.now)
  const removed = dif
    .filter(([k]) => k === -1)
    .map(x => x[1])
    .join(' ')
  const added = dif
    .filter(([k]) => k === 1)
    .map(x => x[1])
    .join(' ')
  const tags = [],
    tips = []
  const fmt = s => s.slice(0, 90) || '无'
  function check(re, label, hint) {
    const a = (removed.match(re) || []).join('、'),
      b = (added.match(re) || []).join('、')
    if (a !== b) {
      tags.push(label)
      tips.push(label + '发生变化（' + fmt(a) + ' → ' + fmt(b) + '）。' + hint)
    }
  }
  check(/\d+(?:\.\d+)?%?/g, '数值', '请与表格、实验记录或参数设置逐一核实。')
  check(
    /\\(?:[A-Za-z]+)|[=<>≤≥≠$^_±+−%-]/g,
    '公式或符号',
    '检查运算符、上下标及 LaTeX 命令，程序未验证数学等价性。'
  )
  check(
    /\b(?:all|every|some|only|always|never|may|might|can|could|must|not|no|significantly|proves?|completely|guarantee[s]?|eliminate[s]?|alleviate[s]?|most|none)\b/gi,
    '结论用词',
    '请检查范围、否定和结论强度。'
  )
  if (tags.length) return ['需核实', tags.join('、'), tips.join(' '), true]
  return [
    '文字修改',
    '措辞调整',
    '删除「' +
      fmt(removed.trim()) +
      '」，加入「' +
      fmt(added.trim()) +
      '」。请核对术语和原意是否保持一致。',
    false
  ]
}
export function assemble(rows) {
  return rows
    .filter(r => !r.unmatched)
    .map(r => (r.state === 'old' ? r.old : r.state === 'edit' ? r.edit : r.now))
    .join('')
}
