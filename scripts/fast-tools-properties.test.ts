import {afterEach, beforeEach, expect, spyOn, test} from 'bun:test'
import * as fs from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname, join, relative} from 'node:path'
import {combinedEditDiff, fastEdit, fastPatch, planPatch} from './fast-tools-extension'

let cwd: string
beforeEach(() => {
 cwd = fs.mkdtempSync(join(tmpdir(), 'tia-properties-'))
})
afterEach(() => {
 fs.rmSync(cwd, {recursive: true, force: true})
})

type Random = (max: number) => number
type Change = {start: number; remove: number; insert: string[]}
type FileCase = {name: string; before: string; lines: string[]; changes: Change[]; numbered: string; preserved: string}

function seeded(seed: number): Random {
 let state = seed >>> 0
 return max => {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0
  return Math.floor((state / 0x100000000) * max)
 }
}

function snapshot(root: string) {
 const entries: Record<string, string> = {}
 const visit = (dir: string) => {
  for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
   const path = join(dir, entry.name)
   if (entry.isDirectory()) {
    entries[relative(root, path) + '/'] = 'directory'
    visit(path)
   } else entries[relative(root, path)] = `${(fs.statSync(path).mode & 0o777).toString(8)} ${fs.readFileSync(path).toString('hex')}`
  }
 }
 visit(root)
 return entries
}

const put = (root: string, name: string, content: string | Buffer, mode?: number) => {
 fs.mkdirSync(dirname(join(root, name)), {recursive: true})
 fs.writeFileSync(join(root, name), content)
 if (mode !== undefined) fs.chmodSync(join(root, name), mode)
}
const bytes = (name: string) => fs.readFileSync(join(cwd, name))
const tokens = ['alpha', 'beta', '', '  indented', '\ttabbed', 'trailing  ', 'café 😄', '“quoted” — dash', '-- header', '++ header', '@@ marker', '*** star']

function fileCase(random: Random, name: string, finalNewline: boolean): FileCase {
 const eol = random(4) === 0 ? '\r\n' : '\n'
 const bom = random(6) === 0 ? '\ufeff' : ''
 const lines = Array.from({length: random(40)}, (_, index) => (random(4) === 0 ? tokens[random(tokens.length)] : `line ${index} ${tokens[random(tokens.length)]}`))
 const changes: Change[] = []
 for (let position = random(8); position <= lines.length && changes.length < 3; position += 7 + random(8)) {
  const remove = random(Math.min(3, lines.length - position) + 1)
  const insert = Array.from({length: random(3)}, () => `new ${tokens[random(tokens.length)]}`)
  if (remove === 0 && insert.length === 0) continue
  changes.push({start: position, remove, insert})
  position += remove
 }
 const after = [...lines]
 for (let index = changes.length - 1; index >= 0; index -= 1) after.splice(changes[index].start, changes[index].remove, ...changes[index].insert)
 const newline = lines.length > 1 || (lines.length === 1 && finalNewline) ? eol : '\n'
 const text = (records: string[], terminated: boolean) => (records.length ? bom + records.join(newline) + (terminated ? newline : '') : '')
 return {name, before: text(lines, finalNewline), lines, changes, numbered: text(after, true), preserved: text(after, finalNewline || lines.length === 0)}
}

function hunks(file: FileCase, context: number, numbered: boolean) {
 const output: string[] = []
 let delta = 0
 for (const change of file.changes) {
  const leading = file.lines.slice(Math.max(0, change.start - context), change.start)
  const trailing = file.lines.slice(change.start + change.remove, change.start + change.remove + context)
  const oldCount = leading.length + change.remove + trailing.length
  const newCount = leading.length + change.insert.length + trailing.length
  const first = change.start - leading.length
  if (numbered) output.push(`@@ -${oldCount ? first + 1 : first},${oldCount} +${newCount ? first + delta + 1 : first + delta},${newCount} @@`)
  else output.push('@@')
  output.push(...leading.map(line => ' ' + line), ...file.lines.slice(change.start, change.start + change.remove).map(line => '-' + line), ...change.insert.map(line => '+' + line), ...trailing.map(line => ' ' + line))
  delta += change.insert.length - change.remove
 }
 return output
}

function treeCase(random: Random, numbered: boolean) {
 const files = ['alpha.txt', 'sub/beta.txt', 'gamma.txt'].map(name => fileCase(random, name, numbered || random(3) > 0))
 const changed = files.filter(file => file.changes.length > 0 && random(4) > 0)
 const context = numbered ? random(4) : 1 + random(3)
 const sections = changed.flatMap(file => (numbered ? [`--- a/${file.name}`, `+++ b/${file.name}`, ...hunks(file, context, true)] : [`*** Update File: ${file.name}`, ...hunks(file, context, false)]))
 const patch = numbered ? sections.join('\n') + '\n' : ['*** Begin Patch', ...sections, '*** End Patch'].join('\n')
 return {files, changed, patch}
}

async function plan(patch: string) {
 return planPatch(
  cwd,
  patch,
  async path => fs.readFileSync(path, 'utf8'),
  async path => fs.existsSync(path)
 )
}

test('numbered patches reproduce an independent edit script byte for byte over 400 seeded trees', async () => {
 const random = seeded(0x51ced)
 for (let iteration = 0; iteration < 400; iteration += 1) {
  const root = join(cwd, String(iteration))
  const {files, changed, patch} = treeCase(random, true)
  for (const file of files) put(root, file.name, file.before, file.name === 'gamma.txt' ? 0o751 : 0o644)
  if (changed.length === 0) continue
  const expected = snapshot(root)
  for (const file of changed) expected[file.name] = `${file.name === 'gamma.txt' ? '751' : '644'} ${Buffer.from(file.numbered).toString('hex')}`
  try {
   await fastPatch(root, patch)
  } catch (error) {
   throw new Error(`Numbered case ${iteration}:\n${patch}`, {cause: error})
  }
  expect(snapshot(root)).toEqual(expected)
 }
})

test('unnumbered patches either reproduce the edit script or refuse without touching the tree', async () => {
 const random = seeded(0xa11ce)
 let applied = 0
 let attempted = 0
 for (let iteration = 0; iteration < 400; iteration += 1) {
  const root = join(cwd, String(iteration))
  const {files, changed, patch} = treeCase(random, false)
  for (const file of files) put(root, file.name, file.before)
  if (changed.length === 0) continue
  attempted += 1
  const before = snapshot(root)
  const expected = {...before}
  for (const file of changed) expected[file.name] = `644 ${Buffer.from(file.preserved).toString('hex')}`
  let failure: unknown
  await fastPatch(root, patch).catch(error => {
   failure = error
  })
  if (failure === undefined) {
   applied += 1
   expect(snapshot(root), `Unnumbered case ${iteration}:\n${patch}`).toEqual(expected)
  } else expect(snapshot(root), `Refused case ${iteration}: ${String(failure)}\n${patch}`).toEqual(before)
 }
 expect(attempted).toBeGreaterThan(300)
 expect(applied / attempted).toBeGreaterThan(0.75)
})

test('the planned result is exactly what reaches the disk, and corrupted patches never apply partially', async () => {
 const random = seeded(0xbadc0de)
 let applied = 0
 let refused = 0
 for (let iteration = 0; iteration < 500; iteration += 1) {
  const root = join(cwd, String(iteration))
  const {files, patch} = treeCase(random, iteration % 2 === 0)
  for (const file of files) put(root, file.name, file.before)
  const lines = patch.split('\n')
  for (let mutation = random(3); mutation > 0 && lines.length > 2; mutation -= 1) {
   const at = random(lines.length)
   const kind = random(6)
   if (kind === 0) lines.splice(at, 1)
   else if (kind === 1) lines.splice(at, 0, lines[random(lines.length)])
   else if (kind === 2 && at + 1 < lines.length) [lines[at], lines[at + 1]] = [lines[at + 1], lines[at]]
   else if (kind === 3) lines[at] = lines[at].replace(/\d+/, digits => String(Number(digits) + random(5) - 2))
   else if (kind === 4) lines[at] = '-+ '[random(3)] + lines[at].slice(1)
   else lines.length = Math.max(2, at)
  }
  const mutated = lines.join('\n')
  const before = snapshot(root)
  const previousCwd = cwd
  cwd = root
  let planned: Awaited<ReturnType<typeof plan>> | undefined
  try {
   planned = await plan(mutated)
  } catch {
   planned = undefined
  } finally {
   cwd = previousCwd
  }
  let failure: unknown
  await fastPatch(root, mutated).catch(error => {
   failure = error
  })
  if (failure !== undefined || planned === undefined) {
   refused += 1
   expect(failure, `Planning refused but the patch applied, case ${iteration}:\n${mutated}`).toBeDefined()
   expect(snapshot(root), `Refused case ${iteration}: ${String(failure)}\n${mutated}`).toEqual(before)
   continue
  }
  applied += 1
  const expected = {...before}
  for (const file of planned) {
   const name = relative(root, file.absolutePath)
   if (file.after === null) delete expected[name]
   else expected[name] = `644 ${Buffer.from(file.after).toString('hex')}`
  }
  expect(snapshot(root), `Applied case ${iteration}:\n${mutated}`).toEqual(expected)
 }
 expect(applied).toBeGreaterThan(50)
 expect(refused).toBeGreaterThan(50)
})

for (const fault of ['rename', 'write'] as const) {
 test(`a ${fault} failure at every position of a mixed multi-file patch restores the whole tree`, async () => {
  const random = seeded(fault === 'rename' ? 0xfa11 : 0xfa12)
  let rolledBack = 0
  for (let iteration = 0; iteration < 25; iteration += 1) {
   const names = ['one.txt', 'two.sh', 'deep/three.txt', 'four.txt', 'five.txt']
   const operations: string[] = []
   const final: Record<string, string | null> = {}
   for (const name of names) {
    const kind = random(4)
    if (kind === 0) {
     operations.push(`*** Update File: ${name}`, '@@', `-old ${name}`, `+new ${name} ${iteration}`)
     final[name] = `keep\nnew ${name} ${iteration}\nend\n`
    } else if (kind === 1) {
     operations.push(`*** Delete File: ${name}`)
     final[name] = null
    } else if (kind === 2) {
     operations.push(`*** Update File: ${name}`, `*** Move to: moved/${iteration}/${name}`, '@@', `-old ${name}`, `+moved ${name}`)
     final[name] = null
     final[`moved/${iteration}/${name}`] = `keep\nmoved ${name}\nend\n`
    }
   }
   operations.push('*** Add File: created/nested/new.txt', '+created')
   final['created/nested/new.txt'] = 'created\n'
   const patch = ['*** Begin Patch', ...operations, '*** End Patch'].join('\n')
   for (let position = 1; ; position += 1) {
    const root = join(cwd, `${iteration}-${position}`)
    for (const name of names) put(root, name, `keep\nold ${name}\nend\n`, name.endsWith('.sh') ? 0o755 : 0o640)
    const before = snapshot(root)
    let calls = 0
    const original = fault === 'rename' ? fs.renameSync : fs.writeSync
    const spy = spyOn(fs, fault === 'rename' ? 'renameSync' : 'writeSync').mockImplementation((...args: any[]) => {
     calls += 1
     if (calls !== position) return Reflect.apply(original, fs, args)
     if (fault === 'write') Reflect.apply(original, fs, [args[0], args[1], args[2], 1])
     throw new Error(`injected ${fault} failure`)
    })
    let failure: unknown
    try {
     await fastPatch(root, patch).catch(error => {
      failure = error
     })
    } finally {
     spy.mockRestore()
    }
    if (failure === undefined) {
     expect(calls).toBeLessThan(position)
     const after = snapshot(root)
     for (const [name, content] of Object.entries(final)) {
      if (content === null) expect(after[name]).toBeUndefined()
      else expect(after[name]?.split(' ')[1]).toBe(Buffer.from(content).toString('hex'))
     }
     if (final['two.sh'] === null && final[`moved/${iteration}/two.sh`]) expect(after[`moved/${iteration}/two.sh`].startsWith('755 ')).toBe(true)
     break
    }
    rolledBack += 1
    expect(String(failure)).toContain(`injected ${fault} failure`)
    expect(snapshot(root), `Case ${iteration}, ${fault} ${position}:\n${patch}`).toEqual(before)
   }
  }
  expect(rolledBack).toBeGreaterThan(40)
 })
}

test('a byte order mark survives patches and multi-edits, including changes to the first line', async () => {
 const bom = Buffer.from([0xef, 0xbb, 0xbf])
 const withBom = (text: string) => Buffer.concat([bom, Buffer.from(text)])
 put(cwd, 'first.txt', withBom('old\r\nkeep\r\n'))
 put(cwd, 'later.txt', withBom('keep\nold\n'))
 put(cwd, 'numbered.txt', withBom('old\nkeep\n'))
 put(cwd, 'multi.txt', withBom('old\ntwo\n'))
 await fastPatch(cwd, '*** Begin Patch\n*** Update File: first.txt\n@@\n-old\n+new\n*** Update File: later.txt\n@@\n-old\n+new\n*** End Patch')
 await fastPatch(cwd, '--- a/numbered.txt\n+++ b/numbered.txt\n@@ -1 +1 @@\n-old\n+new\n')
 await fastEdit(cwd, [
  {path: 'multi.txt', oldText: 'old', newText: 'new'},
  {path: 'multi.txt', oldText: 'two', newText: 'TWO'}
 ])
 expect(bytes('first.txt')).toEqual(withBom('new\r\nkeep\r\n'))
 expect(bytes('later.txt')).toEqual(withBom('keep\nnew\n'))
 expect(bytes('numbered.txt')).toEqual(withBom('new\nkeep\n'))
 expect(bytes('multi.txt')).toEqual(withBom('new\nTWO\n'))
})

test('files that are not valid UTF-8 are refused by patch and multi-edit instead of being re-encoded', async () => {
 const latin1 = Buffer.concat([Buffer.from('caf'), Buffer.from([0xe9]), Buffer.from('\nold\ntwo\n')])
 for (const name of ['patch.txt', 'multi.txt', 'single.txt']) put(cwd, name, latin1)
 await expect(fastPatch(cwd, '*** Begin Patch\n*** Update File: patch.txt\n@@\n-old\n+new\n*** End Patch')).rejects.toThrow(/not valid UTF-8/)
 await expect(
  fastEdit(cwd, [
   {path: 'multi.txt', oldText: 'old', newText: 'new'},
   {path: 'multi.txt', oldText: 'two', newText: 'TWO'}
  ])
 ).rejects.toThrow(/not valid UTF-8/)
 expect(bytes('patch.txt')).toEqual(latin1)
 expect(bytes('multi.txt')).toEqual(latin1)
 await fastEdit(cwd, [{path: 'single.txt', oldText: 'old', newText: 'new'}])
 expect(bytes('single.txt')).toEqual(Buffer.concat([Buffer.from('caf'), Buffer.from([0xe9]), Buffer.from('\nnew\ntwo\n')]))
 put(cwd, 'valid.txt', 'café 😄\nold\n')
 await fastPatch(cwd, '*** Begin Patch\n*** Update File: valid.txt\n@@\n-old\n+new\n*** End Patch')
 expect(bytes('valid.txt').toString()).toBe('café 😄\nnew\n')
})

function referenceDiff(before: string | null, after: string | null) {
 const split = (text: string | null) => {
  if (!text) return []
  const lines = text.split('\n')
  if (text.endsWith('\n')) lines.pop()
  return lines
 }
 const left = split(before)
 const right = split(after)
 let prefix = 0
 while (prefix < left.length && prefix < right.length && left[prefix] === right[prefix]) prefix += 1
 let suffix = 0
 while (suffix < left.length - prefix && suffix < right.length - prefix && left[left.length - 1 - suffix] === right[right.length - 1 - suffix]) suffix += 1
 const width = String(Math.max(left.length, right.length, 1)).length
 const row = (marker: string, index: number, line: string) => `${marker}${String(index + 1).padStart(width)} ${line}`
 const gap = ` ${''.padStart(width)} ...`
 const start = Math.max(0, prefix - 4)
 const end = Math.min(right.length, right.length - suffix + 4)
 const rows = start > 0 ? [gap] : []
 for (let i = start; i < prefix; i += 1) rows.push(row(' ', i, left[i]))
 for (let i = prefix; i < left.length - suffix; i += 1) rows.push(row('-', i, left[i]))
 for (let i = prefix; i < right.length - suffix; i += 1) rows.push(row('+', i, right[i]))
 for (let i = right.length - suffix; i < end; i += 1) rows.push(row(' ', i, right[i]))
 if (end < right.length || Math.min(left.length, left.length - suffix + 4) < left.length) rows.push(gap)
 return rows.join('\n')
}

test('hinted single-edit diffs keep an empty first line as context and compare empty changed lines', () => {
 const base = {path: 'file.txt', absolutePath: '/file.txt', editCount: 1}
 for (const [before, after, diffHint] of [
  ['\nold\n', '\nnew\n', {beforeStart: 1, beforeEnd: 5, afterStart: 1, afterEnd: 5}],
  ['\n\nold\nend\n', '\n\nnew\nend\n', {beforeStart: 2, beforeEnd: 6, afterStart: 2, afterEnd: 6}],
  ['\nkeep\n', 'first\n\nkeep\n', {beforeStart: 0, beforeEnd: 1, afterStart: 0, afterEnd: 7}],
  ['a\nold\n', 'a\nnew\n', {beforeStart: 2, beforeEnd: 6, afterStart: 2, afterEnd: 6}]
 ] as const)
  expect(combinedEditDiff([{...base, before, after, diffHint}])).toBe(referenceDiff(before, after))
})

test('edit diffs match a line-by-line reference for every short text pair and at comparison block edges', () => {
 const base = {path: 'file.txt', absolutePath: '/file.txt', editCount: 1}
 const texts = ['']
 for (let length = 1, level = ['']; length <= 5; length += 1) {
  level = level.flatMap(text => ['a', 'b', '\n'].map(char => text + char))
  texts.push(...level)
 }
 let mismatch: string | undefined
 for (const before of [null, ...texts]) {
  for (const after of [null, ...texts]) {
   if (before === null && after === null) continue
   if (combinedEditDiff([{...base, before, after}]) !== referenceDiff(before, after)) mismatch ??= JSON.stringify({before, after})
  }
 }
 expect(mismatch).toBeUndefined()

 for (const size of [63, 64, 65, 4095, 4096, 4097, 8192, 8193]) {
  for (const where of [0, 1, 63, 64, 65, 4095, 4096, 4097, size - 1].filter(index => index < size)) {
   for (const unit of ['x', 'xy\n', 'é😄\n']) {
    const before = unit.repeat(size)
    const after = before.slice(0, where) + 'Q' + before.slice(where + 1)
    for (const [left, right] of [
     [before, after],
     [after, before],
     [before + 'tail', after],
     [before, 'head\n' + after]
    ]) {
     if (combinedEditDiff([{...base, before: left, after: right}]) !== referenceDiff(left, right)) mismatch ??= JSON.stringify({size, where, unit})
    }
   }
  }
 }
 expect(mismatch).toBeUndefined()
})
