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
