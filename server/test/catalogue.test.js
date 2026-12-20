import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'

test('staff edits, publication, permissions and public catalogue consistency', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'catalogue-test-'))
  Object.assign(process.env, { NODE_ENV: 'test', DATA_DIR: dir, PRIVATE_DIR: dir, MONGODB_URI: '', CONTENT_FILE: '', ADMIN_USERNAME: 'tester', ADMIN_PASSWORD: 'test-only-password' })
  const { app } = await import('../index.js')
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    await rm(dir, { recursive: true, force: true })
  })
  let token = ''
  async function api(path, method = 'GET', body, expected = 200) {
    const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/' + path, {
      method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    const data = await res.json()
    assert.equal(res.status, expected, path + ' ' + data.message)
    return data
  }
  await api('admin/catalogue','GET',undefined,401)
  const password = 'test-only-password'
  token = (await api('admin/login','POST',{ username: 'tester', password })).token
  const { courses } = await api('admin/catalogue')
  const slug = courses[0].slug
  const path = 'admin/courses/' + slug
  await api(path,'PUT',{ patch: { title: 'ZebraTest' } })
  assert.equal((await api('courses?q=zebratest')).total,1)
  assert.equal((await api('search?q=zebratest')).length,1)
  await api(path + '/deleted','POST',{ deleted: true })
  await api('courses/' + slug,'GET',undefined,404)
  assert.equal((await api('search?q=zebratest')).length,0)
  assert.equal((await api('courses?pageSize=1')).total,courses.length-1)
  const pathNew = 'admin/drafts/courses/unfinished-course'
  const partial = { ...courses[0], id: 'new-id', slug: 'unfinished-course', offerings: [], summary: '', level: '', duration: '', overview: '' }
  const saved = await api(pathNew, 'PUT', { data: partial })
  await api(pathNew + '/publish', 'POST', { id: saved.id }, 400)
  await api('courses/unfinished-course', 'GET', undefined, 404)
  const ready = await api(pathNew, 'PUT', { previous: saved.id, data: { ...partial, level: 'Diploma', summary: 'Test course' } })
  await api(pathNew + '/publish', 'POST', { id: ready.id })
  assert.equal((await api('courses/unfinished-course')).overview, '')
  // A course file stays private through Save, and is withdrawn when removed and republished.
  const base = 'http://127.0.0.1:' + server.address().port
  function upload(bytes) {
    const form = new FormData()
    form.append('file', new Blob([bytes], { type: 'application/pdf' }), 'guide.pdf')
    return fetch(base + '/api/admin/course-pdfs', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: form })
  }
  assert.equal((await upload('not a pdf')).status, 422)
  const pdf = '%PDF-1.4\n%test\n%%EOF'
  const { id, url, sizeBytes } = await (await upload(pdf)).json()
  const download = { id, slug: 'course-pdf-' + id, title: 'Guide', type: 'brochure', purpose: 'Overview', audiences: ['all'],
    courseSlugs: [], file: { format: 'PDF', language: 'English', sizeBytes, url }, owner: 'Course team', version: '1', effectiveDate: '2026-01-01' }
  const course = await api('courses/unfinished-course')
  const attachment = await api(pathNew, 'PUT', { data: { ...course, downloads: [download] } })
  assert.equal((await fetch(base + url)).status, 404)
  await api(pathNew + '/publish', 'POST', { id: attachment.id })
  assert.equal(await (await fetch(base + url)).text(), pdf)
  const removed = await api(pathNew, 'PUT', { data: { ...course, downloads: [] } })
  await api(pathNew + '/publish', 'POST', { id: removed.id })
  assert.equal((await fetch(base + url)).status, 404)
  const second = courses[1]
  const draftPath = 'admin/drafts/courses/' + second.slug
  const draft = await api(draftPath,'PUT',{data:{ ...second, title:'Unreleased title' }})
  assert.equal((await api('courses/' + second.slug)).title, second.title)
  assert.equal((await api('admin/catalogue')).drafts.courses[second.slug].id, draft.id)
  await api(draftPath + '/publish','POST',{id:'outdated'},409)
  await api(draftPath + '/publish','POST',{id:draft.id})
  assert.equal((await api('courses/' + second.slug)).title, 'Unreleased title')
  const cat = await api('course-categories/' + second.category.slug)
  const categoryPath = 'admin/drafts/categories/' + cat.slug
  const edit = await api(categoryPath,'PUT',{data:{...cat,name:'Renamed area'}})
  assert.equal((await api('course-categories/' + cat.slug)).name,cat.name)
  await api(categoryPath + '/publish','POST',{id:edit.id})
  assert.equal((await api('courses/' + second.slug)).category.name,'Renamed area')
  await api('admin/categories/' + cat.slug,'PUT',{enabled:false})
  await api('courses/' + second.slug,'GET',undefined,404)
  await api('admin/categories/' + cat.slug,'PUT',{enabled:true})
  await api('admin/courses/' + second.slug,'DELETE')
  assert.equal((await api('admin/catalogue')).courses.some((c)=>c.slug===second.slug),false)
  await api('courses/' + second.slug,'GET',undefined,404)
  const data = { ...await api('settings'), name: 'Test edit' }
  const section = 'admin/content/settings'
  await api(section,'POST',{ state:'review', data })
  assert.notEqual((await api('settings')).name,data.name)
  const previous = (await api(section)).history[0].id
  await api(section,'POST',{ state:'published', data, previous })
  assert.equal((await api('settings')).name,data.name)
  await api('admin/users/editor','PUT',{ roles:['editor'], password })
  token = (await api('admin/login','POST',{ username: 'editor', password })).token
  await api('admin/admissions/applications','GET',undefined,403)
  await api(path,'PUT',{ patch: { title: 'Blocked' } },403)
})
