import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

// Package the notices with the web client, including the native wrappers.
export function notices() {
  return {
    name: 'jianxin-licenses',
    apply: 'build',
    generateBundle() {
      const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8'))
      const texts = [readFileSync('LICENSE', 'utf8')]
      for (const [dir, pkg] of Object.entries(packages)) {
        if (!dir || pkg.dev || pkg.optional) continue
        const license = readdirSync(dir).find((name) =>
          /^licen[cs]e([.-](mit\.)?(md|txt))?$/i.test(name),
        )
        if (!license) throw Error('Missing license for ' + dir)
        texts.push(
          dir.split('node_modules/').at(-1) +
            ' ' +
            pkg.version +
            '\n' +
            readFileSync(join(dir, license), 'utf8'),
        )
      }
      this.emitFile({ type: 'asset', fileName: 'licenses.txt', source: texts.join('\n\n') })
    },
  }
}
