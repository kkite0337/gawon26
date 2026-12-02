import { spawn } from 'node:child_process'
import { watch } from 'chokidar'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const once = process.argv.includes('--once')
const debounceMs = 1500

let timer = null
let running = false
let queued = false

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: root,
      stdio: 'inherit',
      shell: true,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: process.env.GIT_AUTHOR_NAME || 'kkite0337',
        GIT_AUTHOR_EMAIL:
          process.env.GIT_AUTHOR_EMAIL ||
          '258738579+kkite0337@users.noreply.github.com',
        GIT_COMMITTER_NAME: process.env.GIT_COMMITTER_NAME || 'kkite0337',
        GIT_COMMITTER_EMAIL:
          process.env.GIT_COMMITTER_EMAIL ||
          '258738579+kkite0337@users.noreply.github.com',
      },
    })
    child.on('exit', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`${command} ${args.join(' ')} failed (${code})`))
    })
  })
}

async function syncOnce(reason) {
  if (running) {
    queued = true
    return
  }
  running = true
  console.log(`\n[sync] ${reason}`)
  try {
    await run('npm', ['run', 'build'])
    await run('git', ['add', '-A'])
    const status = await new Promise((resolve) => {
      const child = spawn('git', ['status', '--porcelain'], {
        cwd: root,
        shell: true,
      })
      let out = ''
      child.stdout.on('data', (chunk) => {
        out += chunk
      })
      child.on('exit', () => resolve(out.trim()))
    })
    if (!status) {
      console.log('[sync] nothing to commit')
    } else {
      const stamp = new Date().toISOString().replace('T', ' ').slice(0, 19)
      await run('git', ['commit', '-m', `Sync: ${stamp}`])
      await run('git', ['push', 'origin', 'main'])
      console.log('[sync] pushed → GitHub Pages will update shortly')
    }
  } catch (error) {
    console.error('[sync] failed:', error.message)
  } finally {
    running = false
    if (queued) {
      queued = false
      void syncOnce('queued changes')
    }
  }
}

function schedule(reason) {
  clearTimeout(timer)
  timer = setTimeout(() => {
    void syncOnce(reason)
  }, debounceMs)
}

if (once) {
  await syncOnce('manual')
  process.exit(0)
}

console.log('[sync] watching for changes → auto build + push to gawon26.kr')
console.log('[sync] press Ctrl+C to stop')

const watcher = watch(
  [
    'src',
    'public',
    'index.html',
    'vite.config.js',
    'package.json',
    '.env.example',
    'supabase',
  ],
  {
    cwd: root,
    ignoreInitial: true,
    ignored: [
      /(^|[/\\])\../,
      'node_modules',
      'dist',
      'scripts',
      '**/*.log',
    ],
  },
)

watcher.on('all', (event, filePath) => {
  schedule(`${event}: ${filePath}`)
})
