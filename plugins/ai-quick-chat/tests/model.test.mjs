import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  canRememberUrl,
  createState,
  normalizeUrl,
  restoreState,
  sitePartition
} from '../model.mjs'

test('默认首页与完整会话地址恢复，首页导航可覆盖旧会话', () => {
  const state = createState()
  const chat =
    'https://chat.deepseek.com/a/chat/s/4e43e751-f665-45f9-a933-a107aa8eec1e?mode=chat#last'
  assert.equal(state.sites[0].homepage, 'https://chat.deepseek.com/')
  state.sites[0].lastUrl = chat
  assert.equal(
    restoreState(JSON.parse(JSON.stringify(state))).sites[0].lastUrl,
    chat
  )
  assert.equal(canRememberUrl(state.sites[0].homepage, chat), true)
  assert.equal(
    canRememberUrl(state.sites[0].homepage, state.sites[0].homepage),
    true
  )
})

test('认证回调、跨域和危险协议不覆盖对话恢复位置', () => {
  for (const url of [
    'https://chat.deepseek.com/login',
    'https://chat.deepseek.com/auth/callback?code=secret',
    'https://chat.deepseek.com/?access_token=secret',
    'https://accounts.google.com/',
    'javascript:alert(1)',
    'https://user:pass@chat.deepseek.com/'
  ]) {
    assert.equal(canRememberUrl('https://chat.deepseek.com/', url), false, url)
  }
  assert.throws(() => normalizeUrl('http://chat.deepseek.com/'))
  assert.throws(() => normalizeUrl('file:///etc/passwd'))
})

test('修复损坏配置和默认网站，保留独立网站的对话地址', () => {
  const state = {
    version: 1,
    defaultSiteId: 'missing',
    sites: [
      { id: '../bad', name: '损坏', homepage: 'https://example.com/' },
      {
        id: 'kimi',
        name: 'Kimi',
        homepage: 'https://www.kimi.com/',
        lastUrl: 'https://www.kimi.com/chat/abc'
      },
      { id: 'kimi', name: '重复', homepage: 'https://example.com/' }
    ]
  }
  assert.equal(restoreState(state).sites.length, 1)
  assert.equal(restoreState(state).defaultSiteId, 'kimi')
  assert.equal(
    restoreState(state).sites[0].lastUrl,
    'https://www.kimi.com/chat/abc'
  )
  assert.deepEqual(restoreState(null), createState())
})

test('网站登录分区稳定且开发版与正式版隔离', () => {
  assert.equal(sitePartition('deepseek', true), sitePartition('deepseek', true))
  assert.notEqual(
    sitePartition('deepseek', true),
    sitePartition('deepseek', false)
  )
  assert.notEqual(sitePartition('deepseek', true), sitePartition('kimi', true))
})
