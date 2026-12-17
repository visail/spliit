import fs from 'node:fs'
import tailwind from '@tailwindcss/postcss'
import { build } from 'esbuild'
import postcss from 'postcss'

await build({
  entryPoints: ['room/ui.jsx'],
  bundle: true,
  minify: true,
  jsx: 'automatic',
  outfile: 'build/app.js',
})
const from = 'src/app/globals.css'
const { css } = await postcss([tailwind()]).process(
  fs.readFileSync(from, 'utf8') + '\n@source "../../room/ui.jsx";',
  { from },
)
fs.writeFileSync('build/style.css', css + fs.readFileSync('room/style.css'))
