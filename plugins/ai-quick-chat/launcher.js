/**
 * 从搜索入口打开独立窗口，并隐藏宿主搜索界面。
 * @returns {Promise<void>} 窗口唤出后结束的 Promise。
 */
async function launch() {
  const status = document.querySelector('#launch-status')
  try {
    window.aiQuickChatHost.openChatWindow()
    await window.ztools.outPlugin()
    await window.ztools.hideMainWindow(false)
    status.textContent = '聊天窗口已打开；再次唤出会复用已有窗口。'
  } catch (error) {
    status.textContent = `打开失败：${error.message}`
  }
}

document.querySelector('#launch').addEventListener('click', launch)
window.ztools.onPluginEnter(launch)
