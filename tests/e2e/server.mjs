import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const AVATAR_COLORS = {
  'yuwan.svg': ['#ff8c61', '#5a2d36', '鱼'],
  'atlas.svg': ['#5865f2', '#1d2458', 'A'],
  'linqian.svg': ['#43b581', '#1b4135', '林'],
  'xingye.svg': ['#9b84ec', '#2c2254', '星'],
  'cafe.svg': ['#f0b232', '#4c3413', '咖'],
  'laenc.svg': ['#6c7bff', '#1c203c', 'L'],
  'observer.svg': ['#3ba55d', '#143322', '观'],
};

function makeAvatarSvg(fileName) {
  const [c1, c2, ch] = AVATAR_COLORS[fileName] || ['#5865f2', '#23274a', '?'];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs>
    <rect width="80" height="80" fill="url(#g)"/>
    <text x="40" y="51" font-family="system-ui, sans-serif" font-size="34" font-weight="700" fill="#fff" text-anchor="middle">${ch}</text>
  </svg>`;
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let buf = '';
    req.on('data', (chunk) => { buf += chunk; });
    req.on('end', () => {
      try { resolve(buf ? JSON.parse(buf) : {}); }
      catch { resolve({}); }
    });
  });
}

export async function startFixtureServer() {
  const now = Date.now();
  const recentChats = [
    {
      avatar: 'yuwan.svg',
      group: '',
      file_name: '主线-雨夜重逢.jsonl',
      last_mes: now - 4 * 60_000,
      mes: '外头风这么大，怎么又不带伞？萝卜刚炖透，先喝口热汤吧。',
    },
    {
      avatar: 'yuwan.svg',
      group: '',
      file_name: '暴雨停电夜.jsonl',
      last_mes: now - 12 * 60_000,
      mes: '点起柜台上的小蜡烛，雨声更大了。',
    },
    {
      avatar: '',
      group: 'grp-cafe-01',
      file_name: '一般.jsonl',
      last_mes: now - 18 * 60_000,
      mes: '林浅：刚洗完一卷黑白胶片，正好过来蹭杯手冲。',
    },
    {
      avatar: 'atlas.svg',
      group: '',
      file_name: 'Atlas - 2026-2-12@00h19m05s.jsonl',
      last_mes: now - 2 * 3600_000,
      mes: '欢迎回到星港通讯频道！今天想聊什么？',
    },
    {
      avatar: 'linqian.svg',
      group: '',
      file_name: '旧书店偶遇.jsonl',
      last_mes: now - 28 * 3600_000,
      mes: '这本书的扉页夹着一张泛黄的车票。',
    },
    {
      avatar: 'xingye.svg',
      group: '',
      file_name: '天台观星.jsonl',
      last_mes: now - 5 * 86400_000,
      mes: '今晚能见度很好，望远镜已经校准好了。',
    },
  ];

  const charChats = {
    'yuwan.svg': {
      0: { file_name: '主线-雨夜重逢.jsonl', last_mes: now - 4 * 60_000, chat_items: 42, mes: '先喝口热汤吧' },
      1: { file_name: 'Branch #1 - 主线-雨夜重逢.jsonl', last_mes: now - 12 * 60_000, chat_items: 15, mes: '站台电话分支' },
      2: { file_name: '暴雨停电夜.jsonl', last_mes: now - 3 * 86400_000, chat_items: 19, mes: '点起柜台上的小蜡烛' },
    },
    'atlas.svg': {
      0: { file_name: 'Atlas - 2026-2-12@00h19m05s.jsonl', last_mes: now - 2 * 3600_000, chat_items: 8, mes: '欢迎回到控制塔' },
    },
  };

  const groupChatInfo = {
    '一般': { file_name: '一般.jsonl', last_mes: now - 18 * 60_000, chat_items: 24, mes: '星际咖啡馆今日正常营业' },
    '德州扑克-508桌': { file_name: '德州扑克-508桌.jsonl', main_chat: '一般', last_mes: now - 40 * 60_000, chat_items: 11, mes: '全下！' },
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const p = decodeURIComponent(url.pathname);

    if (p === '/' || p === '/index.html') {
      const html = fs.readFileSync(path.join(__dirname, 'fixture.html'));
      res.writeHead(200, { 'Content-Type': MIME_TYPES['.html'] });
      res.end(html);
      return;
    }

    if (p === '/thumbnail') {
      const file = url.searchParams.get('file') || 'atlas.svg';
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      res.end(makeAvatarSvg(file));
      return;
    }

    if (p.startsWith('/User Avatars/')) {
      const file = p.slice('/User Avatars/'.length);
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      res.end(makeAvatarSvg(file));
      return;
    }

    if (p === '/script.js') {
      res.writeHead(200, { 'Content-Type': MIME_TYPES['.js'] });
      res.end(`
        export async function deleteMessage(id) {
          window.__stMockControl?.deleteMessage(id);
        }
      `);
      return;
    }

    if (p === '/scripts/group-chats.js') {
      res.writeHead(200, { 'Content-Type': MIME_TYPES['.js'] });
      res.end(`
        export async function openGroupById(id) {
          window.__stMockControl?.setGroup(id, '一般');
          return true;
        }
        export async function openGroupChat(id, chatId) {
          window.__stMockControl?.setGroup(id, chatId);
          return true;
        }
      `);
      return;
    }

    if (p === '/scripts/personas.js') {
      res.writeHead(200, { 'Content-Type': MIME_TYPES['.js'] });
      res.end(`
        export async function setUserAvatar(avatarKey) {
          window.__stMockControl?.setPersona(avatarKey);
        }
      `);
      return;
    }

    // 模拟酒馆后端 API
    if (req.method === 'POST' && p === '/api/chats/recent') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(recentChats));
      return;
    }

    if (req.method === 'POST' && p === '/api/chats/delete') {
      const body = await readJsonBody(req);
      const av = body.avatar_url;
      const file = body.chatfile;
      if (av && charChats[av]) {
        for (const [k, v] of Object.entries(charChats[av])) {
          if (v?.file_name === file || `${v?.file_name}.jsonl` === file) {
            delete charChats[av][k];
          }
        }
      }
      for (let i = recentChats.length - 1; i >= 0; i -= 1) {
        if (recentChats[i].avatar === av && recentChats[i].file_name === file) {
          recentChats.splice(i, 1);
        }
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (req.method === 'POST' && p === '/api/characters/chats') {
      const body = await readJsonBody(req);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(charChats[body.avatar_url] || {}));
      return;
    }

    if (req.method === 'POST' && p === '/api/chats/group/info') {
      const body = await readJsonBody(req);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(groupChatInfo[body.id] || { file_name: `${body.id}.jsonl`, last_mes: now }));
      return;
    }

    if (req.method === 'POST' && p === '/api/chats/search') {
      const body = await readJsonBody(req);
      const q = String(body.query || '').toLowerCase();
      if (body.avatar_url === 'yuwan.svg' && (q.includes('热汤') || q.includes('雨夜'))) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([{ file_name: '主线-雨夜重逢.jsonl', last_mes: now - 4 * 60_000 }]));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('[]');
      return;
    }

    if (req.method === 'POST' && p === '/api/worldinfo/delete') {
      const body = await readJsonBody(req);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, deleted: body.name || '' }));
      return;
    }

    if (req.method === 'POST' && (p === '/api/chats/get' || p === '/api/chats/group/get')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([
        { mes: '外头风这么大，怎么又不带伞？萝卜刚炖透，先喝口热汤吧。' },
      ]));
      return;
    }

    // 静态托管 ST-DC 扩展文件
    const extPrefix = '/scripts/extensions/third-party/st-dc/';
    if (p.startsWith(extPrefix)) {
      const rel = p.slice(extPrefix.length);
      const full = path.resolve(PROJECT_ROOT, rel);
      if (full.startsWith(PROJECT_ROOT) && fs.existsSync(full) && fs.statSync(full).isFile()) {
        const ext = path.extname(full);
        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
        res.end(fs.readFileSync(full));
        return;
      }
    }

    res.writeHead(404);
    res.end('Not found: ' + p);
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
