const WINDOW_SIZE_KEY = 'ai-quick-chat-window-size-v1'

/**
 * 生成可用区域内的逻辑像素尺寸，并兼容缺失或损坏的旧配置。
 * @param {unknown} saved 已保存的普通窗口尺寸。
 * @param {{width: number, height: number}} workArea 主屏幕可用区域。
 * @returns {{width: number, height: number, minWidth: number, minHeight: number}} 窗口尺寸及最小限制。
 */
function resolveWindowSize(saved, workArea) {
  const minWidth = Math.min(360, workArea.width)
  const minHeight = Math.min(420, workArea.height)
  const width =
    Number.isInteger(saved?.width) && saved.width > 0 ? saved.width : 440
  const height =
    Number.isInteger(saved?.height) && saved.height > 0 ? saved.height : 760

  // 小屏幕优先保证窗口完整可见，最小尺寸也随可用区域收缩。
  return {
    width: Math.min(workArea.width, Math.max(minWidth, width)),
    height: Math.min(workArea.height, Math.max(minHeight, height)),
    minWidth,
    minHeight
  }
}

module.exports = { WINDOW_SIZE_KEY, resolveWindowSize }
