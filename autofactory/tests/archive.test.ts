import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'

const rootDir = path.resolve(process.cwd(), '..')
const pkgPath = path.join(rootDir, 'package.json')

describe('workspace cutover and archive notes', () => {
  it('root factory scripts point at autofactory', () => {
    if (!fs.existsSync(pkgPath)) return
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
      scripts?: Record<string, string>
    }
    const scripts = pkg.scripts ?? {}
    expect(scripts.factory).toContain('autofactory')
    expect(scripts['factory:verify']).toContain('autofactory')
    expect(scripts['factory:serve']).toContain('autofactory')
    expect(scripts['factory:dev']).toContain('autofactory')
  })

  it('marks factory2 and factory-archive as reference only', () => {
    const factory2Readme = path.join(rootDir, 'factory2', 'README.md')
    const archiveReadme = path.join(rootDir, 'factory-archive', 'README.md')
    if (fs.existsSync(factory2Readme)) {
      expect(fs.readFileSync(factory2Readme, 'utf8')).toContain('Reference only')
    }
    if (fs.existsSync(archiveReadme)) {
      expect(fs.readFileSync(archiveReadme, 'utf8')).toContain('Reference only')
    }
  })

  it('autofactory README documents hardening and archive', () => {
    const readme = fs.readFileSync(path.join(process.cwd(), 'README.md'), 'utf8')
    expect(readme).toContain('preflight')
    expect(readme).toContain('cleanup')
    expect(readme).toContain('reference only')
  })
})
