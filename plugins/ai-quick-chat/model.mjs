export const STORAGE_KEY = 'ai-quick-chat-state-v1'

/**
 * 校验用户网站地址，只允许无凭据的 HTTPS 地址。
 * @param {string} value 用户输入地址。
 * @returns {string} 规范化后的完整地址。
 * @throws {Error} 地址无效、不使用 HTTPS 或含凭据时抛错。
 */
export function normalizeUrl(value) {
  const url = new URL(value.trim())
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('请使用不含账号密码的 HTTPS 网站地址')
  }
  return url.href
}

/**
 * 判断地址是否适合保存为对话位置，排除跨站登录和常见认证回调。
 * @param {string} homepage 网站首页。
 * @param {string} candidate 导航后的完整地址。
 * @returns {boolean} 可保存时为 true。
 */
export function canRememberUrl(homepage, candidate) {
  try {
    const url = new URL(normalizeUrl(candidate))
    return (
      url.origin === new URL(homepage).origin &&
      !/(?:^|\/)(?:login|signin|sign-in|auth|oauth|oauth2|callback)(?:\/|$)/i.test(
        url.pathname
      ) &&
      !['code', 'access_token', 'id_token', 'ticket'].some((key) =>
        url.searchParams.has(key)
      )
    )
  } catch {
    return false
  }
}

/**
 * 创建默认网站和窗口偏好。
 * @returns {object} 默认配置。
 */
export function createState() {
  return {
    version: 1,
    defaultSiteId: 'deepseek',
    pinned: false,
    sites: [
      {
        id: 'deepseek',
        name: 'DeepSeek',
        homepage: 'https://chat.deepseek.com/',
        lastUrl: 'https://chat.deepseek.com/'
      }
    ]
  }
}

/**
 * 规范化已保存的数据，丢弃损坏的网站项并修复失效默认项。
 * @param {unknown} stored 数据库中的配置。
 * @returns {object} 可使用的网站配置。
 */
export function restoreState(stored) {
  if (!stored || stored.version !== 1 || !Array.isArray(stored.sites))
    return createState()
  const sites = []
  for (const site of stored.sites) {
    try {
      if (
        !site ||
        typeof site.id !== 'string' ||
        !/^[a-zA-Z0-9-]+$/.test(site.id) ||
        typeof site.name !== 'string' ||
        !site.name.trim() ||
        sites.some((item) => item.id === site.id)
      )
        continue
      const homepage = normalizeUrl(site.homepage)
      sites.push({
        id: site.id,
        name: site.name.trim().slice(0, 30),
        homepage,
        lastUrl: canRememberUrl(homepage, site.lastUrl)
          ? site.lastUrl
          : homepage
      })
    } catch {
      // 单条配置损坏不影响其他网站和登录分区。
    }
  }
  if (!sites.length) return createState()
  return {
    version: 1,
    sites,
    pinned: stored.pinned === true,
    defaultSiteId: sites.some((site) => site.id === stored.defaultSiteId)
      ? stored.defaultSiteId
      : sites[0].id
  }
}

/**
 * 根据运行环境和稳定网站 ID 生成持久化分区。
 * @param {string} siteId 稳定网站 ID。
 * @param {boolean} development 是否为开发版。
 * @returns {string} 与正式版隔离的持久化分区名称。
 */
export function sitePartition(siteId, development) {
  return `persist:muliminty-ai-quick-chat${development ? '__dev' : ''}:site:${siteId}`
}
