import {
  STORAGE_KEY,
  canRememberUrl,
  normalizeUrl,
  restoreState,
  sitePartition
} from './model.mjs'

const api = window.ztools
const state = restoreState(api.dbStorage.getItem(STORAGE_KEY))
const views = new Map()
let activeId = state.defaultSiteId
let editingId = null

/**
 * 保存配置；失败时保留当前页面并显示错误，避免静默丢失恢复位置。
 * @returns {boolean} 配置保存成功时为 true。
 */
function persist() {
  try {
    if (api.dbStorage.setItem(STORAGE_KEY, state) === false)
      throw new Error('存储写入失败')
    return true
  } catch (error) {
    showStatus(`保存失败：${error.message}。请勿关闭窗口。`)
    return false
  }
}

/**
 * 更新当前网站的状态提示。
 * @param {string} message 提示内容，空字符串表示清除。
 * @returns {void} 无返回值。
 */
function showStatus(message) {
  const status = document.querySelector('#status')
  status.textContent = message
  status.hidden = !message
}

/**
 * 读取当前激活的网站。
 * @returns {object} 当前网站配置。
 */
function activeSite() {
  return state.sites.find((site) => site.id === activeId)
}

/**
 * 保存网站内部导航及 History API 路由变化，不把登录跳转覆盖为恢复地址。
 * @param {object} site 网站配置。
 * @param {string} url 最新主框架地址。
 * @returns {void} 无返回值。
 */
function rememberNavigation(site, url) {
  if (canRememberUrl(site.homepage, url) && site.lastUrl !== url) {
    site.lastUrl = url
    persist()
  }
  if (activeId === site.id) document.querySelector('#address').textContent = url
}

/**
 * 为首次访问的网站创建无 Node、无宿主 preload 的独立网页视图。
 * @param {object} site 网站配置。
 * @returns {HTMLElement} Electron WebView 元素。
 */
function createView(site) {
  const view = document.createElement('webview')
  view.setAttribute('partition', sitePartition(site.id, api.isDev()))
  view.setAttribute(
    'webpreferences',
    'contextIsolation=yes,nodeIntegration=no,sandbox=yes,webSecurity=yes'
  )
  view.addEventListener('did-navigate', (event) =>
    rememberNavigation(site, event.url)
  )
  view.addEventListener('did-navigate-in-page', (event) => {
    if (event.isMainFrame) rememberNavigation(site, event.url)
  })
  view.addEventListener('did-start-loading', () => {
    delete view.dataset.failed
    if (activeId === site.id) showStatus('正在加载网页…')
  })
  view.addEventListener('did-stop-loading', () => {
    if (activeId === site.id && !view.dataset.failed) showStatus('')
  })
  view.addEventListener('did-fail-load', (event) => {
    if (!event.isMainFrame || event.errorCode === -3) return
    view.dataset.failed = event.errorDescription
    if (activeId === site.id)
      showStatus(
        `网页加载失败：${event.errorDescription}。可刷新或在浏览器打开。`
      )
  })
  view.addEventListener('dom-ready', () => {
    view.dataset.ready = 'true'
    if (!view.dataset.failed && activeId === site.id) showStatus('')
  })
  // 只在首次访问时设置 src；切换标签不会重新加载或丢失输入。
  view.src = site.lastUrl
  document.querySelector('#views').append(view)
  views.set(site.id, view)
  return view
}

/**
 * 更新网站切换菜单和当前地址，使用 textContent 避免名称成为 HTML。
 * @returns {void} 无返回值。
 */
function renderTabs() {
  const tabs = document.querySelector('#tabs')
  tabs.replaceChildren()
  for (const site of state.sites) {
    const button = document.createElement('button')
    button.textContent = site.name
    button.title = site.homepage
    button.setAttribute('aria-pressed', String(site.id === activeId))
    button.addEventListener('click', () => {
      selectSite(site.id)
      tabs.hidePopover()
    })
    tabs.append(button)
  }
  document.querySelector('#address').textContent = activeSite().lastUrl
  document.querySelector('#current-site').textContent = activeSite().name
}

/**
 * 激活目标网站并保留其他网站的页面实例。
 * @param {string} siteId 要激活的网站 ID。
 * @returns {void} 无返回值。
 */
function selectSite(siteId) {
  activeId = siteId
  const site = activeSite()
  const view = views.get(siteId) || createView(site)
  for (const [id, item] of views) item.hidden = id !== siteId
  renderTabs()
  if (view.dataset.ready)
    document.querySelector('#address').textContent = view.getURL()
  showStatus(
    view.dataset.failed
      ? `网页加载失败：${view.dataset.failed}。可刷新或在浏览器打开。`
      : ''
  )
}

/**
 * 清空编辑状态，恢复为添加网站表单。
 * @returns {void} 无返回值。
 */
function resetForm() {
  editingId = null
  document.querySelector('#site-form').reset()
  document.querySelector('#form-title').textContent = '添加网站'
  document.querySelector('#form-error').textContent = ''
}

/**
 * 渲染网站管理列表及各项操作。
 * @returns {void} 无返回值。
 */
function renderSiteList() {
  const list = document.querySelector('#site-list')
  list.replaceChildren()
  for (const site of state.sites) {
    const row = document.createElement('div')
    row.className = 'site-row'
    const label = document.createElement('span')
    label.className = 'site-label'
    label.textContent =
      site.name + (site.id === state.defaultSiteId ? ' · 默认' : '')
    label.title = site.homepage
    const edit = document.createElement('button')
    edit.type = 'button'
    edit.textContent = '编辑'
    edit.setAttribute('aria-label', `编辑 ${site.name}`)
    edit.addEventListener('click', () => {
      editingId = site.id
      document.querySelector('#form-title').textContent = `编辑 ${site.name}`
      document.querySelector('#site-name').value = site.name
      document.querySelector('#site-url').value = site.homepage
      document.querySelector('#site-default').checked =
        site.id === state.defaultSiteId
      document.querySelector('#form-error').textContent = ''
    })
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.textContent = '删除'
    remove.disabled = state.sites.length === 1
    remove.setAttribute('aria-label', `删除 ${site.name}`)
    remove.addEventListener('click', () => deleteSite(site))
    row.append(label, edit, remove)
    list.append(row)
  }
}

/**
 * 确认后移除配置与页面，保留网站分区中的登录数据。
 * @param {object} site 要删除的网站。
 * @returns {void} 无返回值。
 */
function deleteSite(site) {
  if (
    state.sites.length <= 1 ||
    !window.confirm(`删除「${site.name}」？该页面中未发送的内容将丢失。`)
  )
    return
  state.sites = state.sites.filter((item) => item.id !== site.id)
  views.get(site.id)?.remove()
  views.delete(site.id)
  if (state.defaultSiteId === site.id) state.defaultSiteId = state.sites[0].id
  persist()
  selectSite(activeId === site.id ? state.defaultSiteId : activeId)
  resetForm()
  renderSiteList()
}

/**
 * 校验并保存网站，修改首页时清除旧恢复地址和旧页面。
 * @param {SubmitEvent} event 表单提交事件。
 * @returns {void} 无返回值。
 */
function saveSite(event) {
  event.preventDefault()
  const error = document.querySelector('#form-error')
  try {
    const name = document.querySelector('#site-name').value.trim()
    if (!name) throw new Error('请输入网站名称')
    const homepage = normalizeUrl(document.querySelector('#site-url').value)
    const existing = state.sites.find((site) => site.id === editingId)
    if (
      state.sites.some(
        (site) => site.id !== editingId && site.homepage === homepage
      )
    )
      throw new Error('这个网站已经添加')
    const site = existing || {
      id: crypto.randomUUID(),
      name,
      homepage,
      lastUrl: homepage
    }
    const changed = existing && existing.homepage !== homepage
    if (
      changed &&
      !window.confirm('修改首页会重载该网站，未发送内容将丢失。继续？')
    )
      return
    if (changed) {
      site.lastUrl = homepage
      views.get(site.id)?.remove()
      views.delete(site.id)
    }
    Object.assign(site, { name, homepage })
    if (!existing) state.sites.push(site)
    if (document.querySelector('#site-default').checked)
      state.defaultSiteId = site.id
    if (!persist()) throw new Error('配置未能写入，请稍后重试')
    selectSite(activeId)
    resetForm()
    renderSiteList()
  } catch (cause) {
    error.textContent = cause.message || '请输入有效的 HTTPS 地址'
  }
}

/**
 * 在当前网站执行受控导航，记录真正成功的导航而不是预先覆盖恢复地址。
 * @param {boolean} homepage 是否回到配置首页。
 * @returns {Promise<void>} 导航完成或显示失败提示后结束。
 */
async function reloadSite(homepage = false) {
  const view = views.get(activeId)
  delete view.dataset.failed
  try {
    // SPA 不会同步 src 属性，必须显式导航才能可靠返回最初的首页。
    if (homepage) await view.loadURL(activeSite().homepage)
    else view.reload()
  } catch (error) {
    showStatus(`导航失败：${error.message}。可刷新或在浏览器打开。`)
  }
}

document.querySelector('#manage').addEventListener('click', () => {
  resetForm()
  renderSiteList()
  document.querySelector('#settings').showModal()
})
document
  .querySelector('#close-settings')
  .addEventListener('click', () => document.querySelector('#settings').close())
document.querySelector('#cancel-edit').addEventListener('click', resetForm)
document.querySelector('#site-form').addEventListener('submit', saveSite)
document
  .querySelector('#home')
  .addEventListener('click', () => reloadSite(true))
document.querySelector('#reload').addEventListener('click', () => reloadSite())
document
  .querySelector('#external')
  .addEventListener('click', () => api.shellOpenExternal(activeSite().lastUrl))
document
  .querySelector('#hide')
  .addEventListener('click', () =>
    api.sendToParent('ai-quick-chat:window', 'hide')
  )
document.querySelector('#pin').addEventListener('click', () => {
  state.pinned = !state.pinned
  api.sendToParent('ai-quick-chat:window', 'pin', state.pinned)
  document
    .querySelector('#pin')
    .setAttribute('aria-pressed', String(state.pinned))
  persist()
})

document
  .querySelector('#expand')
  .addEventListener('click', () =>
    api.sendToParent('ai-quick-chat:window', 'expand')
  )
document
  .querySelector('#close')
  .addEventListener('click', () =>
    api.sendToParent('ai-quick-chat:window', 'close')
  )
// 选择操作后释放菜单的顶层覆盖，避免遮挡网页或后续管理弹窗。
document.querySelector('#actions-menu').addEventListener('click', (event) => {
  if (event.target.closest('button'))
    document.querySelector('#actions-menu').hidePopover()
})

// 偏好持久化不依赖 beforeunload；导航发生时立即写入。
document
  .querySelector('#pin')
  .setAttribute('aria-pressed', String(state.pinned))
api.sendToParent('ai-quick-chat:window', 'pin', state.pinned)
persist()
selectSite(activeId)
