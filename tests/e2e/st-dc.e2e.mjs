import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { startFixtureServer } from './server.mjs';

const require = createRequire(import.meta.url);

function loadPlaywright() {
  const home = process.env.HOME || os.homedir();
  const candidates = [
    process.env.PLAYWRIGHT_DRIVER_PATH,
    'playwright',
    'playwright-core',
    path.join(home, '.local/lib/python3.10/site-packages/playwright/driver/package'),
    path.join(home, '.local/lib/python3.11/site-packages/playwright/driver/package'),
    path.join(home, '.local/lib/python3.12/site-packages/playwright/driver/package'),
  ].filter(Boolean);
  for (const cand of candidates) {
    try {
      return require(cand);
    } catch {
      // 尝试下一个路径
    }
  }
  const linkDir = path.join(home, '.cache/ms-playwright/.links');
  if (fs.existsSync(linkDir)) {
    for (const entry of fs.readdirSync(linkDir)) {
      const target = fs.readFileSync(path.join(linkDir, entry), 'utf8').trim();
      try {
        return require(target);
      } catch {
        // 继续尝试
      }
    }
  }
  throw new Error('找不到本机 Playwright 模块');
}

const SCREENSHOT_DIR = process.env.STDC_SCREENSHOT_DIR || '';
if (SCREENSHOT_DIR) fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

async function snap(page, name) {
  if (!SCREENSHOT_DIR) return;
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, name), fullPage: false });
}

async function run() {
  const pw = loadPlaywright();
  const server = await startFixtureServer();
  const browser = await pw.chromium.launch({ headless: true });

  const results = [];
  async function step(name, fn) {
    await fn();
    results.push(`PASS: ${name}`);
    console.log(`✔ ${name}`);
  }

  try {
    // ===== 1. 桌机端 1440×900 完整测试 =====
    const pcCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await pcCtx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.goto(server.baseUrl, { waitUntil: 'networkidle' });
    await page.waitForSelector('#stdc-app');
    await page.waitForSelector('#stdc-chat-hero');
    await page.waitForSelector('.stdc-dm-row');

    await step('T1: 桌机端零报错启动 + 默认暗夜深灰(dark)三栏布局', async () => {
      assert.equal(errors.length, 0, `控制台错误: ${errors.join('; ')}`);
      const attrs = await page.evaluate(() => ({
        enabled: document.documentElement.dataset.stdcEnabled,
        theme: document.documentElement.dataset.stdcTheme,
        layout: document.documentElement.dataset.stdcLayout,
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        railBox: document.getElementById('stdc-rail').getBoundingClientRect(),
        sideBox: document.getElementById('stdc-sidebar').getBoundingClientRect(),
        sheldBox: document.getElementById('sheld').getBoundingClientRect(),
        headerBox: document.getElementById('stdc-chat-header').getBoundingClientRect(),
        visibleNativeToggles: Array.from(document.querySelectorAll('#top-settings-holder .drawer-toggle'))
          .filter((el) => getComputedStyle(el).display !== 'none' || el.getBoundingClientRect().height > 0).length,
        topBarDisplay: getComputedStyle(document.getElementById('top-bar')).display,
        dmRowNames: Array.from(document.querySelectorAll('.stdc-dm-row .stdc-dm-name')).map((el) => el.textContent),
        saveCountBadge: document.querySelector('.stdc-dm-row .stdc-save-count-pill')?.textContent || '',
        railCharCount: document.querySelectorAll('[data-rail-key^="char:"]').length,
        railHasUnstarredCll: Boolean(document.querySelector('[data-rail-key="char:cll.svg"]')),
        railToolCount: document.querySelectorAll('[data-rail-key^="tool:"]').length,
        railFolderCount: document.querySelectorAll('[data-rail-key^="tag:"], .stdc-rail-item--folder').length,
        yuwanRailBadge: document.querySelector('[data-rail-key="char:yuwan.svg"]')?.closest('.stdc-rail-item')?.querySelector('.stdc-rail-badge')?.textContent || '',
      }));
      assert.equal(attrs.enabled, 'on');
      assert.equal(attrs.theme, 'dark');
      assert.equal(attrs.layout, 'pc');
      assert.equal(attrs.overflow, false, '桌机端不允许横向滚动溢出');
      assert.equal(attrs.visibleNativeToggles, 0, '酒馆原生顶栏 #top-settings-holder 图标必须 100% 隐藏');
      assert.equal(attrs.topBarDisplay, 'none', '#top-bar 必须完全隐藏');
      assert.equal(attrs.dmRowNames.filter((n) => n === '鱼丸').length, 1, '近期对话必须按角色去重，不可重复刷屏同一角色');
      assert.equal(attrs.saveCountBadge, '2存档', '多存档角色应展示紧凑存档数胶囊');
      assert.equal(attrs.railCharCount, 3, '左侧轨道仅常驻已收藏角色，绝不镜像重复右侧全部近期角色');
      assert.equal(attrs.railHasUnstarredCll, false, '未收藏的近期对话角色绝不可重复塞进左侧轨道');
      assert.equal(attrs.railToolCount, 5, '左侧轨道应提供 5 个高频酒馆工作区直达圆钮（含角色卡管理）');
      assert.equal(attrs.railFolderCount, 0, '左侧轨道绝不可出现占位标签文件夹');
      assert.equal(attrs.yuwanRailBadge, '2', '已收藏多存档角色在左侧头像应显示红底存档数角标');
      const typo = await page.evaluate(() => ({
        scale: document.documentElement.style.getPropertyValue('--stdc-font-scale'),
        lh: document.documentElement.style.getPropertyValue('--stdc-line-height'),
        chatWidth: document.documentElement.dataset.stdcChatWidth,
        mesWidth: document.querySelector('#chat .mes')?.getBoundingClientRect().width || 9999,
      }));
      assert.equal(typo.scale, '1', '首次安装默认字号缩放应为 100%');
      assert.equal(typo.lh, '1.62', '首次安装默认行高应为 1.62');
      assert.equal(typo.chatWidth, 'cozy', '默认应启用舒适窄版阅读栏宽');
      assert.ok(typo.mesWidth <= 720, `桌机舒适窄版栏宽应 <=720px，实测=${typo.mesWidth}`);
      assert.equal(Math.round(attrs.railBox.width), 72);
      assert.equal(Math.round(attrs.sideBox.width), 248);
      assert.equal(Math.round(attrs.sheldBox.x), 320);
      assert.equal(Math.round(attrs.headerBox.x), 320);
      await snap(page, 'desktop-dark.png');
    });

    await step('T2: Discord Cozy 消息流、日期分隔线、连续消息归组与中文时间 + 胶囊输入栏', async () => {
      const chatStats = await page.evaluate(() => ({
        heroTitle: document.querySelector('#stdc-chat-hero .stdc-hero-title')?.textContent,
        heroAvBox: document.querySelector('#stdc-chat-hero .stdc-avatar')?.getBoundingClientRect(),
        dividers: Array.from(document.querySelectorAll('.stdc-date-divider span')).map((e) => e.textContent),
        groupedCount: document.querySelectorAll('#chat .mes.stdc-mes-grouped').length,
        roleBadges: document.querySelectorAll('#chat .stdc-role-badge').length,
        timeSample: document.querySelector('#chat .stdc-time-badge')?.textContent,
        placeholder: document.getElementById('send_textarea')?.getAttribute('placeholder'),
        jumpDisplay: getComputedStyle(document.getElementById('stdc-jump-bottom')).display,
        stopDisplay: getComputedStyle(document.getElementById('mes_stop')).display,
        formHeight: document.getElementById('send_form')?.getBoundingClientRect().height,
        quoteColor: getComputedStyle(document.querySelector('#chat .mes_text q')).color,
        bodyColor: getComputedStyle(document.querySelector('#chat .mes_text')).color,
        placeholderAlign: getComputedStyle(document.getElementById('send_textarea')).textAlign,
      }));
      assert.equal(chatStats.heroTitle, '鱼丸');
      assert.equal(Math.round(chatStats.heroAvBox.width), 80, 'Hero 头像必须为 80×80');
      assert.deepEqual(chatStats.dividers, ['2026年2月12日', '2026年2月13日']);
      assert.equal(chatStats.groupedCount, 1, '同角色 1 分钟内连发应自动归组');
      assert.ok(chatStats.roleBadges >= 3);
      assert.match(chatStats.timeSample, /2026\/02\/12/);
      assert.equal(chatStats.placeholder, '发送消息给 鱼丸');
      assert.equal(chatStats.jumpDisplay, 'none', '处于聊天底部时回到底部胶囊必须隐藏');
      assert.equal(chatStats.stopDisplay, 'none', '空闲态无内联样式的 #mes_stop 必须隐藏');
      assert.ok(chatStats.formHeight <= 56, `空胶囊输入栏高度应紧致单行 (<=56px)，实测=${chatStats.formHeight}`);
      assert.notEqual(chatStats.quoteColor, 'rgb(111, 133, 253)', '旧主题刺眼蓝色引号不可渗入正文');
      assert.notEqual(chatStats.quoteColor, chatStats.bodyColor, `角色台词必须具备独立高亮配色 (body=${chatStats.bodyColor}, quote=${chatStats.quoteColor})`);
      assert.equal(chatStats.placeholderAlign, 'left', '输入框文本与占位符必须左对齐');
    });

    await step('T3: 左侧轨道进入收藏角色 -> 显示 #存档频道 与 └分支树并可切换', async () => {
      await page.click('[data-rail-key="char:yuwan.svg"]');
      await page.waitForSelector('.stdc-channel-row');
      await page.waitForSelector('.stdc-branch-row');

      const branchText = await page.textContent('.stdc-branch-row .stdc-branch-name');
      assert.match(branchText, /Branch #1/);

      await page.click('.stdc-branch-row');
      await page.waitForFunction(() =>
        document.querySelector('#stdc-chat-header .stdc-header-sub')?.textContent?.includes('Branch #1'),
      );
    });

    await step('T4: 群聊服务器支持 #频道 + main_chat └子串并展示成员', async () => {
      await page.click('[data-rail-key="group:grp-cafe-01"]');
      await page.waitForSelector('.stdc-channel-row');
      await page.waitForSelector('.stdc-branch-row');
      const childName = await page.textContent('.stdc-branch-row .stdc-branch-name');
      assert.equal(childName.trim(), '德州扑克-508桌');
      const membersCount = await page.locator('.stdc-member-mini').count();
      assert.equal(membersCount, 3);
    });

    await step('T5: 私信全文检索返回高亮片段', async () => {
      await page.click('[data-rail-key="dm"]');
      await page.waitForSelector('.stdc-dm-search-input');
      await page.fill('.stdc-dm-search-input', '热汤');
      await page.waitForSelector('.stdc-search-hit');
      const hitText = await page.textContent('.stdc-search-hit');
      assert.equal(hitText, '热汤');
      await page.fill('.stdc-dm-search-input', '');
    });

    await step('T6: 桌机右侧资料栏展开、作者注释实时双向同步与主题切换 (Light)', async () => {
      await page.click('button[aria-label="切换角色资料栏"]');
      await page.waitForFunction(() => document.documentElement.dataset.stdcInspector === 'open');
      // 切到「对话与注释」tab 修改作者注释
      await page.click('.stdc-profile-tab:has-text("对话与注释")');
      await page.waitForSelector('.stdc-note-textarea');
      await page.fill('.stdc-note-textarea', '已由 Discord 资料栏实时更新的作者注释');
      const synced = await page.evaluate(() => document.getElementById('extension_floating_prompt').value);
      assert.equal(synced, '已由 Discord 资料栏实时更新的作者注释');

      // 切换主题 dark -> onyx -> light
      await page.click('button[aria-label*="切换主题"]');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.stdcTheme), 'onyx');
      await page.click('button[aria-label*="切换主题"]');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.stdcTheme), 'light');
      await page.waitForTimeout(240); // 等待主题过渡动画完全结束再截屏
      await snap(page, 'desktop-light-inspector.png');

      // 切回 dark 保持整洁
      await page.click('button[aria-label*="切换主题"]');
      assert.equal(await page.evaluate(() => document.documentElement.dataset.stdcTheme), 'dark');
    });

    await step('T7: 全屏用户设置承载原生抽屉 + 无遮挡验证 + 100% 可逆 DOM 归还验证', async () => {
      await page.click('#stdc-user-dock button[aria-label="打开用户设置"]');
      await page.waitForSelector('#stdc-settings-layer:not([hidden])');
      await page.waitForTimeout(100);
      const settingsTopHit = await page.evaluate(() => {
        const el = document.elementFromPoint(800, 450);
        return Boolean(el?.closest('#stdc-settings-layer'));
      });
      assert.equal(settingsTopHit, true, '全屏用户设置主区域必须位于 #sheld 之上，不可被遮挡');
      await snap(page, 'desktop-settings.png');

      // 挂载 #rm_api_block
      await page.click('[data-settings-tab="api"]');
      const apiHosted = await page.evaluate(() => {
        const el = document.getElementById('rm_api_block');
        return Boolean(el.closest('.stdc-settings-native-stage')) && getComputedStyle(el).display !== 'none';
      });
      assert.equal(apiHosted, true, '#rm_api_block 应被可见挂载至设置舞台');

      // 切换至 #WorldInfo，验证 #rm_api_block 已归还至原 .drawer 父节点，且独立前端世界书看板正常工作
      await page.click('[data-settings-tab="worldinfo"]');
      const swapCheck = await page.evaluate(() => ({
        apiParent: document.getElementById('rm_api_block').parentElement.id,
        wiHosted: Boolean(document.getElementById('WorldInfo').closest('.stdc-settings-native-stage')),
        wiDashCards: document.querySelectorAll('.stdc-wi-dash .stdc-wi-card').length,
        wiGlobalPills: Array.from(document.querySelectorAll('.stdc-wi-dash .stdc-wi-pill')).map((el) => el.textContent),
        wiBookCount: document.querySelectorAll('.stdc-wi-book-btn').length,
      }));
      assert.equal(swapCheck.apiParent, 'sys-settings-drawer');
      assert.equal(swapCheck.wiHosted, true);
      assert.equal(swapCheck.wiDashCards, 1, '世界书页应渲染紧凑合体总览看板（生效条 + 全部世界书）');
      assert.ok(swapCheck.wiGlobalPills.some((t) => t.includes('都市雨夜设定集')));
      assert.equal(swapCheck.wiBookCount, 3);
      // 点击书名卡片切换原生 #world_editor_select
      await page.click('.stdc-wi-book-btn:has-text("星港编年史")');
      assert.equal(await page.evaluate(() => document.getElementById('world_editor_select').value), '1');

      // 按 ESC 关闭设置，验证全部原生抽屉回到原始父节点
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.getElementById('stdc-settings-layer').hidden === true);
      const afterClose = await page.evaluate(() => ({
        wiParent: document.getElementById('WorldInfo').parentElement.id,
        apiParent: document.getElementById('rm_api_block').parentElement.id,
      }));
      assert.equal(afterClose.wiParent, 'WI-SP-button');
      assert.equal(afterClose.apiParent, 'sys-settings-drawer');
    });

    await step('T8: 底部用户 Dock 快速切换人设', async () => {
      await page.click('.stdc-dock-profile');
      await page.waitForSelector('.stdc-persona-popover');
      await page.click('.stdc-persona-popover .stdc-popover-item:has-text("夜间观察员")');
      await page.waitForFunction(() =>
        document.querySelector('.stdc-dock-name')?.textContent === '夜间观察员',
      );
    });

    assert.equal(errors.length, 0, `桌机端运行过程出现报错: ${errors.join('; ')}`);
    await pcCtx.close();

    // ===== 2. 手机端 390×844 双窗格 1:1 复刻验收 =====
    const mobileCtx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const mPage = await mobileCtx.newPage();
    await mPage.route(/^https:\/\/(cdn\.jsdelivr\.net|fonts\.googleapis\.com)\//, (route) =>
      route.fulfill({ status: 200, contentType: 'text/css', body: '/* offline test stub */' }),
    );
    const mErrors = [];
    mPage.on('pageerror', (e) => mErrors.push(`pageerror: ${e.message}`));
    mPage.on('console', (msg) => {
      if (msg.type() === 'error') mErrors.push(`console.error: ${msg.text()}`);
    });

    await mPage.goto(server.baseUrl, { waitUntil: 'networkidle' });
    await mPage.waitForSelector('#stdc-app');
    await mPage.waitForSelector('.stdc-dm-row');

    await step('T9: 手机端默认纯黑(Onyx)双窗格 Hub、20px 圆角面板与悬浮全宽用户 Dock', async () => {
      const mInfo = await mPage.evaluate(() => ({
        theme: document.documentElement.dataset.stdcTheme,
        layout: document.documentElement.dataset.stdcLayout,
        pane: document.documentElement.dataset.stdcMobilePane,
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        sidebarRadius: getComputedStyle(document.getElementById('stdc-sidebar')).borderTopLeftRadius,
        dockBox: document.getElementById('stdc-user-dock').getBoundingClientRect(),
      }));
      assert.equal(mInfo.theme, 'onyx');
      assert.equal(mInfo.layout, 'mobile');
      assert.equal(mInfo.pane, 'hub');
      assert.equal(mInfo.overflow, false);
      assert.equal(mInfo.sidebarRadius, '24px');
      assert.ok(mInfo.dockBox.width >= 360, `手机底部 Dock 应为全宽悬浮条，实测=${mInfo.dockBox.width}`);
      await snap(mPage, 'mobile-hub-onyx.png');

      // 直接点击左侧轨道 API 快捷圆钮 -> 校验 FontAwesome 字体未被覆写 + connection_profiles 全宽不挤扁
      await mPage.click('[data-rail-key="tool:api"]');
      await mPage.waitForSelector('#stdc-settings-layer:not([hidden]) #rm_api_block');
      const apiCheck = await mPage.evaluate(() => {
        const iconBtn = document.getElementById('create_connection_profile');
        const keyBtn = document.querySelector('.manage-api-keys');
        const profileSelect = document.getElementById('connection_profiles');
        const connectBtn = document.getElementById('api_button_openai');
        const profileHeading = document.querySelector('#rm_api_block h3');
        return {
          iconFont: getComputedStyle(iconBtn).fontFamily,
          iconRadius: getComputedStyle(iconBtn).borderRadius,
          keyFont: getComputedStyle(keyBtn).fontFamily,
          selectWidth: profileSelect.getBoundingClientRect().width,
          headingGap: profileSelect.getBoundingClientRect().top - profileHeading.getBoundingClientRect().bottom,
          connectBg: getComputedStyle(connectBtn).backgroundColor,
        };
      });
      assert.match(apiCheck.iconFont, /Font Awesome/i, `图标按钮必须保留 Font Awesome 字体，实测=${apiCheck.iconFont}`);
      assert.match(apiCheck.keyFont, /Font Awesome/i, `密钥图标按钮必须保留 Font Awesome 字体，实测=${apiCheck.keyFont}`);
      assert.equal(apiCheck.iconRadius, '50%', '纯图标按钮应渲染为柔和圆形而非尖角方块');
      assert.ok(apiCheck.selectWidth >= 260, `连接配置下拉框必须独立占满整行 (>=260px)，实测=${apiCheck.selectWidth}`);
      assert.ok(apiCheck.headingGap >= 4, `连接配置标题与下拉框必须有正向间距，绝不可重叠 (实测=${apiCheck.headingGap})`);
      await snap(mPage, 'mobile-api-onyx.png');
      await mPage.click('.stdc-settings-esc');
      await mPage.waitForSelector('#stdc-settings-layer[hidden]', { state: 'attached' });
    });

    await step('T10: 手机端点击左侧服务器进入 #频道树，再进入独立聊天页与底部抽屉资料卡', async () => {
      await mPage.click('[data-rail-key="group:grp-cafe-01"]');
      await mPage.waitForSelector('.stdc-branch-row');
      const chPreviewCheck = await mPage.evaluate(() => ({
        rootPreview: document.querySelector('.stdc-channel-row .stdc-channel-preview')?.textContent?.trim() || '',
        branchPreview: document.querySelector('.stdc-branch-row .stdc-branch-preview')?.textContent?.trim() || '',
      }));
      assert.ok(chPreviewCheck.rootPreview.includes('星际咖啡馆'), `存档频道必须显示最近一则消息，实测=${chPreviewCheck.rootPreview}`);
      assert.ok(chPreviewCheck.branchPreview.includes('全下'), `分支频道也应显示最近一则消息，实测=${chPreviewCheck.branchPreview}`);
      await snap(mPage, 'mobile-channels-onyx.png');

      await mPage.click('.stdc-channel-row');
      await mPage.waitForFunction(() => document.documentElement.dataset.stdcMobilePane === 'chat');
      await mPage.waitForTimeout(260); // 等待滑入动画结束以便截屏准确
      const mChatCheck = await mPage.evaluate(() => {
        const chatBox = document.getElementById('chat').getBoundingClientRect();
        const aiMes = document.querySelector('#chat .mes[is_user="false"]');
        const aiTextBox = aiMes?.querySelector('.mes_text')?.getBoundingClientRect();
        const userMes = document.querySelector('#chat .mes[is_user="true"]');
        const userBlockBox = userMes?.querySelector('.mes_block')?.getBoundingClientRect();
        const userAvatarBox = userMes?.querySelector('.mesAvatarWrapper')?.getBoundingClientRect();
        const userNameHidden = userMes
          ? getComputedStyle(userMes.querySelector('.name_text')).display === 'none'
          : false;
        const qEl = document.querySelector('#chat .mes[is_user="false"] .mes_text q');
        const bodyEl = qEl?.closest('.mes_text');
        const headerTopHit = Boolean(document.elementFromPoint(195, 24)?.closest('#stdc-chat-header'));
        const toastEl = document.querySelector('#toast-container > .toast');
        if (toastEl) toastEl.hidden = false;
        const toastStyle = toastEl ? getComputedStyle(toastEl) : null;
        const toastBox = toastEl ? toastEl.getBoundingClientRect() : null;
        return {
          topTogglesVisible: Array.from(document.querySelectorAll('#top-settings-holder .drawer-toggle'))
            .filter((el) => getComputedStyle(el).display !== 'none' || el.getBoundingClientRect().height > 0).length,
          stopDisplay: getComputedStyle(document.getElementById('mes_stop')).display,
          formHeight: document.getElementById('send_form').getBoundingClientRect().height,
          headerTopHit,
          aiLeftMargin: aiTextBox ? Math.round(aiTextBox.left - chatBox.left) : 999,
          aiRightMargin: aiTextBox ? Math.round(chatBox.right - aiTextBox.right) : 999,
          regenVisible: Boolean(document.querySelector('#chat .mes .stdc-mes-act-btn.is-regen')?.getBoundingClientRect().height > 0),
          regenText: document.querySelector('#chat .mes .stdc-mes-act-btn.is-regen')?.textContent?.trim() || '',
          userDeleteVisible: Boolean(userMes?.querySelector('.stdc-mes-act-btn.is-danger')?.getBoundingClientRect().height > 0),
          userRightAligned: Boolean(
            userBlockBox && userAvatarBox &&
            userAvatarBox.left > userBlockBox.left &&
            userBlockBox.left >= chatBox.left + 40
          ),
          userNameHidden,
          quoteDistinct: Boolean(qEl && bodyEl && getComputedStyle(qEl).color !== getComputedStyle(bodyEl).color),
          softProseColor: bodyEl ? getComputedStyle(bodyEl).color : '',
          toastDiscordStyled: Boolean(
            toastStyle &&
            toastStyle.backgroundImage === 'none' &&
            toastStyle.backgroundColor !== 'rgb(64, 146, 170)' &&
            parseFloat(toastStyle.borderRadius) >= 14
          ),
          toastFitsViewport: Boolean(toastBox && toastBox.left >= 8 && toastBox.right <= window.innerWidth - 8 && toastBox.top >= 56),
        };
      });
      assert.equal(mChatCheck.topTogglesVisible, 0, '手机端聊天页绝对不可露出原生顶栏图标');
      assert.equal(mChatCheck.stopDisplay, 'none', '手机端空闲态不可露出红色停止按钮');
      assert.ok(mChatCheck.formHeight <= 56, `手机端输入栏必须单行紧致 (<=56px)，实测=${mChatCheck.formHeight}`);
      assert.equal(mChatCheck.headerTopHit, true, '手机端顶部标题栏必须位于最上层且可点击');
      assert.ok(mChatCheck.aiLeftMargin >= 18 && mChatCheck.aiLeftMargin <= 26, `舒适窄版手机端左右留白应为 18-26px，实测 left=${mChatCheck.aiLeftMargin}`);
      assert.ok(mChatCheck.aiRightMargin >= 18 && mChatCheck.aiRightMargin <= 26, `舒适窄版手机端右侧留白应与左侧对称，实测 right=${mChatCheck.aiRightMargin}`);
      assert.equal(mChatCheck.regenVisible, true, '最后一条 AI 回复必须直接可见重生成圆圈图标按钮');
      assert.equal(mChatCheck.regenText, '', '重生成按钮仅显示纯图标，不加冗余文字标签');
      assert.equal(mChatCheck.userDeleteVisible, true, '用户消息下方必须直接可见删除按钮');
      assert.equal(mChatCheck.userRightAligned, true, '一问一答模式下用户气泡应靠右排布');
      assert.equal(mChatCheck.userNameHidden, true, '用户气泡不应显示用户名称');
      assert.equal(mChatCheck.quoteDistinct, true, '角色台词应渲染独立高亮颜色');
      assert.equal(mChatCheck.softProseColor, 'rgb(207, 212, 220)', `Onyx 默认正文应采用护眼柔和灰白，实测=${mChatCheck.softProseColor}`);
      assert.equal(mChatCheck.toastDiscordStyled, true, '弹出消息通知 (toastr) 必须切换为 Discord 卡片样式');
      assert.equal(mChatCheck.toastFitsViewport, true, '手机端弹出通知必须完整落在顶栏下方与视口边界内，绝不可右侧溢出');
      // 校验原生楼层号 / 生成计时器 / 符元数完整可见，并实时响应 body.no-* 开关
      const metaCheck = await mPage.evaluate(() => {
        const lastAi = document.querySelector('#chat .mes[is_user="false"]:last-of-type');
        const userMes = document.querySelector('#chat .mes[is_user="true"]');
        const aiMeta = lastAi?.querySelector(':scope > .stdc-mes-meta');
        const aiId = aiMeta?.querySelector('.mesIDDisplay');
        const aiTimer = aiMeta?.querySelector('.mes_timer');
        const aiTokens = aiMeta?.querySelector('.tokenCounterDisplay');
        const userTimer = userMes?.querySelector(':scope > .stdc-mes-meta .mes_timer');
        const userTokens = userMes?.querySelector(':scope > .stdc-mes-meta .tokenCounterDisplay');
        const initial = {
          aiMetaVisible: Boolean(aiMeta && aiMeta.getBoundingClientRect().height > 0),
          aiIdText: aiId?.textContent?.trim(),
          aiTimerText: aiTimer?.textContent?.trim(),
          aiTimerVisible: Boolean(aiTimer && aiTimer.getBoundingClientRect().width > 0 && aiTimer.getBoundingClientRect().height > 0),
          aiTokensText: aiTokens?.textContent?.trim(),
          aiTokensVisible: Boolean(aiTokens && aiTokens.getBoundingClientRect().width > 0 && aiTokens.getBoundingClientRect().height > 0),
          userEmptyTimerHidden: Boolean(userTimer && getComputedStyle(userTimer).display === 'none'),
          userTokensVisible: Boolean(userTokens && userTokens.getBoundingClientRect().width > 0),
        };
        document.body.classList.add('no-timer');
        const timerHiddenWhenDisabled = getComputedStyle(aiTimer).display === 'none'
          && getComputedStyle(aiTokens).display !== 'none';
        document.body.classList.add('no-mesIDDisplay', 'no-tokenCount');
        const metaCollapsedWhenAllOff = getComputedStyle(aiMeta).display === 'none';
        document.body.classList.remove('no-timer', 'no-mesIDDisplay', 'no-tokenCount');
        return { ...initial, timerHiddenWhenDisabled, metaCollapsedWhenAllOff };
      });
      assert.equal(metaCheck.aiMetaVisible, true, 'AI 消息底部应渲染楼层/计时/符元信息行');
      assert.equal(metaCheck.aiTimerText, '14.2s', `生成计时器文本应保持酒馆原生值，实测=${metaCheck.aiTimerText}`);
      assert.equal(metaCheck.aiTimerVisible, true, '生成计时器必须清晰可见');
      assert.equal(metaCheck.aiTokensText, '842t', `符元数文本应保持酒馆原生值，实测=${metaCheck.aiTokensText}`);
      assert.equal(metaCheck.aiTokensVisible, true, '符元数必须清晰可见');
      assert.equal(metaCheck.userEmptyTimerHidden, true, '无计时器的用户消息不可显示空白计时胶囊');
      assert.equal(metaCheck.userTokensVisible, true, '用户消息符元数应可见');
      assert.equal(metaCheck.timerHiddenWhenDisabled, true, '关闭计时器开关 (body.no-timer) 时仅隐藏计时器并保留符元数');
      assert.equal(metaCheck.metaCollapsedWhenAllOff, true, '全部开关关闭时信息行必须彻底折叠为 display:none');

      // 滚动到底部，确认最后一条 AI 回复的「重生 / ‹ 1/3 › / 编辑 / 删除」完整露在输入框上方不被遮挡
      await mPage.evaluate(() => {
        const chatEl = document.getElementById('chat');
        chatEl.scrollTop = chatEl.scrollHeight;
      });
      await mPage.waitForTimeout(80);
      const regenClearance = await mPage.evaluate(() => {
        const regenBox = document.querySelector('#chat .mes .stdc-mes-act-btn.is-regen').getBoundingClientRect();
        const formBox = document.getElementById('form_sheld').getBoundingClientRect();
        return formBox.top - regenBox.bottom;
      });
      assert.ok(regenClearance >= 16, `最后一条 AI 回复的重生成按钮必须完整高于底部输入框 (>=16px)，实测=${regenClearance}`);
      await snap(mPage, 'mobile-chat-onyx.png');

      // 点开「⋯」验证弹出干净的 Discord 垂直菜单，且不包含已重复的「编辑 / 复制」
      await mPage.click('#chat .mes[is_user="false"]:last-of-type .stdc-mes-act-more');
      await mPage.waitForSelector('.stdc-more-menu .stdc-more-item');
      const moreLabels = await mPage.evaluate(() =>
        Array.from(document.querySelectorAll('.stdc-more-menu .stdc-more-item')).map((el) => el.textContent.trim()),
      );
      assert.ok(moreLabels.includes('创建分支'), `「⋯」菜单应包含「创建分支」，实测=${moreLabels.join(',')}`);
      assert.equal(moreLabels.some((t) => t.includes('复制') || t.includes('编辑')), false, `「⋯」菜单不可重复出现编辑或复制，实测=${moreLabels.join(',')}`);
      await snap(mPage, 'mobile-more-menu-onyx.png');
      await mPage.keyboard.press('Escape');

      // 校验底部输入胶囊在生成态（显示停止按钮）的像素级垂直居中与新停止按钮样式
      const composerCenter = await mPage.evaluate(() => {
        const stopBtn = document.getElementById('mes_stop');
        const sendBtn = document.getElementById('send_but');
        stopBtn.style.display = 'flex';
        sendBtn.classList.add('displayNone');
        const formRect = document.getElementById('send_form').getBoundingClientRect();
        const midY = formRect.top + formRect.height / 2;
        const delta = (id) => {
          const r = document.getElementById(id).getBoundingClientRect();
          return Math.abs((r.top + r.height / 2) - midY);
        };
        const stopInnerDisplay = getComputedStyle(stopBtn.querySelector('i')).display;
        const stopAfter = getComputedStyle(stopBtn, '::after');
        return {
          optDelta: delta('options_button'),
          extDelta: delta('extensionsMenuButton'),
          taDelta: delta('send_textarea'),
          stopDelta: delta('mes_stop'),
          stopInnerDisplay,
          stopAfterW: stopAfter.width,
        };
      });
      assert.ok(composerCenter.optDelta <= 1, `左侧菜单按钮必须垂直居中 (delta=${composerCenter.optDelta})`);
      assert.ok(composerCenter.extDelta <= 1, `扩展按钮必须垂直居中 (delta=${composerCenter.extDelta})`);
      assert.ok(composerCenter.taDelta <= 1, `输入框必须垂直居中 (delta=${composerCenter.taDelta})`);
      assert.ok(composerCenter.stopDelta <= 1, `停止生成按钮必须垂直居中 (delta=${composerCenter.stopDelta})`);
      assert.equal(composerCenter.stopInnerDisplay, 'none', '旧版双重圆环 fa-circle-stop 图标必须隐藏');
      assert.equal(composerCenter.stopAfterW, '11px', '停止按钮中央应渲染 11px 锐利圆角方块');
      await snap(mPage, 'mobile-composer-stop-onyx.png');
      await mPage.evaluate(() => {
        document.getElementById('mes_stop').style.display = '';
        document.getElementById('send_but').classList.remove('displayNone');
      });

      // 实测点击 AI 重生成图标与用户消息「删除」按钮真实生效
      await mPage.click('#chat .mes .stdc-mes-act-btn.is-regen');
      assert.equal(await mPage.evaluate(() => window.__mockRegenCount), 1, '点击重生成图标应触发酒馆原生 #option_regenerate');
      const beforeCount = await mPage.locator('#chat .mes').count();
      await mPage.click('#chat .mes[is_user="true"] .stdc-mes-act-btn.is-danger');
      await mPage.waitForFunction((expected) => document.querySelectorAll('#chat .mes').length === expected, beforeCount - 1);

      await mPage.evaluate(() => {
        const t = document.querySelector('#toast-container > .toast');
        if (t) t.hidden = true;
      });

      // 点击聊天页顶栏头像打开 Bottom Sheet 资料卡并校验无遮挡
      await mPage.click('.stdc-header-identity');
      await mPage.waitForFunction(() => document.documentElement.dataset.stdcMobilePane === 'inspector');
      await mPage.waitForTimeout(280);
      const sheetTopHit = await mPage.evaluate(() => {
        const el = document.elementFromPoint(195, 600);
        return Boolean(el?.closest('#stdc-inspector'));
      });
      assert.equal(sheetTopHit, true, '手机端底部抽屉资料卡必须位于 #sheld 之上');
      await snap(mPage, 'mobile-sheet-onyx.png');

      // 点遮罩关闭资料卡，再点返回箭头回到 Hub
      await mPage.click('#stdc-inspector-backdrop', { position: { x: 195, y: 40 } });
      await mPage.waitForFunction(() => document.documentElement.dataset.stdcMobilePane === 'chat');
      await mPage.click('.stdc-mobile-back');
      await mPage.waitForFunction(() => document.documentElement.dataset.stdcMobilePane === 'hub');

      // 打开手机端世界书设置页并验证无原生顶栏遮挡 + 独立看板渲染
      await mPage.click('#stdc-user-dock button[aria-label="打开用户设置"]');
      await mPage.waitForSelector('#stdc-settings-layer:not([hidden])');
      await mPage.click('[data-settings-tab="worldinfo"]');
      await mPage.waitForSelector('.stdc-wi-dash');
      const mWiCheck = await mPage.evaluate(() => ({
        topTogglesVisible: Array.from(document.querySelectorAll('#top-settings-holder .drawer-toggle'))
          .filter((el) => getComputedStyle(el).display !== 'none' || el.getBoundingClientRect().height > 0).length,
        settingsTopHit: Boolean(document.elementFromPoint(195, 24)?.closest('#stdc-settings-layer')),
        bookButtons: document.querySelectorAll('.stdc-wi-book-btn').length,
        popupAboveGlobal: document.getElementById('world_popup').getBoundingClientRect().top
          < document.getElementById('wiTopBlock').getBoundingClientRect().top,
        compactBtnHeight: document.getElementById('world_popup_new').getBoundingClientRect().height,
      }));
      assert.equal(mWiCheck.topTogglesVisible, 0, '手机端设置页不可出现酒馆原生顶栏图标');
      assert.equal(mWiCheck.settingsTopHit, true, '手机端设置顶栏不可被原生顶栏遮挡');
      assert.equal(mWiCheck.bookButtons, 3, '世界书独立看板应渲染全部 3 本世界书');
      assert.equal(mWiCheck.popupAboveGlobal, true, '世界书编辑设置栏必须紧贴条目最上方，位于全局激活设置之前');
      assert.ok(mWiCheck.compactBtnHeight <= 32, `世界书工具栏小图标应压缩至 <=32px，实测=${mWiCheck.compactBtnHeight}`);

      // 点击一本世界书并验证角色简介抽屉 (#stdc-inspector) 绝对不会从底部探出或导致根页面滚动
      await mPage.click('.stdc-wi-book-btn:has-text("星港编年史")');
      await mPage.waitForTimeout(180);
      const wiSelectSafe = await mPage.evaluate(() => {
        const insp = document.getElementById('stdc-inspector');
        const inspRect = insp.getBoundingClientRect();
        const orderInput = document.querySelector('#WorldInfo .world_entry input[name="order"]');
        return {
          scrollY: window.scrollY,
          inspDisplay: getComputedStyle(insp).display,
          inspHeight: inspRect.height,
          orderPadLeft: orderInput ? parseFloat(getComputedStyle(orderInput).paddingLeft) : 99,
        };
      });
      assert.equal(wiSelectSafe.scrollY, 0, '点击世界书绝不可滚动根窗口');
      assert.equal(wiSelectSafe.inspDisplay, 'none', '设置页开启时 #stdc-inspector 必须完全隐藏 (display: none)');
      assert.equal(wiSelectSafe.inspHeight, 0, '点击世界书后 #stdc-inspector 绝不可从底部探出');
      assert.ok(wiSelectSafe.orderPadLeft <= 6, `世界书四位数字框内边距应紧凑防截断，实测=${wiSelectSafe.orderPadLeft}`);

      // 校验世界书批量管理：勾选 1 本 -> 批量删除（二次确认） -> 列表实时移除
      await mPage.click('.stdc-wi-head-actions button:has-text("批量管理")');
      await mPage.click('[data-wi-book="旧书店人物志"]');
      await mPage.click('.stdc-wi-batch-btn.is-danger');
      await mPage.click('.stdc-wi-batch-btn.is-confirm');
      await mPage.waitForFunction(() => document.querySelectorAll('.stdc-wi-book-btn').length === 2);
      await snap(mPage, 'mobile-worldinfo-onyx.png');

      // 校验外观与布局页：滚动到中下部修改字体与台词颜色后，滚动位置必须原地停留绝不回顶
      await mPage.click('[aria-label="返回设置分类"]');
      await mPage.click('[data-settings-tab="appearance"]');
      await mPage.waitForSelector('.stdc-font-card[data-font-preset="wenkai"]');
      const scrollBefore = await mPage.evaluate(() => {
        const stageScroll = document.querySelector('.stdc-settings-stage');
        const fontEl = document.querySelector('.stdc-font-grid');
        stageScroll.scrollTop = Math.max(0, fontEl.offsetTop - 96);
        return stageScroll.scrollTop;
      });
      await mPage.click('.stdc-font-card[data-font-preset="wenkai"]');
      await mPage.click('.stdc-quote-chip[data-quote-preset="mint"]');
      const fontCheck = await mPage.evaluate(() => ({
        fontAttr: document.documentElement.dataset.stdcChatFont,
        quoteAttr: document.documentElement.dataset.stdcQuote,
        fontCount: document.querySelectorAll('.stdc-font-card').length,
        webfontInjected: Boolean(document.getElementById('stdc-webfont-wenkai')),
        scrollAfter: document.querySelector('.stdc-settings-stage').scrollTop,
      }));
      assert.equal(fontCheck.fontAttr, 'wenkai');
      assert.equal(fontCheck.quoteAttr, 'mint');
      assert.equal(fontCheck.fontCount, 7, '应提供 7 款中文字体预设');
      assert.equal(fontCheck.webfontInjected, true, '选中霞鹜文楷应按需注入 webfont 样式表');
      assert.equal(fontCheck.scrollAfter, scrollBefore, `修改外观设置绝不可跳回顶部 (before=${scrollBefore}, after=${fontCheck.scrollAfter})`);
      await mPage.waitForTimeout(100);
      await snap(mPage, 'mobile-appearance-fonts-onyx.png');

      // 校验预设管理页：紧凑纯图标按钮 + 点击提示词条目弹出 #completion_prompt_manager_popup 且位于设置层之上
      await mPage.click('[aria-label="返回设置分类"]');
      await mPage.click('[data-settings-tab="presets"]');
      await mPage.waitForSelector('#stdc-settings-layer:not([hidden]) #left-nav-panel');
      const presetIconWidth = await mPage.evaluate(() =>
        document.getElementById('import_oai_preset').getBoundingClientRect().width,
      );
      assert.ok(presetIconWidth <= 34, `预设管理页纯图标按钮应压缩为紧凑圆形 (<=34px)，实测=${presetIconWidth}`);
      await snap(mPage, 'mobile-presets-onyx.png');

      await mPage.click('#mock_edit_prompt_btn');
      await mPage.waitForSelector('#completion_prompt_manager_popup.openDrawer');
      const pmHit = await mPage.evaluate(() => {
        const popup = document.getElementById('completion_prompt_manager_popup');
        const box = popup.getBoundingClientRect();
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + 80);
        return {
          visible: box.width > 200 && box.height > 200,
          onTop: Boolean(hit?.closest('#completion_prompt_manager_popup')),
        };
      });
      assert.equal(pmHit.visible, true, '点击预设条目后必须弹出 #completion_prompt_manager_popup');
      assert.equal(pmHit.onTop, true, '#completion_prompt_manager_popup 必须位于 ST-DC 设置层之上，不可被遮挡');
      await snap(mPage, 'mobile-prompt-edit-onyx.png');
      await mPage.click('#completion_prompt_manager_popup_entry_form_close');

      // 切换到手机端「人设管理」验证无竖排挤字、无刺眼白框、无黑底立体 standoutHeader
      await mPage.click('[aria-label="返回设置分类"]');
      await mPage.click('[data-settings-tab="persona"]');
      await mPage.waitForSelector('#PersonaManagement.stdc-hosted-drawer');
      const personaCheck = await mPage.evaluate(() => {
        const dupHeading = document.querySelector('#PersonaManagement > .flex-container > .flex-container:first-child > .flex1');
        const standout = document.querySelector('#PersonaManagement .standoutHeader');
        return {
          dupHeadingHidden: getComputedStyle(dupHeading).display === 'none',
          standoutBg: getComputedStyle(standout).backgroundImage,
          overflow: document.documentElement.scrollWidth > window.innerWidth,
        };
      });
      assert.equal(personaCheck.dupHeadingHidden, true, '人设管理页冗余原生标题应隐藏，绝不可被挤成竖排单字');
      assert.equal(personaCheck.standoutBg, 'none', 'standoutHeader 不得残留原生黑底立体渐变');
      assert.equal(personaCheck.overflow, false, '人设管理页不得出现横向溢出');
      await snap(mPage, 'mobile-persona-onyx.png');
    });

    assert.equal(mErrors.length, 0, `手机端运行过程出现报错: ${mErrors.join('; ')}`);
    await mobileCtx.close();

    // ===== 3. 逃生口 (?st_dc=off) 与 claude-web 冲突自动退让验证 =====
    const safeCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const sPage = await safeCtx.newPage();

    await step('T11: URL 逃生口 ?st_dc=off 彻底停用主界面并在扩展管理区挂载 Shadow DOM 安全面板', async () => {
      await sPage.goto(`${server.baseUrl}/?st_dc=off`, { waitUntil: 'networkidle' });
      await sPage.waitForSelector('#stdc-safety-host', { state: 'attached' });
      const state = await sPage.evaluate(() => ({
        hasApp: Boolean(document.getElementById('stdc-app')),
        enabledAttr: document.documentElement.dataset.stdcEnabled,
        parentId: document.getElementById('stdc-safety-host').parentElement.id,
        statusText: document.getElementById('stdc-safety-host').shadowRoot.getElementById('stdc-safety-status').textContent,
      }));
      assert.equal(state.hasApp, false);
      assert.equal(state.enabledAttr, undefined);
      assert.equal(state.parentId, 'extensions_settings2');
      assert.match(state.statusText, /已停用/);
    });

    await step('T12: 检测到 claude-web (data-cw-v4) 时自动暂停接管并弹出冲突提示', async () => {
      await sPage.goto(`${server.baseUrl}/?st_dc=on&simulate_claude_web=1`, { waitUntil: 'networkidle' });
      await sPage.waitForSelector('#stdc-safety-host', { state: 'attached' });
      await sPage.waitForSelector('#stdc-conflict-toast', { state: 'visible' });
      const conflict = await sPage.evaluate(() => {
        const sr = document.getElementById('stdc-safety-host').shadowRoot;
        return {
          hasApp: Boolean(document.getElementById('stdc-app')),
          hasConflict: window.__stdcSafety.hasConflict(),
          alertHidden: sr.getElementById('stdc-safety-conflict').hidden,
          toastText: document.getElementById('stdc-conflict-toast')?.textContent || '',
        };
      });
      assert.equal(conflict.hasApp, false);
      assert.equal(conflict.hasConflict, true);
      assert.equal(conflict.alertHidden, false);
      assert.match(conflict.toastText, /Claude Web/);
    });

    await step('T13: 桌机未选对话隐藏原生 welcomePanel + 空资料栏自动收起 + 侧栏/左轨一键直达角色卡管理', async () => {
      // 模拟用户上次开启了右侧资料栏并持久在 localStorage，再无激活对话进入桌机页
      await sPage.addInitScript(() => {
        window.localStorage.setItem('st-dc:inspectorOpen', 'true');
      });
      await sPage.goto(`${server.baseUrl}/?st_dc=on&st_dc_layout=pc`, { waitUntil: 'networkidle' });
      await sPage.waitForSelector('#stdc-app');
      // 模拟酒馆初始加载出原生 welcomePanel + assistant_message + welcome_prompt
      await sPage.evaluate(() => {
        const ctx = window.SillyTavern.getContext();
        ctx.characterId = undefined;
        ctx.groupId = null;
        ctx.chatId = null;
        ctx.chat = [];
        const chat = document.getElementById('chat');
        chat.innerHTML = `
          <div class="welcomePanel" style="min-height: 900px;">
            <div class="welcomeHeaderTitle">SillyTavern 1.19.0 'release'</div>
            <div class="welcomeRecent"><div class="recentChatList"><div class="recentChat">最近的聊天</div></div></div>
          </div>
          <div class="mes" mesid="0" is_user="false" is_system="false" type="assistant_message"><div class="mes_block"><div class="mes_text">If you're connected to an API, try asking me something!</div></div></div>
          <div class="mes" mesid="1" is_user="false" is_system="true" type="welcome_prompt"><div class="mes_block"><div class="mes_text">Read the Official Documentation</div></div></div>
        `;
        ctx.eventSource.emit('chat_id_changed');
      });
      await sPage.waitForTimeout(220);

      const welcomeCheck = await sPage.evaluate(() => {
        const panel = document.querySelector('#chat > .welcomePanel');
        const assistantMes = document.querySelector('#chat > .mes[type="assistant_message"]');
        const promptMes = document.querySelector('#chat > .mes[type="welcome_prompt"]');
        const hero = document.querySelector('#chat > #stdc-chat-hero.stdc-chat-hero--empty');
        const jumpBtn = document.getElementById('stdc-jump-bottom');
        const sheldBox = document.getElementById('sheld').getBoundingClientRect();
        const headerBox = document.getElementById('stdc-chat-header').getBoundingClientRect();
        const formBox = document.getElementById('form_sheld').getBoundingClientRect();
        const dividers = document.querySelectorAll('#chat > .stdc-date-divider').length;
        const pillText = document.querySelector('.stdc-pill-cta')?.textContent?.trim() || '';
        const hasRailCharTool = Boolean(document.querySelector('[data-rail-key="tool:character"]'));
        return {
          hasActive: document.documentElement.dataset.stdcHasActive,
          inspectorActive: document.documentElement.dataset.stdcInspectorActive,
          panelDisplay: getComputedStyle(panel).display,
          assistantDisplay: getComputedStyle(assistantMes).display,
          promptDisplay: getComputedStyle(promptMes).display,
          heroVisible: Boolean(hero) && hero.getBoundingClientRect().height > 60,
          jumpHidden: jumpBtn ? jumpBtn.hidden : true,
          dividers,
          sheldRightGap: Math.round(window.innerWidth - sheldBox.right),
          headerRightGap: Math.round(window.innerWidth - headerBox.right),
          formBottomGap: Math.round(window.innerHeight - formBox.bottom),
          pillText,
          hasRailCharTool,
        };
      });
      assert.equal(welcomeCheck.hasActive, 'off');
      assert.equal(welcomeCheck.inspectorActive, 'off', '未选中角色时右侧空资料栏必须自动收起');
      assert.equal(welcomeCheck.panelDisplay, 'none', '原生 .welcomePanel 必须彻底隐藏');
      assert.equal(welcomeCheck.assistantDisplay, 'none', '无对话时的原生 assistant_message 必须彻底隐藏');
      assert.equal(welcomeCheck.promptDisplay, 'none', '原生 welcome_prompt 必须彻底隐藏');
      assert.equal(welcomeCheck.heroVisible, true, 'ST-DC 欢迎 Hero 必须清晰展示');
      assert.equal(welcomeCheck.jumpHidden, true, '欢迎页不得误弹出「回到底部」悬浮按钮');
      assert.equal(welcomeCheck.dividers, 0, '隐藏的欢迎消息不得衍生多余日期分隔线');
      assert.ok(welcomeCheck.sheldRightGap <= 1, `未选对话时 #sheld 应铺满右侧，实测右留白=${welcomeCheck.sheldRightGap}px`);
      assert.ok(welcomeCheck.headerRightGap <= 1, `未选对话时顶栏应铺满右侧，实测右留白=${welcomeCheck.headerRightGap}px`);
      assert.ok(welcomeCheck.formBottomGap <= 2, `底部输入框应贴齐视口底边，实测底留白=${welcomeCheck.formBottomGap}px`);
      assert.equal(welcomeCheck.pillText, '管理角色卡', '私信栏主胶囊应直达「管理角色卡」');
      assert.equal(welcomeCheck.hasRailCharTool, true, '左侧轨道应提供「角色卡管理」常驻入口');
      await snap(sPage, 'desktop-welcome-dark.png');

      // 点击私信栏顶部「管理角色卡」胶囊，应一键打开 #right-nav-panel 角色列表
      await sPage.click('.stdc-pill-cta');
      await sPage.waitForTimeout(160);
      const charMgr = await sPage.evaluate(() => ({
        settingsOpen: document.documentElement.dataset.stdcSettings,
        mountedInStage: Boolean(document.querySelector('.stdc-settings-stage #right-nav-panel')),
        listVisible: getComputedStyle(document.getElementById('rm_characters_block')).display !== 'none',
        pinHidden: getComputedStyle(document.getElementById('rm_button_panel_pin_div')).display === 'none',
      }));
      assert.equal(charMgr.settingsOpen, 'open');
      assert.equal(charMgr.mountedInStage, true, '点击「管理角色卡」必须直接承载 #right-nav-panel');
      assert.equal(charMgr.listVisible, true, '必须直接呈现角色卡列表面板');
      assert.equal(charMgr.pinHidden, true, '原生浮动图钉必须隐藏');
      await snap(sPage, 'desktop-char-manager-dark.png');
    });

    await step('T14: 诊断与反馈中心 — 真实异常捕获、隐私脱敏复制、跨刷新崩溃持久化与手机端展示', async () => {
      // 1. 触发真实 console.error（含内网 IP + API Key）与崩溃上报
      await sPage.evaluate(() => {
        window.__stdcSafety.diagnostics.clear();
        console.error('[ST-DC] 模拟异常 https://192.168.1.88:8000/scripts/extensions/third-party/st-dc/src/index.js?v=0.9.0&token=supersecret Bearer sk-proj-abcdef1234567890');
        window.__stdcSafety.reportError(new Error('模拟崩溃 at http://10.0.0.9:8000/api?api_key=leak999'), 'e2e_test');
      });

      // 2. 在设置左侧导航点击「诊断与反馈」并核对红点徽标、脱敏与复制反馈
      await sPage.click('.stdc-settings-nav-item[data-settings-tab="diagnostics"]');
      await sPage.waitForSelector('.stdc-diag-root');

      const diagCheck = await sPage.evaluate(async () => {
        const badgeText = document.querySelector('.stdc-settings-nav-item[data-settings-tab="diagnostics"] .stdc-settings-nav-badge')?.textContent?.trim() || '';
        const statusText = document.querySelector('.stdc-diag-status-pill')?.textContent?.trim() || '';
        const crashCardPresent = Boolean(document.querySelector('.stdc-diag-crash-card'));
        const ver = window.__stdcSafety.version;
        const markdown = window.__stdcDiagnostics.formatMarkdown();
        const issueUrl = window.__stdcDiagnostics.buildIssueUrl();
        return {
          ver,
          badgeText,
          statusText,
          crashCardPresent,
          hasVersion: markdown.includes(`v${ver}`),
          leakedIp: markdown.includes('192.168.1.88') || markdown.includes('10.0.0.9'),
          leakedSecret: markdown.includes('supersecret') || markdown.includes('sk-proj-abcdef1234567890') || markdown.includes('leak999'),
          hasStDcPath: markdown.includes('/scripts/extensions/third-party/st-dc/src/index.js?v=0.9.0'),
          issueUrlOk: issueUrl.startsWith('https://github.com/Ayaka-99/sillytavern-discord-ui/issues/new?'),
        };
      });

      assert.ok(Number(diagCheck.badgeText) >= 1, `捕获异常后诊断导航应显示异常徽标，实测=${diagCheck.badgeText}`);
      assert.ok(diagCheck.statusText.includes('异常'), `状态胶囊应明确提示已捕获异常，实测=${diagCheck.statusText}`);
      assert.equal(diagCheck.crashCardPresent, true, '崩溃残留卡片应可见');
      assert.equal(diagCheck.hasVersion, true, `诊断报告必须包含当前版本号 v${diagCheck.ver}`);
      assert.equal(diagCheck.leakedIp, false, '诊断报告严禁泄露内网 IP');
      assert.equal(diagCheck.leakedSecret, false, '诊断报告严禁泄露 token / API key');
      assert.equal(diagCheck.hasStDcPath, true, '脱敏后仍应保留可定位的模块相对路径');
      assert.equal(diagCheck.issueUrlOk, true, 'GitHub Issue 预填链接必须合法');

      // 点击「一键复制诊断报告」验证真实剪贴板/降级写入并弹出确认反馈
      await sPage.click('[data-diag-action="copy"]');
      await sPage.waitForSelector('.stdc-diag-feedback.is-ok');
      await snap(sPage, 'desktop-diagnostics-dark.png');

      // 3. 验证通过 ?st_dc=off 逃生后，Shadow DOM 安全卡片仍保留崩溃记录并提供「复制诊断报告」按钮
      await sPage.goto(`${server.baseUrl}/?st_dc=off`, { waitUntil: 'networkidle' });
      await sPage.waitForSelector('#stdc-safety-host', { state: 'attached' });
      const safetyDiag = await sPage.evaluate(async () => {
        // 模拟用户展开酒馆原生扩展面板
        const extDrawer = document.getElementById('rm_extensions_block');
        if (extDrawer) {
          extDrawer.classList.remove('closedDrawer');
          extDrawer.classList.add('openDrawer');
        }
        const sr = document.getElementById('stdc-safety-host')?.shadowRoot;
        sr?.getElementById('stdc-safety-copy-diag')?.click();
        await new Promise((r) => setTimeout(r, 40));
        return {
          errVisible: Boolean(sr?.getElementById('stdc-safety-error') && !sr.getElementById('stdc-safety-error').hidden),
          errText: sr?.getElementById('stdc-safety-error')?.textContent || '',
          hasCopyBtn: Boolean(sr?.getElementById('stdc-safety-copy-diag')),
          hasDownloadBtn: Boolean(sr?.getElementById('stdc-safety-download-diag')),
          diagMsg: sr?.getElementById('stdc-safety-diag-msg')?.textContent || '',
        };
      });
      assert.equal(safetyDiag.errVisible, true, '切回原生界面后 Shadow DOM 安全卡片仍必须保留上次崩溃记录');
      assert.ok(!safetyDiag.errText.includes('10.0.0.9') && !safetyDiag.errText.includes('leak999'), '安全卡片中的崩溃摘要也必须已脱敏');
      assert.equal(safetyDiag.hasCopyBtn, true, '安全卡片必须提供「复制诊断报告」按钮');
      assert.equal(safetyDiag.hasDownloadBtn, true, '安全卡片必须提供「下载日志 (.txt)」按钮');
      assert.ok(safetyDiag.diagMsg.includes('已复制'), `点击安全卡片「复制诊断报告」应显示复制确认，实测=${safetyDiag.diagMsg}`);

      // 4. 手机端 (390x844 Onyx) 打开「诊断与反馈」截图以供视觉审查
      const diagMobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
      const dmPage = await diagMobileCtx.newPage();
      await dmPage.goto(`${server.baseUrl}/?st_dc=on&st_dc_layout=mobile`, { waitUntil: 'networkidle' });
      await dmPage.waitForSelector('#stdc-app');
      await dmPage.evaluate(() => {
        console.error('[ST-DC] 手机端模拟报错 http://192.168.0.5:8000/scripts/extensions/third-party/st-dc/src/layout/rail.js?v=0.9.0');
      });
      await dmPage.click('#stdc-user-dock [aria-label="打开用户设置"]');
      await dmPage.waitForSelector('.stdc-settings-nav-item[data-settings-tab="diagnostics"]');
      await dmPage.click('.stdc-settings-nav-item[data-settings-tab="diagnostics"]');
      await dmPage.waitForSelector('.stdc-diag-root');
      await snap(dmPage, 'mobile-diagnostics-onyx.png');
      await diagMobileCtx.close();
    });

    await step('T15: 存档频道二段确认删除 + 角色卡管理页「开始聊天」直达聊天室', async () => {
      const ctx15 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
      const p15 = await ctx15.newPage();
      await p15.goto(`${server.baseUrl}/?st_dc=on&st_dc_layout=mobile`, { waitUntil: 'networkidle' });
      await p15.waitForSelector('#stdc-app');

      // 1. 切到鱼丸的 #存档频道列表，验证删除按钮在手机端可见且必须二段点击确认
      await p15.click('[data-rail-key="char:yuwan.svg"]');
      await p15.waitForSelector('.stdc-channel-row');
      const beforeCount = await p15.locator('.stdc-channel-row').count();
      const targetDel = p15.locator('[data-delete-save="暴雨停电夜"]');
      assert.equal(await targetDel.isVisible(), true, '手机端 #存档行右侧必须可见删除按钮');

      // 第一下：进入确认状态，不应立刻删除
      await targetDel.click();
      await p15.waitForSelector('[data-delete-save="暴雨停电夜"].is-confirming');
      assert.equal(await p15.locator('.stdc-channel-row').count(), beforeCount, '第一下点击删除只能切换确认态，不可直接删除');

      // 第二下：真正删除并刷新频道列表
      await p15.click('[data-delete-save="暴雨停电夜"].is-confirming');
      await p15.waitForFunction((expected) => document.querySelectorAll('.stdc-channel-row').length === expected, beforeCount - 1);

      // 2. 打开「角色卡与群聊管理」，验证顶栏出现「开始聊天」按钮且点击直接进聊天室
      await p15.click('[data-rail-key="tool:character"]');
      await p15.waitForSelector('[data-settings-start-chat]');
      assert.equal(await p15.locator('[data-settings-start-chat]').isVisible(), true, '角色卡管理页在有激活角色时必须显示「开始聊天」按钮');
      await p15.click('[data-settings-start-chat]');
      const afterStart = await p15.evaluate(() => ({
        settingsOpen: document.documentElement.dataset.stdcSettings,
        mobilePane: document.documentElement.dataset.stdcMobilePane,
      }));
      assert.equal(afterStart.settingsOpen, 'closed', '点击「开始聊天」后应关闭设置面板');
      assert.equal(afterStart.mobilePane, 'chat', '点击「开始聊天」后手机端应直接切入聊天室');
      await ctx15.close();
    });

    await safeCtx.close();
    console.log(`\n全部 ${results.length} 项端到端验收全部通过！`);
  } finally {
    await browser.close();
    await server.close();
  }
}

run().catch((err) => {
  console.error('E2E 失败:', err);
  process.exit(1);
});
