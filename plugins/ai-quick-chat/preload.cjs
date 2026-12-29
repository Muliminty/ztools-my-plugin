const { ipcRenderer } = require('electron')
const { WINDOW_SIZE_KEY, resolveWindowSize } = require('./window-size.cjs')
let chatWindow = null
let currentWindowId = null
let savedWindowSize = null

/**
 * 同步保存普通窗口尺寸，最大化和全屏时仍读取还原后的尺寸。
 * @returns {void} 无返回值。
 */
function rememberWindowSize() {
  if (currentWindowId === null) return
  try {
    // 关窗前同步读取及写入，避免异步通知在 WebContents 销毁后丢失。
    const bounds = ipcRenderer.sendSync(
      'plugin.api',
      'pluginBrowserWindowMethod',
      {
        id: currentWindowId,
        method: 'getNormalBounds',
        args: []
      }
    )
    if (
      !Number.isInteger(bounds?.width) ||
      !Number.isInteger(bounds?.height) ||
      bounds.width <= 0 ||
      bounds.height <= 0
    )
      return
    if (
      savedWindowSize?.width === bounds.width &&
      savedWindowSize?.height === bounds.height
    )
      return
    const size = { width: bounds.width, height: bounds.height }
    const result = window.ztools.dbStorage.setItem(WINDOW_SIZE_KEY, size)
    if (result === false || result?.error || result?.ok === false) {
      throw new Error(result?.error || '窗口尺寸写入失败')
    }
    savedWindowSize = size
  } catch (error) {
    console.error('AI 快聊保存窗口尺寸失败：', error)
  }
}

/**
 * 为本地聊天页面绑定窗口 ID，所有窗口查询仍由宿主校验归属。
 * @param {number} windowId 受宿主所有权校验的窗口 ID。
 * @returns {void} 无返回值。
 */
function initializeWindowSize(windowId) {
  if (!Number.isInteger(windowId)) return
  currentWindowId = windowId
  rememberWindowSize()
}

window.addEventListener('resize', rememberWindowSize)
window.addEventListener('beforeunload', rememberWindowSize)

/**
 * 仅处理本插件聊天窗口发来的窗口控制消息。
 * @param {object} event Electron 消息来源。
 * @param {string} command 窗口操作。
 * @param {boolean} value 置顶状态。
 * @returns {void} 无返回值。
 */
function controlChatWindow(event, command, value) {
  if (
    !chatWindow ||
    chatWindow.isDestroyed() ||
    event.senderId !== chatWindow.webContents.id
  )
    return
  if (command === 'hide') chatWindow.hide()
  if (command === 'pin') chatWindow.setAlwaysOnTop(value === true)
  if (command === 'expand') {
    if (chatWindow.isMaximized()) chatWindow.unmaximize()
    else chatWindow.maximize()
  }
  if (command === 'close') chatWindow.close()
}

ipcRenderer.on('ai-quick-chat:window', controlChatWindow)

/**
 * 唤出已有窗口或创建本地聊天外壳，远程网站不加载本 preload。
 * @returns {void} 无返回值。
 */
function openChatWindow() {
  if (!chatWindow || chatWindow.isDestroyed()) {
    const size = resolveWindowSize(
      window.ztools.dbStorage.getItem(WINDOW_SIZE_KEY),
      window.ztools.getPrimaryDisplay().workAreaSize
    )
    // 仅本地页面使用宿主能力；网站在独立的无 preload WebView 中运行。
    chatWindow = window.ztools.createBrowserWindow(
      'chat.html',
      {
        title: 'AI 快聊',
        ...size,
        frame: false,
        roundedCorners: true,
        hasShadow: true,
        show: false,
        backgroundColor: '#ffffff',
        webPreferences: { preload: 'preload.cjs', webviewTag: true }
      },
      async () => {
        // 在用户能调整窗口前完成尺寸监听初始化，避免首次快速关窗漏存。
        try {
          await chatWindow.webContents.executeJavaScript(
            `window.aiQuickChatHost.initializeWindowSize(${chatWindow.id})`
          )
        } catch (error) {
          console.error('AI 快聊初始化窗口尺寸失败：', error)
        }
        if (!chatWindow.isDestroyed()) {
          chatWindow.show()
          chatWindow.focus()
        }
      }
    )
  } else {
    if (chatWindow.isMinimized()) chatWindow.restore()
    chatWindow.show()
    chatWindow.focus()
  }
}

window.aiQuickChatHost = Object.freeze({ openChatWindow, initializeWindowSize })
