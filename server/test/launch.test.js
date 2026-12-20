import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('course launch keeps courses available and blocks other handlers', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'launch-test-'))
  Object.assign(process.env, { NODE_ENV: 'test', TEST_COURSES_ONLY: 'true', DATA_DIR: dir, PRIVATE_DIR: dir, MONGODB_URI: '', CONTENT_FILE: '' })
  const { app } = await import('../index.js')
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    await rm(dir, { recursive: true, force: true })
  })
  const request = (path, method = 'GET') => fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, { method })
  for (const path of ['articles', 'pages?path=about', 'admin/admissions/applications', 'admin/users']) {
    assert.equal((await request(path)).status, 503)
  }
  for (const path of ['enquiries', 'application-drafts']) assert.equal((await request(path, 'POST')).status, 503)
  for (const path of ['courses', 'courses/diploma-of-business', 'course-categories', 'pages?path=courses']) {
    assert.equal((await request(path)).status, 200)
  }
  assert.equal((await request('admin/catalogue')).status, 401)
  assert.equal((await request('applications/email', 'POST')).status, 422)
})
