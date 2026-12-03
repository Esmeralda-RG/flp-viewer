import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtemp, readdir, rm, stat, utimes } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Cada caso carga una instancia aislada del módulo apuntando tmpdir() a un
// directorio propio, para no interferir con el caché real ni entre pruebas.
async function loadModule(isolatedTmp: string, maxEntries?: number) {
  vi.resetModules()
  vi.doMock('node:os', async (importOriginal) => {
    const actual = await importOriginal<typeof import('node:os')>()
    return { ...actual, tmpdir: () => isolatedTmp }
  })
  if (maxEntries !== undefined) vi.stubEnv('RACKET_CACHE_MAX', String(maxEntries))
  return import('../run-cache')
}

async function waitFor(predicate: () => Promise<boolean>, timeout = 1000): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    if (await predicate()) return
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  throw new Error('waitFor timed out')
}

describe('run-cache', () => {
  let tmp: string

  beforeEach(async () => {
    tmp = await mkdtemp(join(tmpdir(), 'run-cache-test-'))
  })

  afterEach(async () => {
    vi.unstubAllEnvs()
    vi.doUnmock('node:os')
    vi.resetModules()
    await rm(tmp, { recursive: true, force: true })
  })

  it('cacheKey is deterministic and independent of file order', async () => {
    const { cacheKey } = await loadModule(tmp)
    const a = cacheKey([{ name: 'b', content: '2' }, { name: 'a', content: '1' }], ['r'])
    const b = cacheKey([{ name: 'a', content: '1' }, { name: 'b', content: '2' }], ['r'])
    expect(a).toBe(b)
  })

  it.each([
    ['distinct content', [{ name: 'a', content: 'changed' }], ['r']] as const,
    ['distinct runtime', [{ name: 'a', content: '1' }], ['other']] as const,
  ])('cacheKey differs with %s', async (_label, files, runtime) => {
    const { cacheKey } = await loadModule(tmp)
    const base = cacheKey([{ name: 'a', content: '1' }], ['r'])
    expect(cacheKey([...files], [...runtime])).not.toBe(base)
  })

  it('seenBefore returns false the first time and true afterwards', async () => {
    const { seenBefore } = await loadModule(tmp)
    expect(seenBefore('k')).toBe(false)
    expect(seenBefore('k')).toBe(true)
  })

  it('seenBefore evicts the oldest key past the in-memory limit', async () => {
    const { seenBefore } = await loadModule(tmp)
    for (let i = 0; i < 1000; i++) seenBefore(`k${i}`)
    seenBefore('overflow')
    expect(seenBefore('k0')).toBe(false)
  })

  it('createBuildDir creates a build directory under the cache root', async () => {
    const { createBuildDir, CACHE_ROOT } = await loadModule(tmp)
    const dir = await createBuildDir()
    expect(dir.startsWith(join(CACHE_ROOT, 'build-'))).toBe(true)
    await expect(stat(dir)).resolves.toBeDefined()
  })

  it('getCachedDir returns null when the key is not cached', async () => {
    const { getCachedDir } = await loadModule(tmp)
    expect(await getCachedDir('missing')).toBeNull()
  })

  it('storeBuildDir promotes a build dir that getCachedDir can then find', async () => {
    const { createBuildDir, storeBuildDir, getCachedDir, CACHE_ROOT } = await loadModule(tmp)
    const build = await createBuildDir()
    const dest = join(CACHE_ROOT, 'key1')
    expect(await storeBuildDir('key1', build)).toBe(dest)
    expect(await getCachedDir('key1')).toBe(dest)
  })

  it('storeBuildDir returns null when the build dir cannot be promoted', async () => {
    const { storeBuildDir } = await loadModule(tmp)
    expect(await storeBuildDir('key2', join(tmp, 'does-not-exist'))).toBeNull()
  })

  it('prunes the oldest entries beyond RACKET_CACHE_MAX', async () => {
    const { createBuildDir, storeBuildDir, CACHE_ROOT } = await loadModule(tmp, 1)
    const old = await storeBuildDir('old', await createBuildDir())
    await utimes(old as string, new Date(0), new Date(0))
    await storeBuildDir('new', await createBuildDir())
    await waitFor(async () => {
      const names = (await readdir(CACHE_ROOT)).filter((n) => !n.startsWith('build-'))
      return names.includes('new') && !names.includes('old')
    })
    const names = (await readdir(CACHE_ROOT)).filter((n) => !n.startsWith('build-'))
    expect(names).toContain('new')
    expect(names).not.toContain('old')
  })
})
