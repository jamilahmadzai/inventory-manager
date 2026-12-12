import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { readFile, stat } from 'node:fs/promises'
import { maxBytes } from '../src/archive.ts'
import { database } from './database.ts'
import { restoreCopy } from './restore.ts'

async function run() {
  const path = process.argv[2]
  if (!path || !process.stdin.isTTY || process.argv.length !== 3 || !path.endsWith('.imbackup')) {
    console.error('Use an interactive terminal and supply one .imbackup path.')
    process.exitCode = 1
    return
  }
  if ((await stat(path)).size > maxBytes) throw Error()
  const file = await readFile(path)
  const rl = createInterface({
    input: process.stdin,
    output: new Writable({
      write(_chunk, _encoding, done) {
        done()
      },
    }),
    terminal: true,
    historySize: 0,
  })
  const hidden = async (prompt: string) => {
    process.stderr.write(prompt + ' (hidden) ')
    const answer = await rl.question('')
    process.stderr.write('\n')
    return answer
  }
  let phrase, secret
  try {
    phrase = await hidden('Backup passphrase')
    secret = await hidden('New Admin password, 10–128 characters')
    if (secret !== (await hidden('Repeat new Admin password'))) throw Error()
  } finally {
    rl.close()
  }
  database()
  const copy = await restoreCopy(new Uint8Array(file), phrase, secret)
  console.log(
    'Verified isolated copy with %d products, %d photos and %d movements.',
    copy.products,
    copy.photos,
    copy.movements,
  )
  console.log('Only Admin can sign in. Reset and enable approved accounts individually.')
  console.log(
    'Open the isolated copy with npm --prefix "$PWD" --workspaces=false run recovered -- ' + copy.name,
  )
}
run().catch(() => {
  console.error(
    'Restore failed. Check the file, passphrase, new password and local PostgreSQL. The original database was not changed.',
  )
  process.exitCode = 1
})
