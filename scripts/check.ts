/** Everything CI runs, on this PC. Independent parts run side by side, the browser tests use the fresh build. */
import { spawn } from 'node:child_process'

const STAGES = [['typecheck', 'lint', 'build', 'test:unit', 'test:pg'], ['test:db', 'test:api'], ['test:e2e']]

const run = (script: string) =>
  new Promise<boolean>((resolve) => {
    const started = Date.now()
    let output = ''
    const child = spawn(`npm run --silent ${script}`, { shell: true })
    child.stdout.on('data', (chunk: Buffer) => (output += chunk.toString()))
    child.stderr.on('data', (chunk: Buffer) => (output += chunk.toString()))
    child.on('close', (code) => {
      const count = /Tests .*passed.*|^\s*\d+ passed \(\d.*/m.exec(output)?.[0].trim() ?? ''
      console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${script} ${((Date.now() - started) / 1000).toFixed(1)}s ${count}`)
      if (code !== 0) console.log(output)
      resolve(code === 0)
    })
  })

for (const stage of STAGES) if ((await Promise.all(stage.map(run))).includes(false)) process.exit(1)
