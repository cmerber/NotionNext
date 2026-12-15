// Keep the standalone reader self-hosted and outside the blog/analytics runtime.
const fs = require('node:fs')
const path = require('node:path')
module.exports = function prepareReader() {
  const dir = path.join(__dirname, '../public/review/vendor')
  fs.mkdirSync(dir, { recursive: true })
  const put = (name, value) => {
    const file = path.join(dir, name)
    if (fs.existsSync(file) && fs.readFileSync(file).equals(Buffer.from(value)))
      return
    fs.writeFileSync(file, value)
  }
  const pdf = path.dirname(require.resolve('pdfjs-dist/package.json'))
  for (const name of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
    put(name, fs.readFileSync(path.join(pdf, 'build', name)))
  }
  const zip = path.resolve(path.dirname(require.resolve('fflate')), '..')
  put('zip.mjs', fs.readFileSync(path.join(zip, 'esm/browser.js')))
  put(
    'diff.mjs',
    'const module={};\n' +
      fs.readFileSync(require.resolve('fast-diff'), 'utf8') +
      '\nexport default module.exports;\n'
  )
  for (const [name, base] of [
    ['pdf', pdf],
    ['zip', zip],
    ['diff', path.dirname(require.resolve('fast-diff'))]
  ]) {
    const license = fs
      .readdirSync(base)
      .find(file => /^license(\..*)?$/i.test(file))
    if (license)
      put(name + '-LICENSE.txt', fs.readFileSync(path.join(base, license)))
  }
}
if (require.main === module) module.exports()
