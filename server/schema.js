/** Build the server's JSON schema directly from the public data contract. */
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createGenerator } from 'ts-json-schema-generator'
import { createJiti } from 'jiti'

const temp = await mkdtemp(join(tmpdir(), 'campus-schema-'))
try {
  const jiti = createJiti(import.meta.url)
  const { iconRegistry } = jiti('../src/components/ui/icon-names.ts')
  const read = (file) => readFile(new URL('../src/api/' + file, import.meta.url), 'utf8')
  const types = (await read('types.ts')).replace(/import type \{ IconName \} from .*\n/, 'type IconName = ' + Object.keys(iconRegistry).map((key) => JSON.stringify(key)).join('|') + '\n')
  const content = (await read('content.ts')).replace(/^import type [\s\S]*?from '.\/types'/, '')
  const path = join(temp, 'contract.ts')
  await writeFile(path, types + '\n' + content)
  const schema = createGenerator({ path, type: 'PublicContent', skipTypeCheck: true, jsDoc: 'none' }).createSchema('PublicContent')
  await writeFile(new URL('./content.schema.json', import.meta.url), JSON.stringify(schema) + '\n')
} finally {
  await rm(temp, { recursive: true, force: true })
}
