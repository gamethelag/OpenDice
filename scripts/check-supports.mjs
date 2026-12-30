// Checks every die shape, its borders and its print supports. Run with: npm run check:supports
// To check only some: npm run check:supports -- d10,d20/pyramid (or fonts, or cases)
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const self = fileURLToPath(import.meta.url)
const root = fileURLToPath(new URL('..', import.meta.url))

const VARIANTS = {
  'blank': { blank: true },
  'engraved': {},
  'engraved, no raft': { raft: false },
  'engraved, ball tips': { tipShape: 'ball' },
  'engraved, heavy solid fins': { fins: { perforated: false, thickness: 0.8, contactThickness: 0.3 } },
  'engraved, columns only': { fins: { enabled: false } },
  'raised numbers': { mode: 'emboss' },
  'number corners held': { numberCorners: true },
  'square-on, columns only': { square: true, fins: { enabled: false } },
  'square-on, ball tips': { square: true, tipShape: 'ball', numberCorners: true },
  'square-on, on a face, raised numbers': { square: true, stand: 'face', mode: 'emboss', numberCorners: true },
  'square-on, round all': { square: true, rounding: 'edges' },
  'raised number corners held': { mode: 'emboss', numberCorners: true },
  'engraved, line border': { border: { style: 'line' } },
  'engraved, raised gems': { border: { style: 'gems', mode: 'emboss' } },
  'engraved, vine border': { border: { style: 'vine' } },
  'on an edge': { stand: 'edge' },
  'on a face': { stand: 'face' },
  'round corners, line border': { rounding: 'corners', border: { style: 'line' } },
  'round all': { rounding: 'edges' },
}

async function load(out, file = 'Arimo-Regular.ttf') {
  const m = await import(pathToFileURL(join(out, 'supports-entry.js')))
  const buf = readFileSync(join(root, 'public/fonts', file))
  const font = { font: m.opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)) }
  return { m, font }
}

/** A few fonts, each on a die with plenty of numbers underneath */
async function checkFonts(out, files) {
  for (const file of files.split(',')) {
    const { m, font } = await load(out, file)
    const wrong = m.checkNumerals(font)
    if (wrong.length) process.exitCode = 1
    console.log(wrong.length ? `FAIL numerals, ${file}: ${wrong.join('; ')}` : `ok   numerals, ${file}`)
    for (const type of ['d8', 'd10', 'd20']) {
      const { problems, summary } = m.checkDie(type, null, font, { raft: true, tipShape: 'cone' })
      if (problems.length) process.exitCode = 1
      console.log(`${problems.length ? 'FAIL' : 'ok  '} ${type}, ${file}: ${summary}`)
      for (const p of [...new Set(problems)].slice(0, 6)) console.log(`       ${p}`)
    }
  }
}

/** One die shape, in a process of its own */
async function checkShape(out, type, id) {
  const { m, font } = await load(out)
  let failed = false
  const report = (what, { problems, summary }) => {
    if (problems.length) failed = true
    console.log(`${problems.length ? 'FAIL' : 'ok  '} ${type} ${id || m.DIE_SHAPES[type][0].id}, ${what}: ${summary}`)
    for (const p of [...new Set(problems)].slice(0, 6)) console.log(`       ${p}`)
  }
  for (const [name, { blank, raft = true, tipShape = 'cone', border, mode, fins, stand, rounding, numberCorners, square }] of Object.entries(VARIANTS)) {
    report(name, m.checkDie(type, id || null, blank ? null : font, { raft, tipShape, border, mode, fins, stand, rounding, numberCorners, square }))
  }
  report('all borders', m.checkBorders(type, id || null, font))
  process.exitCode = failed ? 1 : 0
}

/** The tray for one group of dice */
async function checkCase(out, index) {
  const { m } = await load(out)
  const group = m.caseGroups()[index]
  const { problems, summary } = m.checkCase(group)
  console.log(`${problems.length ? 'FAIL' : 'ok  '} ${group.lid ? 'case with a lid' : 'case'}, ${group.name}: ${summary}`)
  for (const p of problems.slice(0, 8)) console.log(`       ${p}`)
  process.exitCode = problems.length ? 1 : 0
}

async function checkAll(only) {
  const { build } = await import('vite')
  const out = mkdtempSync(join(root, 'node_modules', '.check-supports-'))
  let failures = 0
  try {
    await build({
      root, configFile: false, logLevel: 'error', publicDir: false,
      ssr: { noExternal: true },
      build: { ssr: join(root, 'scripts/supports-entry.js'), outDir: out, minify: false },
    })
    const { m, font } = await load(out)
    const problems = m.checkAllFaces(font)
    if (problems.length) failures++
    console.log(problems.length ? `FAIL editing all faces: ${problems.join('; ')}` : 'ok   editing all faces')

    const setProblems = m.checkSetBuilding()
    if (setProblems.length) failures++
    console.log(setProblems.length ? `FAIL building a set: ${setProblems.join('; ')}` : 'ok   building a set')
    const saveProblems = m.checkSavedSets(font)
    if (saveProblems.length) failures++
    console.log(saveProblems.length ? `FAIL saving sets: ${saveProblems.join('; ')}` : 'ok   saving sets')
    const removeProblems = m.checkRemovingColumns(font)
    if (removeProblems.length) failures++
    console.log(removeProblems.length ? `FAIL removing columns: ${removeProblems.join('; ')}` : 'ok   removing columns')
    const fileProblems = m.checkExportedFile()
    if (fileProblems.length) failures++
    console.log(fileProblems.length ? `FAIL exported file: ${fileProblems.join('; ')}` : 'ok   exported file')
    const blankProblems = m.checkInnerBlanks()
    if (blankProblems.length) failures++
    console.log(blankProblems.length ? `FAIL blanks: ${blankProblems.join('; ')}` : 'ok   blanks')
    const sizeProblems = m.checkMasterSizes()
    if (sizeProblems.length) failures++
    console.log(sizeProblems.length ? `FAIL master sizes: ${sizeProblems.join('; ')}` : 'ok   master sizes')
    const hingeProblems = m.checkHingeTests()
    if (hingeProblems.length) failures++
    console.log(hingeProblems.length ? `FAIL hinge test piece: ${hingeProblems.join('; ')}` : 'ok   hinge test piece')
    const jobs = Object.entries(m.DIE_SHAPES).flatMap(([type, shapes]) => shapes.map((s, i) => [type, i ? s.id : '', s.id]))
      .filter(([type, , name]) => !only || only.split(',').some(o => o === type || o === `${type}/${name}`))
      .sort((a, b) => (+b[0].slice(1) || 10) - (+a[0].slice(1) || 10)) // slowest first
    if (!only || only === 'fonts') {
      const files = m.BUNDLED_FONTS.map(f => f.file)
      for (let i = 0; i < files.length; i += 2) jobs.push(['--fonts', files.slice(i, i + 2).join()])
    }
    // 'cases' for all of them, or some by name: 'cases:Standard,Crystal'
    const named = only?.startsWith('cases:') ? only.slice('cases:'.length).split(',') : null
    if (!only || only === 'cases' || named) m.caseGroups().forEach((g, i) => { if (!named || named.includes(g.name)) jobs.push(['--case', String(i)]) })
    const next = async () => {
      for (let job; (job = jobs.shift());) {
        await new Promise(done => {
          const child = spawn(process.execPath, ['--max-semi-space-size=64', self, ...(job[0].startsWith('--') ? [job[0], out, job[1]] : ['--shape', out, job[0], job[1]])])
          let text = ''
          child.stdout.on('data', d => { text += d })
          child.stderr.on('data', d => { text += d })
          child.on('close', (code, signal) => { if (code || signal) { failures++; text += `       (${job.filter(Boolean).join(' ')} ended with ${code ?? signal})\n` } process.stdout.write(text); done() })
        })
      }
    }
    await Promise.all(Array.from({ length: Math.max(1, Math.min(8, availableParallelism() / 2 | 0)) }, next))
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
  console.log(failures ? `${failures} part(s) failed` : 'Everything passed')
  process.exitCode = failures ? 1 : 0
}

if (process.argv[2] === '--fonts') await checkFonts(...process.argv.slice(3))
else if (process.argv[2] === '--case') await checkCase(...process.argv.slice(3))
else if (process.argv[2] === '--shape') await checkShape(...process.argv.slice(3))
else await checkAll(process.argv[2])
