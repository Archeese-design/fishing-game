import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const base = 'dist'
const html = await readFile(resolve(base, 'index.html'), 'utf8')
// Только локальные пути: внешние теги вроде figma-capture инлайнить нельзя.
const script = html.match(/<script\b[^>]*\bsrc="(\.\/[^"]+)"[^>]*><\/script>/)
const style = html.match(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="(\.\/[^"]+)"[^>]*>/)
if (!script || !style) throw new Error('Vite generated no script or stylesheet')

const [javascript, css, license] = await Promise.all([
  readFile(resolve(base, script[1]), 'utf8'),
  readFile(resolve(base, style[1]), 'utf8'),
  readFile('PHASER-LICENSE.md', 'utf8'),
])
const safeScript = javascript.replace(/<\/script/gi, '<\\/script')
const offline = html.replace(script[0], '').replace(style[0], () => '<style>' + css + '</style>')
  .replace('<!doctype html>', () => '<!doctype html>\n<!-- Phaser\n' + license + '\n-->')
  .replace('</body>', () => '<script type="module">' + safeScript + '</script>\n</body>')
const output = process.argv[2] ?? resolve(base, 'fishing-game.html')
await writeFile(output, offline)
process.stdout.write('Offline game → ' + output + '\n')