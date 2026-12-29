const { test } = require('node:test')
const assert = require('node:assert/strict')
const { resolveWindowSize } = require('../window-size.cjs')

test('恢复手动保存的逻辑尺寸，缺失或损坏时使用默认值', () => {
  const workArea = { width: 1440, height: 900 }
  assert.deepEqual(resolveWindowSize({ width: 720, height: 540 }, workArea), {
    width: 720,
    height: 540,
    minWidth: 360,
    minHeight: 420
  })
  for (const saved of [
    undefined,
    null,
    {},
    { width: -1, height: NaN },
    { width: '720', height: Infinity }
  ]) {
    assert.deepEqual(resolveWindowSize(saved, workArea), {
      width: 440,
      height: 760,
      minWidth: 360,
      minHeight: 420
    })
  }
})

test('较小屏幕限制恢复尺寸，极小屏幕也同步收缩最小限制', () => {
  assert.deepEqual(
    resolveWindowSize(
      { width: 1500, height: 1000 },
      { width: 800, height: 600 }
    ),
    {
      width: 800,
      height: 600,
      minWidth: 360,
      minHeight: 420
    }
  )
  assert.deepEqual(resolveWindowSize(null, { width: 500, height: 350 }), {
    width: 440,
    height: 350,
    minWidth: 360,
    minHeight: 350
  })
  assert.deepEqual(
    resolveWindowSize({ width: 1, height: 1 }, { width: 1440, height: 900 }),
    {
      width: 360,
      height: 420,
      minWidth: 360,
      minHeight: 420
    }
  )
})
