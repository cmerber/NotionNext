import test from 'node:test'
import assert from 'node:assert/strict'
import prepare from '../paper-assets.cjs'
prepare()
const { compare, assemble, details, wordChanges } =
  await import('../../public/review/compare.mjs')
test('reassemble either source including TeX and whitespace', () => {
  const a = '\\section{Results}\nOur AUC was 0.91. We set $k=5$.\n\nEnd.\n'
  for (const b of [
    a,
    a.replace('0.91', '0.94'),
    a.replace('We', 'New text. We'),
    a.replace('We set $k=5$.', ''),
    a.split('\n').reverse().join('\n'),
    'Entirely rewritten.',
    ''
  ]) {
    const rows = compare(a, b)
    assert.equal(assemble(rows), b)
    rows.forEach(r => (r.state = 'old'))
    assert.equal(assemble(rows), a)
  }
})
test('one clear highlight attaches, ambiguous and unanchored annotations remain visible', () => {
  const a = 'This appears twice. Unique range for testing. This appears twice.'
  const rows = compare(a, a, [
    { anchor: 'This appears twice.' },
    { anchor: 'Unique range for testing.' },
    { anchor: '' }
  ])
  assert.equal(rows.filter(r => r.unmatched).length, 2)
  assert.equal(rows.find(r => r.old.startsWith('Unique')).notes.length, 1)
  assert.equal(assemble(rows), a)
})
test('a comment on unchanged text and an unrelated number change stay distinct', () => {
  const a = 'We set k to five. The result is 0.91.'
  const rows = compare(a, a.replace('0.91', '0.95'), [
    { anchor: 'We set k to five.' }
  ])
  assert.equal(details(rows[0])[0], '原句未改')
  assert.match(details(rows[1])[2], /0.91 → 0.95/)
  assert.equal(rows[1].notes.length, 0)
})
test('equations and Chinese changes', () => {
  assert.equal(details(compare('For $x < 1$.', 'For $x > 1$.')[0])[3], true)
  assert.deepEqual(
    wordChanges('全部', '部分')
      .filter(([k]) => k !== -1)
      .map(x => x[1])
      .join(''),
    '部分'
  )
})
test('TeX markers, title and abstract stay independent of preamble and section paragraph alignment', () => {
  const a = String.raw`\documentclass{article}
% \section{Not a heading}
\title[Short]{A {Robust} Model}
\author{Example}
\begin{document}
\begin{abstract}First sentence. Another sentence.\end{abstract}
\begin{IEEEkeywords}Learning, examples\end{IEEEkeywords}
\section{Introduction}\label{sec:intro}
This sentence
wraps. This is still the same paragraph.

Common text.

Final details.\par More discussion follows.
\section{Results}
Common text.
\subsection*{Additional data}
More data.
\end{document}`
  const b = a
    .replace('Robust', 'New')
    .replace('First sentence', 'A new result')
    .replace('Common text.', 'A new paragraph.\n\nCommon text.')
    .replace('Results}\nCommon text.', 'Results}\nDifferent findings.')
  const rows = compare(a, b, [{ anchor: 'This is still the same paragraph.' }])
  const content = rows.filter(r => !r.technical)
  assert.deepEqual(
    [...new Set(content.map(r => r.kind))],
    ['title', 'abstract', 'keywords', 'intro', 'results', 'section']
  )
  assert.equal(content[0].old.trim(), '\\title[Short]{A {Robust} Model}')
  assert.equal(content[1].old.trim(), 'First sentence. Another sentence.')
  const intro = content.filter(r => r.kind === 'intro')
  assert.equal(intro.length, 5)
  assert.equal(intro[0].notes.length, 1)
  assert.equal(intro[0].line, 9)
  assert.match(intro[0].old, /wraps. This is still/)
  assert.equal(intro[1].old, '')
  assert.equal(intro[2].paragraph, '原第 2 段 → 第 3 段')
  assert.equal(
    content.find(r => r.kind === 'results').old.trim(),
    'Common text.'
  )
  assert.equal(assemble(rows), b)
  assert.equal(assemble(rows.map(r => ({ ...r, state: 'old' }))), a)
})
test('plain title, abstract and numbered headings are navigable', () => {
  const a =
    'A New Approach\nAbstract: This is the abstract.\n1. Introduction\nFirst paragraph.\n\nNext paragraph.\n2 Methods\nBody.'
  const rows = compare(a, a.replace('First', 'Former'))
  assert.deepEqual(
    rows.filter(r => !r.technical).map(r => r.kind),
    ['title', 'abstract', 'intro', 'intro', 'methods']
  )
  assert.equal(assemble(rows), a.replace('First', 'Former'))
})
test('paragraph splitting and merging keep later sections paired', () => {
  const a =
    '\\section{Introduction}\nAlpha beta gamma delta. More words related here.\n\\section{Experiments}\nSome data.'
  const b = a
    .replace('. More', '.\n\nMore')
    .replace('Some data.', 'Updated data.')
  for (const [first, last] of [
    [a, b],
    [b, a]
  ]) {
    const result = compare(first, last)
    const intro = result.filter(r => r.kind === 'intro' && !r.technical)
    assert.equal(intro.length, 1)
    assert.match(intro[0].paragraph, /1–2/)
    assert.equal(result.at(-1).kind, 'experiments')
    assert.equal(assemble(result), last)
  }
})
