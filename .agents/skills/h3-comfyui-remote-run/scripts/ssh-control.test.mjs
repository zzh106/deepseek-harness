import test from 'node:test'
import assert from 'node:assert/strict'

let module = {}
try {
  module = await import('./ssh-control.mjs')
} catch {
  // RED starts before the implementation exists.
}

function required(name) {
  assert.equal(typeof module[name], 'function', `${name} must be implemented`)
  return module[name]
}

test('backoff schedule gives a failed handshake time to clear', () => {
  assert.deepEqual(required('backoffForAttempt')(1), 5000)
  assert.deepEqual(required('backoffForAttempt')(2), 15000)
  assert.deepEqual(required('backoffForAttempt')(3), 30000)
})

test('master arguments create one persistent connection with keepalives', () => {
  assert.deepEqual(required('buildMasterArgs')({ target: 'Administrator@10.5.2.22', controlPath: '/tmp/h3.sock' }), [
    '-MNf', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=60', '-o', 'ConnectionAttempts=1',
    '-o', 'ServerAliveInterval=10', '-o', 'ServerAliveCountMax=6', '-o', 'ControlMaster=yes',
    '-o', 'ControlPersist=15m', '-o', 'ControlPath=/tmp/h3.sock', 'Administrator@10.5.2.22',
  ])
})

test('remote and scp arguments require the existing master socket', () => {
  assert.deepEqual(required('buildRemoteArgs')({ target: 'Administrator@10.5.2.22', controlPath: '/tmp/h3.sock', command: ['hostname'] }), [
    '-S', '/tmp/h3.sock', '-o', 'BatchMode=yes', '-o', 'ControlMaster=no',
    '-o', 'ConnectTimeout=2', '-o', 'ConnectionAttempts=1', '-o', 'PreferredAuthentications=none',
    '-o', 'PubkeyAuthentication=no', '-o', 'PasswordAuthentication=no', '-o', 'KbdInteractiveAuthentication=no',
    'Administrator@10.5.2.22', 'hostname',
  ])
  assert.deepEqual(required('buildScpArgs')({ target: 'Administrator@10.5.2.22', controlPath: '/tmp/h3.sock', source: 'a.ps1', destination: 'D:/dam/a.ps1' }), [
    '-o', 'BatchMode=yes', '-o', 'ControlMaster=no', '-o', 'ControlPath=/tmp/h3.sock',
    '-o', 'ConnectTimeout=2', '-o', 'ConnectionAttempts=1', '-o', 'PreferredAuthentications=none',
    '-o', 'PubkeyAuthentication=no', '-o', 'PasswordAuthentication=no', '-o', 'KbdInteractiveAuthentication=no',
    'a.ps1', 'Administrator@10.5.2.22:D:/dam/a.ps1',
  ])
})

test('ensureMaster retries only the initial handshake and then verifies reuse', async () => {
  const calls = []
  const sleeps = []
  let creates = 0
  const execFileFn = async (program, args) => {
    calls.push([program, args])
    if (args.includes('-O')) {
      if (creates < 3) throw new Error('no master')
      return { stdout: 'Master running' }
    }
    creates++
    if (creates < 3) throw new Error('preauth timeout')
    return { stdout: '' }
  }

  const result = await required('ensureMaster')({
    target: 'Administrator@10.5.2.22',
    controlPath: '/tmp/h3.sock',
    execFileFn,
    sleepFn: async (ms) => sleeps.push(ms),
  })

  assert.equal(result.attempts, 3)
  assert.deepEqual(sleeps, [5000, 15000])
  assert.equal(calls.filter(([, args]) => args.includes('-MNf')).length, 3)
  assert.equal(calls.at(-1)[1].includes('-O'), true)
})

test('ensureMaster reuses a healthy socket without opening another connection', async () => {
  const calls = []
  const result = await required('ensureMaster')({
    target: 'Administrator@10.5.2.22',
    controlPath: '/tmp/h3.sock',
    execFileFn: async (program, args) => {
      calls.push([program, args])
      return { stdout: 'Master running' }
    },
    sleepFn: async () => assert.fail('must not sleep'),
  })
  assert.deepEqual(result, { reused: true, attempts: 0 })
  assert.equal(calls.length, 1)
})

test('ensureMaster stops after three failed handshakes', async () => {
  await assert.rejects(() => required('ensureMaster')({
    target: 'Administrator@10.5.2.22',
    controlPath: '/tmp/h3.sock',
    execFileFn: async () => { throw new Error('preauth timeout') },
    sleepFn: async () => {},
  }), /three attempts/)
})
