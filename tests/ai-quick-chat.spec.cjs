const path = require('node:path')
const os = require('node:os')
const fs = require('node:fs/promises')
const { createRequire } = require('node:module')
const hostRoot =
  process.env.ZTOOLS_SOURCE_ROOT || path.resolve(__dirname, '../../ZTools')
const hostRequire = createRequire(path.join(hostRoot, 'package.json'))
const { test, expect, _electron: electron } = hostRequire('@playwright/test')
const pluginSource = path.resolve(__dirname, '../plugins/ai-quick-chat')
const chatPath = 'chat.html'
const { WINDOW_SIZE_KEY } = require('../plugins/ai-quick-chat/window-size.cjs')

/**
 * 在测试进程操作真实聊天窗口，验证系统窗口边界而非页面视口大小。
 * @param {object} application 隔离的 Electron 应用。
 * @param {string} operation Electron 窗口方法。
 * @param {Array<unknown>} args 窗口方法参数。
 * @returns {Promise<unknown>} 窗口操作结果。
 */
async function inChatWindow(application, operation, args = []) {
  return application.evaluate(
    ({ BrowserWindow }, request) => {
      const chat = BrowserWindow.getAllWindows().find((win) =>
        win.webContents.getURL().endsWith('/chat.html')
      )
      return chat[request.operation](...request.args)
    },
    { operation, args }
  )
}

/**
 * 读取实际插件数据库中的窗口尺寸。
 * @param {object} page 聊天窗口页面。
 * @returns {Promise<unknown>} 已保存的普通窗口尺寸。
 */
async function readSavedSize(page) {
  return page.evaluate(
    (key) => window.ztools.dbStorage.getItem(key),
    WINDOW_SIZE_KEY
  )
}

/**
 * 在源码宿主中启动已隔离数据和旧数据目录的 Electron 实例。
 * @param {string} dataRoot 测试数据根目录。
 * @returns {Promise<object>} Electron 应用。
 */
async function startApplication(dataRoot) {
  await fs.mkdir(path.join(dataRoot, 'legacy'), { recursive: true })
  return electron.launch({
    args: [hostRoot],
    cwd: hostRoot,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '',
      ZTOOLS_E2E: '1',
      ZTOOLS_DATA_ROOT: dataRoot,
      ZTOOLS_LEGACY_USER_DATA_PATH: path.join(dataRoot, 'legacy'),
      ZTOOLS_SETTING_DEV_SERVER_URL: 'http://127.0.0.1:15177'
    }
  })
}

/**
 * 通过真实设置插件执行注册或启动操作。
 * @param {object} application Electron 应用。
 * @param {string} source 在设置插件执行的脚本。
 * @returns {Promise<unknown>} 脚本结果。
 */
async function inSettings(application, source) {
  return application.evaluate(async ({ webContents }, script) => {
    const settings = webContents
      .getAllWebContents()
      .find((item) => item.getURL().startsWith('http://127.0.0.1:15177'))
    return settings ? settings.executeJavaScript(script) : null
  }, source)
}

/**
 * 打开设置并等待正文稳定，避免只等待标题造成注册过早。
 * @param {object} application Electron 应用。
 * @returns {Promise<void>} 正文就绪后完成。
 */
async function openSettings(application) {
  const main = await application.firstWindow()
  await expect(main.locator('.search-input')).toBeVisible()
  await main.locator('.search-input').fill('通用设置')
  await main
    .locator('.app-item, .list-item')
    .filter({ hasText: '通用设置' })
    .first()
    .click()
  await expect
    .poll(() => inSettings(application, 'document.body.innerText'), {
      timeout: 20_000
    })
    .toContain('开机自动启动')
}

/**
 * 在测试专用网站分区拦截 HTTPS，模拟真实主导航、SPA 和 Cookie。
 * @param {object} application Electron 应用。
 * @param {string} siteId 网站 ID。
 * @returns {Promise<void>} 拦截器安装后结束。
 */
async function installFixtureWebsite(application, siteId = 'deepseek') {
  await application.evaluate(({ session }, id) => {
    const partition = session.fromPartition(
      `persist:muliminty-ai-quick-chat:site:${id}`
    )
    partition.protocol.handle(
      'https',
      () =>
        new Response(
          `<!doctype html><html><body>
      <h1>受控聊天正文</h1><textarea id="draft"></textarea>
      <button id="conversation" onclick="history.pushState({}, '', '/a/chat/s/e2e-conversation?mode=chat#last')">进入对话</button>
      <button id="new-chat" onclick="history.pushState({}, '', '/')">新对话</button>
      <button id="login" onclick="history.pushState({}, '', '/auth/callback?code=test-code')">认证回调</button>
      </body></html>`,
          { headers: { 'content-type': 'text/html; charset=utf-8' } }
        )
    )
  }, siteId)
}

/**
 * 从设置插件使用真实宿主启动路径打开 AI 快聊。
 * @param {object} application Electron 应用。
 * @param {string} pluginDir 已安装插件目录。
 * @returns {Promise<object>} 聊天窗口页面。
 */
async function launchChat(application, pluginDir) {
  await inSettings(
    application,
    `window.ztools.internal.launch({path:${JSON.stringify(pluginDir)},type:'plugin',featureCode:'open',name:'AI 快聊',cmdType:'text',param:{code:'open'}})`
  )
  await expect
    .poll(() =>
      application.windows().some((page) => page.url().endsWith('/chat.html'))
    )
    .toBe(true)
  const chat = application
    .windows()
    .find((page) => page.url().endsWith('/chat.html'))
  await expect(chat.locator('#tabs')).toContainText('DeepSeek')
  return chat
}

/**
 * 在当前 WebView 执行受控站点交互。
 * @param {object} page 聊天外壳页面。
 * @param {string} source 受控网页中的脚本。
 * @returns {Promise<unknown>} 执行结果。
 */
async function inGuest(page, source) {
  return page.evaluate(
    (script) =>
      document.querySelector('webview:not([hidden])').executeJavaScript(script),
    source
  )
}

/**
 * 从真实的更多菜单打开操作，覆盖菜单在窄窗中的可交互性。
 * @param {object} page 聊天窗口页面。
 * @param {string} action 要点击的操作选择器。
 * @returns {Promise<void>} 操作点击后结束。
 */
async function menuAction(page, action) {
  await page.locator('#more').click()
  await page.locator(action).click()
}

/**
 * 通过网站下拉菜单切换，确保页面缓存行为保持一致。
 * @param {object} page 聊天窗口页面。
 * @param {string} name 网站显示名称。
 * @returns {Promise<void>} 切换完成后结束。
 */
async function switchWebsite(page, name) {
  await page.locator('#site-switch').click()
  await page.locator('#tabs').getByRole('button', { name, exact: true }).click()
}

test('独立窗口、网站管理、SPA 对话和 Cookie 跨重启恢复', async ({}, testInfo) => {
  const dataRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), 'ai-quick-chat-e2e-')
  )
  const pluginDir = path.join(dataRoot, 'plugins', 'muliminty-ai-quick-chat')
  let application
  try {
    await fs.cp(pluginSource, pluginDir, { recursive: true })
    application = await startApplication(dataRoot)
    await installFixtureWebsite(application)
    await openSettings(application)
    expect(
      await inSettings(
        application,
        `window.ztools.internal.adoptPluginEntity(${JSON.stringify(pluginDir)})`
      )
    ).toMatchObject({ success: true })
    let chat = await launchChat(application, pluginDir)
    await expect
      .poll(() => inGuest(chat, 'document.body.innerText'))
      .toContain('受控聊天正文')
    expect(await inGuest(chat, 'typeof window.ztools')).toBe('undefined')
    expect(await inGuest(chat, 'typeof require')).toBe('undefined')
    await inGuest(
      chat,
      `document.cookie='login_fixture=remembered; Max-Age=86400; Secure; SameSite=Lax'`
    )
    await inGuest(
      chat,
      `document.querySelector('#draft').value='未发送内容'; document.querySelector('#conversation').click()`
    )
    await expect(chat.locator('#address')).toHaveText(
      'https://chat.deepseek.com/a/chat/s/e2e-conversation?mode=chat#last'
    )

    // 重复唤出不创建新窗口，也不刷新未发送内容。
    const chatCount = application
      .windows()
      .filter((page) => page.url().endsWith(chatPath)).length
    await launchChat(application, pluginDir)
    expect(
      application.windows().filter((page) => page.url().endsWith(chatPath))
    ).toHaveLength(chatCount)
    expect(await inGuest(chat, `document.querySelector('#draft').value`)).toBe(
      '未发送内容'
    )
    await chat.locator('#pin').click()
    await expect
      .poll(() =>
        application.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()
            .find((win) => win.webContents.getURL().endsWith('/chat.html'))
            .isAlwaysOnTop()
        )
      )
      .toBe(true)
    await chat.locator('#hide').click()
    await expect
      .poll(() =>
        application.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()
            .find((win) => win.webContents.getURL().endsWith('/chat.html'))
            .isVisible()
        )
      )
      .toBe(false)
    await launchChat(application, pluginDir)

    // 添加网站、切换和改名均通过真实表单。
    await menuAction(chat, '#manage')
    await chat.locator('#site-name').fill('Kimi')
    await chat.locator('#site-url').fill('https://www.kimi.com/')
    await chat.getByRole('button', { name: '保存网站' }).click()
    await expect(chat.locator('#site-list')).toContainText('Kimi')
    const kimiId = await chat.evaluate(async () => {
      const { STORAGE_KEY } = await import('./model.mjs')
      return window.ztools.dbStorage
        .getItem(STORAGE_KEY)
        .sites.find((site) => site.name === 'Kimi').id
    })
    await installFixtureWebsite(application, kimiId)
    await chat.locator('#close-settings').click()
    await switchWebsite(chat, 'Kimi')
    await expect
      .poll(() => inGuest(chat, 'document.body.innerText'))
      .toContain('受控聊天正文')
    await switchWebsite(chat, 'DeepSeek')
    expect(await inGuest(chat, `document.querySelector('#draft').value`)).toBe(
      '未发送内容'
    )
    await menuAction(chat, '#manage')
    await chat.getByRole('button', { name: '编辑 Kimi', exact: true }).click()
    await chat.locator('#site-name').fill('Kimi 工作')
    await chat.getByRole('button', { name: '保存网站' }).click()
    await expect(chat.locator('#site-list')).toContainText('Kimi 工作')
    await chat.locator('#close-settings').click()
    await chat.screenshot({ path: testInfo.outputPath('chat-window.png') })

    // 登录回调不能覆盖已保存的聊天地址。
    await inGuest(chat, `document.querySelector('#login').click()`)
    await expect(chat.locator('#address')).toContainText('/auth/callback')
    await application.close()
    application = await startApplication(dataRoot)
    await installFixtureWebsite(application)
    await openSettings(application)
    chat = await launchChat(application, pluginDir)
    await expect
      .poll(() => inGuest(chat, 'location.href'))
      .toBe(
        'https://chat.deepseek.com/a/chat/s/e2e-conversation?mode=chat#last'
      )
    expect(await inGuest(chat, 'document.cookie')).toContain(
      'login_fixture=remembered'
    )
    await expect(chat.locator('#pin')).toHaveAttribute('aria-pressed', 'true')

    // 默认网站影响新建窗口，不影响已缓存的标签页。
    await menuAction(chat, '#manage')
    await chat
      .getByRole('button', { name: '编辑 Kimi 工作', exact: true })
      .click()
    await chat.locator('#site-default').check()
    await chat.getByRole('button', { name: '保存网站' }).click()
    await chat.locator('#close-settings').click()
    await installFixtureWebsite(application, kimiId)
    await chat.close()
    chat = await launchChat(application, pluginDir)
    await chat.locator('#site-switch').click()
    await expect(
      chat
        .locator('#tabs')
        .getByRole('button', { name: 'Kimi 工作', exact: true })
    ).toHaveAttribute('aria-pressed', 'true')
    await chat.keyboard.press('Escape')
    await expect
      .poll(() => inGuest(chat, 'location.href'))
      .toBe('https://www.kimi.com/')
    await menuAction(chat, '#manage')
    await chat
      .getByRole('button', { name: '编辑 DeepSeek', exact: true })
      .click()
    await chat.locator('#site-default').check()
    await chat.getByRole('button', { name: '保存网站' }).click()
    await chat.locator('#close-settings').click()
    await switchWebsite(chat, 'DeepSeek')

    // 网站内的新对话必须把旧对话恢复位置更新为首页。
    await inGuest(chat, `document.querySelector('#new-chat').click()`)
    await expect(chat.locator('#address')).toHaveText(
      'https://chat.deepseek.com/'
    )
    await chat.close()
    chat = await launchChat(application, pluginDir)
    await expect
      .poll(() => inGuest(chat, 'location.href'))
      .toBe('https://chat.deepseek.com/')

    await inGuest(chat, `document.querySelector('#conversation').click()`)
    await expect(chat.locator('#address')).toContainText('/a/chat/s/')
    await menuAction(chat, '#home')
    await expect
      .poll(() => inGuest(chat, 'location.href'))
      .toBe('https://chat.deepseek.com/')

    await menuAction(chat, '#manage')
    chat.once('dialog', (dialog) => dialog.accept())
    await chat
      .getByRole('button', { name: '删除 Kimi 工作', exact: true })
      .click()
    await expect(chat.locator('#site-list')).not.toContainText('Kimi 工作')
    await expect(
      chat.getByRole('button', { name: '删除 DeepSeek', exact: true })
    ).toBeDisabled()
  } finally {
    await application?.close()
    await fs.rm(dataRoot, { recursive: true, force: true })
  }
})

test('调整尺寸后关窗和应用重启均恢复，最大化不覆盖普通尺寸', async ({}, testInfo) => {
  const dataRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), 'ai-quick-chat-size-')
  )
  const pluginDir = path.join(dataRoot, 'plugins', 'muliminty-ai-quick-chat')
  let application
  try {
    await fs.cp(pluginSource, pluginDir, { recursive: true })
    application = await startApplication(dataRoot)
    await installFixtureWebsite(application)
    await openSettings(application)
    expect(
      await inSettings(
        application,
        `window.ztools.internal.adoptPluginEntity(${JSON.stringify(pluginDir)})`
      )
    ).toMatchObject({ success: true })
    let chat = await launchChat(application, pluginDir)
    await expect
      .poll(() => readSavedSize(chat))
      .toMatchObject({ width: 440, height: 760 })

    // 在原生最小宽度下验证工具栏和顶层菜单不被网页覆盖或产生横向溢出。
    await inChatWindow(application, 'setSize', [300, 560])
    await expect
      .poll(() => inChatWindow(application, 'getSize'))
      .toEqual([360, 560])
    await expect
      .poll(() => inGuest(chat, 'document.body.innerText'))
      .toContain('受控聊天正文')
    await expect(chat.locator('.toolbar')).toHaveCSS('height', '52px')
    await expect(chat.locator('#current-site')).toHaveText('DeepSeek')
    expect(
      await chat.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    ).toBe(true)
    await chat.locator('#site-switch').click()
    await expect(chat.locator('#tabs')).toBeVisible()
    await chat
      .locator('#tabs')
      .getByRole('button', { name: 'DeepSeek', exact: true })
      .click()
    await expect(chat.locator('#tabs')).not.toBeVisible()
    await menuAction(chat, '#manage')
    await expect(chat.locator('#site-name')).toBeVisible()
    expect(
      await chat
        .locator('#settings')
        .evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth)
    ).toBe(true)
    await chat.screenshot({ path: testInfo.outputPath('settings-360.png') })
    await chat.locator('#close-settings').click()
    await chat.locator('#more').click()
    await expect(chat.locator('#home')).toBeVisible()
    await chat.screenshot({ path: testInfo.outputPath('menu-360.png') })
    await chat.keyboard.press('Escape')
    await chat.screenshot({ path: testInfo.outputPath('chat-360.png') })

    // 放大/还原按钮通过宿主窗口 API 操作，普通尺寸仍维持 360。
    await chat.locator('#expand').click()
    await expect.poll(() => inChatWindow(application, 'isMaximized')).toBe(true)
    await chat.locator('#expand').click()
    await expect
      .poll(() => inChatWindow(application, 'isMaximized'))
      .toBe(false)
    await expect
      .poll(() => readSavedSize(chat))
      .toEqual({ width: 360, height: 560 })

    // 模拟系统拖动调整真实窗口，等待 resize 事件完成同步持久化。
    await inChatWindow(application, 'setSize', [720, 540])
    await expect
      .poll(() => readSavedSize(chat))
      .toEqual({ width: 720, height: 540 })
    await chat.close()
    chat = await launchChat(application, pluginDir)
    expect(await inChatWindow(application, 'getSize')).toEqual([720, 540])

    await inChatWindow(application, 'maximize')
    await expect.poll(() => inChatWindow(application, 'isMaximized')).toBe(true)
    expect(await readSavedSize(chat)).toEqual({ width: 720, height: 540 })
    await chat.close()
    chat = await launchChat(application, pluginDir)
    expect(await inChatWindow(application, 'getSize')).toEqual([720, 540])

    // 首次 DOM 回调仍可能执行 show/focus，先等待原生窗口可见再最小化。
    await expect.poll(() => inChatWindow(application, 'isVisible')).toBe(true)
    await expect.poll(() => inChatWindow(application, 'isFocused')).toBe(true)
    await inChatWindow(application, 'minimize')
    try {
      await expect
        .poll(() => inChatWindow(application, 'isMinimized'), { timeout: 1500 })
        .toBe(true)
    } catch {
      // 部分 macOS 后台应用无法原生最小化，明确记录未覆盖而不阻断重启验证。
      testInfo.annotations.push({
        type: '未覆盖',
        description:
          '当前源码 Electron 的原生最小化未生效，未验证最小化状态下的尺寸保护。'
      })
      console.log('验证限制：当前源码 Electron 未进入原生最小化状态。')
    }
    expect(await readSavedSize(chat)).toEqual({ width: 720, height: 540 })
    await launchChat(application, pluginDir)
    await expect
      .poll(() => inChatWindow(application, 'isMinimized'))
      .toBe(false)

    // 验证不同尺寸立即关闭时 beforeunload 仍能保存，而非只依赖 resize。
    await inChatWindow(application, 'setSize', [760, 560])
    await expect
      .poll(() => inChatWindow(application, 'getSize'))
      .toEqual([760, 560])
    await chat.close()
    await application.close()
    application = await startApplication(dataRoot)
    await installFixtureWebsite(application)
    await openSettings(application)
    chat = await launchChat(application, pluginDir)
    expect(await inChatWindow(application, 'getSize')).toEqual([760, 560])
    await expect
      .poll(() => readSavedSize(chat))
      .toEqual({ width: 760, height: 560 })
  } finally {
    await application?.close()
    await fs.rm(dataRoot, { recursive: true, force: true })
  }
})

test('DeepSeek 官网加载探测（不登录、不发送对话）', async ({}, testInfo) => {
  test.skip(
    process.env.AI_CHAT_LIVE !== '1',
    '通过 AI_CHAT_LIVE=1 显式开启外网探测'
  )
  const dataRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), 'ai-quick-chat-live-')
  )
  const pluginDir = path.join(dataRoot, 'plugins', 'muliminty-ai-quick-chat')
  let application
  try {
    await fs.cp(pluginSource, pluginDir, { recursive: true })
    application = await startApplication(dataRoot)
    await openSettings(application)
    expect(
      await inSettings(
        application,
        `window.ztools.internal.adoptPluginEntity(${JSON.stringify(pluginDir)})`
      )
    ).toMatchObject({ success: true })
    const chat = await launchChat(application, pluginDir)
    await expect
      .poll(() => inGuest(chat, 'document.body.innerText'), { timeout: 35_000 })
      .toMatch(/DeepSeek|深度求索|登录|Log in|Sign in/i)
    const content = await inGuest(chat, 'document.body.innerText')
    expect(content).not.toMatch(
      /ERR_|Checking your browser|Just a moment|Verify you are human/i
    )
    if (/使用环境异常/.test(content)) {
      testInfo.annotations.push({
        type: '网站兼容性',
        description: 'DeepSeek 显示使用环境异常；页面加载不代表登录和对话可用。'
      })
      console.log(
        '网站兼容性：DeepSeek 显示使用环境异常，需在浏览器打开或人工验证登录。'
      )
    }
    await chat.screenshot({ path: testInfo.outputPath('deepseek-live.png') })
    console.log('DeepSeek 官网加载成功；未验证登录和发送对话。')
  } finally {
    await application?.close()
    await fs.rm(dataRoot, { recursive: true, force: true })
  }
})
