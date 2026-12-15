import { structure, displayText } from './structure.mjs'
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

function alignParts(left, right) {
  const rows = []
  let group = 0
  function section(a, b) {
    const g = b || a
    const name = a && b && a.name !== b.name ? a.name + ' → ' + b.name : g.name
    group++
    function pair(x, y) {
      const old = x.map(t => t.s).join(''),
        now = y.map(t => t.s).join('')
      const role = (y[0] || x[0]).role
      const changed = norm(old) !== norm(now)
      const tag = xs =>
        xs.length
          ? String(xs[0].number) + (xs.length > 1 ? '–' + xs.at(-1).number : '')
          : ''
      const original = tag(x),
        revision = tag(y)
      let paragraph =
        role === 'heading'
          ? '章节标题'
          : role === 'meta'
            ? '源码'
            : g.kind === 'title'
              ? '论文标题'
              : !x.length
                ? '新增第 ' + revision + ' 段'
                : !y.length
                  ? '删除第 ' + original + ' 段'
                  : original === revision
                    ? '第 ' + original + ' 段'
                    : '原第 ' + original + ' 段 → 第 ' + revision + ' 段'
      const technical =
        role === 'meta' ||
        (role === 'heading' &&
          !changed &&
          (a?.blocks.length > 1 || b?.blocks.length > 1))
      rows.push({
        old,
        now,
        line: x[0]?.line,
        newLine: y[0]?.line,
        section: name,
        kind: g.kind,
        group,
        paragraph,
        role,
        technical,
        depth: g.depth,
        changed,
        notes: []
      })
    }
    const A = a?.blocks || [],
      B = b?.blocks || []
    const heads = blocks => blocks.filter(bl => bl.role === 'heading')
    if (heads(A).length || heads(B).length) pair(heads(A), heads(B))
    const body = blocks => blocks.filter(bl => bl.role !== 'heading')
    const values = parts => parts.map(t => words(displayText(t.s)))
    function gap(X, Y) {
      const L = values(X),
        R = values(Y)
      let i = 0,
        j = 0
      while (i < X.length || j < Y.length) {
        if (i === X.length) {
          pair([], [Y[j++]])
          continue
        }
        if (j === Y.length) {
          pair([X[i++]], [])
          continue
        }
        const one = similarity(L[i], R[j])
        const expand = (s, t) => (t ? new Set([...s, ...t]) : new Set())
        const merge = similarity(expand(L[i], L[i + 1]), R[j])
        const split = similarity(L[i], expand(R[j], R[j + 1]))
        if (
          merge >
          Math.max(
            one + 0.11,
            0.65,
            split,
            similarity(L[i + 1] || new Set(), R[j]) + 0.1
          )
        ) {
          pair(X.slice(i, i + 2), [Y[j++]])
          i += 2
          continue
        }
        if (
          split >
          Math.max(
            one + 0.11,
            0.65,
            merge,
            similarity(L[i], R[j + 1] || new Set()) + 0.1
          )
        ) {
          pair([X[i++]], Y.slice(j, j + 2))
          j += 2
          continue
        }
        let x = i,
          y = j,
          best = Math.max(0.36, one)
        for (let p = i; p < Math.min(i + 6, X.length); p++)
          for (let q = j; q < Math.min(j + 6, Y.length); q++) {
            const score = similarity(L[p], R[q]) - 0.075 * (p - i + q - j)
            if (score > best) {
              x = p
              y = q
              best = score
            }
          }
        while (i < x || j < y)
          pair(i < x ? [X[i++]] : [], j < y ? [Y[j++]] : [])
        pair([X[i++]], [Y[j++]])
      }
    }
    align(
      body(A),
      body(B),
      bl => norm(bl.s),
      (x, y) => pair([x], [y]),
      gap
    )
  }
  function sectionGap(a, b) {
    let i = 0,
      j = 0
    while (i < a.length || j < b.length) {
      const x = a[i],
        y = b[j]
      if (!x) {
        section(null, b[j++])
        continue
      }
      if (!y) {
        section(a[i++], null)
        continue
      }
      const compatible =
        x.depth === y.depth &&
        x.parent === y.parent &&
        (x.key === y.key ||
          ((x.kind === 'section' || y.kind === 'section') &&
            ![x.kind, y.kind].some(k =>
              ['meta', 'title', 'keywords', 'abstract', 'body'].includes(k)
            ) &&
            (similarity(words(x.name), words(y.name)) > 0.4 ||
              similarity(
                words(x.blocks[1]?.s || ''),
                words(y.blocks[1]?.s || '')
              ) > 0.45)))
      if (compatible) section(a[i++], b[j++])
      else if (b.slice(j + 1).some(t => t.key === x.key)) section(null, b[j++])
      else section(a[i++], null)
    }
  }
  align(left, right, g => [g.depth, g.parent, g.key].join('|'), section, sectionGap)
  return rows
}
function align(left, right, key, match, gap) {
  let a = [],
    b = [],
    i = 0,
    j = 0
  for (const [op, tokens] of sequence(left, right, key)) {
    if (op === 0) {
      gap(a, b)
      a = []
      b = []
      for (let n = 0; n < tokens.length; n++) match(left[i++], right[j++])
    } else if (op < 0) {
      a = tokens
      i += tokens.length
    } else {
      b = tokens
      j += tokens.length
    }
  }
  gap(a, b)
}
export function compare(old, now, notes = []) {
  if (old.length + now.length > 1400000)
    throw Error('稿件过长，请按章节对比（两稿合计不超过 140 万字符）。')
  const a = structure(old),
    b = structure(now)
  function fallback(source, other) {
    const blocks = other ? [{ s: source, line: 1 }] : split(source)
    if (!source) return []
    return [
      {
        kind: 'body',
        name: '正文',
        key: 'body',
        depth: 0,
        blocks: blocks.map((bl, i) => ({ ...bl, role: 'text', number: i + 1 }))
      }
    ]
  }
  const rows = alignParts(a || fallback(old, b), b || fallback(now, a))
  if (!a && !b)
    rows.forEach((r, i) => {
      r.paragraph = '第 ' + (i + 1) + ' 句'
    })
  const targets = rows.map(r => readable(r.technical ? '' : displayText(r.old)))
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
        if (score === 1 && s.indexOf(text) !== s.lastIndexOf(text)) second = 1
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
      '此处没有实质文字变化。请查看相邻段落，确认是否在其他位置回应了意见。',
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
