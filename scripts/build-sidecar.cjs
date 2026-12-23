const { spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const entrypoint = path.join(root, 'src', 'control4-sidecar.py')
const output = path.join(root, 'build', 'control4-sidecar')
const python = process.env.SIDECAR_PYTHON || 'python'

function run(args, options = {}) {
  const result = spawnSync(python, args, { cwd: root, encoding: 'utf8', ...options })
  if (result.error) throw new Error(`Could not run ${python}: ${result.error.message}`)
  if (result.status !== 0) {
    const detail = result.stderr?.trim()
    throw new Error(`${python} failed with status ${result.status}${detail ? `: ${detail}` : ''}`)
  }
  return result.stdout
}

function digest(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

try {
  if (!existsSync(entrypoint)) throw new Error(`Missing sidecar entrypoint: ${entrypoint}`)
  rmSync(output, { recursive: true, force: true })
  mkdirSync(output, { recursive: true })
  const info = JSON.parse(run(['-c', 'import json, platform, sys; from importlib.metadata import version; print(json.dumps({"machine": platform.machine(), "python": list(sys.version_info[:2]), "pyControl4": version("pyControl4"), "PyInstaller": version("PyInstaller")}))']))
  if (info.python[0] !== 3 || info.python[1] < 11) throw new Error('Python 3.11 or newer is required')
  const requirements = readFileSync(path.join(root, 'requirements-control4.txt'), 'utf8')
  for (const name of ['pyControl4', 'PyInstaller']) {
    const expected = requirements.match(new RegExp(`^${name}==([^\\s]+)$`, 'm'))
    if (!expected || info[name] !== expected[1]) throw new Error(`${name} ${expected?.[1] || '(pinned version)'} is required; found ${info[name]}`)
  }
  const machine = info.machine.toLowerCase()
  const pythonArch = { x86_64: 'x64', amd64: 'x64', arm64: 'arm64', aarch64: 'arm64' }[machine]
  if (!pythonArch || pythonArch !== process.arch) {
    throw new Error(`Python architecture ${machine} does not match Node architecture ${process.arch}`)
  }
  run([
    '-m', 'PyInstaller', '--noconfirm', '--clean', '--onedir', '--contents-directory', 'control4-runtime',
    '--name', 'control4-sidecar', '--collect-submodules', 'pyControl4',
    '--distpath', path.join(output, 'dist'),
    '--workpath', path.join(output, 'work'),
    '--specpath', output,
    entrypoint
  ], { stdio: 'inherit' })
  const executable = path.join(output, 'dist', 'control4-sidecar', `control4-sidecar${process.platform === 'win32' ? '.exe' : ''}`)
  const runtime = path.join(output, 'dist', 'control4-sidecar', 'control4-runtime', 'base_library.zip')
  if (!existsSync(executable)) throw new Error(`PyInstaller did not produce ${executable}`)
  if (!existsSync(runtime)) throw new Error(`PyInstaller did not produce ${runtime}`)
  writeFileSync(path.join(output, 'metadata.json'), JSON.stringify({
    platform: process.platform,
    arch: pythonArch,
    executable: digest(executable),
    runtime: digest(runtime),
    entrypoint: digest(entrypoint),
    requirements: digest(path.join(root, 'requirements-control4.txt'))
  }))
  console.log(`Built Control4 sidecar: ${executable}`)
} catch (error) {
  console.error(`Control4 sidecar build failed: ${error.message}`)
  process.exitCode = 1
}
