import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const tpl = fs.readFileSync(path.join(dir, 'template.html'), 'utf8');
const dataJs = fs.readFileSync(path.join(dir, 'data.js'), 'utf8');
const engineJs = fs.readFileSync(path.join(dir, 'engine.js'), 'utf8');
const visualsJs = fs.readFileSync(path.join(dir, 'visuals.js'), 'utf8');
const cloudSyncJs = fs.readFileSync(path.join(dir, 'cloud_sync.js'), 'utf8');
const appJs = fs.readFileSync(path.join(dir, 'app.js'), 'utf8');

const tailwindCssPath = path.join(dir, 'tailwind.min.css');
if (!fs.existsSync(tailwindCssPath)) {
  throw new Error('tailwind.min.css not found. Run `npm run build:css` first.');
}
const tailwindCss = fs.readFileSync(tailwindCssPath, 'utf8').replace(/<\/style/gi, '<\\/style');

function stripModuleExports(code) {
  return code.replace(/if\s*\(typeof module !== 'undefined' && module\.exports\)\s*\{[\s\S]*?\}\s*$/, '');
}

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const googleClientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
if (googleClientId && !/^[0-9]+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(googleClientId)) {
  throw new Error(
    `Invalid GOOGLE_CLIENT_ID format: "${googleClientId}". Expected "<digits>-<id>.apps.googleusercontent.com".`
  );
}
const runtimeConfigJs = `window.__GOOGLE_CLIENT_ID__ = ${JSON.stringify(googleClientId)};`;

const combinedJs = [
  runtimeConfigJs,
  stripModuleExports(dataJs),
  stripModuleExports(engineJs),
  visualsJs,
  stripModuleExports(cloudSyncJs),
  appJs,
].join('\n\n');

// 確保 </script 與 <!-- 不會在 inline <script> 中觸發 HTML 標籤或註解逃逸
const safeJs = combinedJs.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

// 使用系統暫存目錄 + node --check 自動驗證逃逸後的合併腳本語法，避免汙染工作目錄
const checkFile = path.join(os.tmpdir(), `tw_stock_game_bundle_check_${process.pid}_${Date.now()}.js`);
fs.writeFileSync(checkFile, safeJs, 'utf8');
try {
  execFileSync(process.execPath, ['--check', checkFile], { stdio: 'inherit' });
} finally {
  if (fs.existsSync(checkFile)) fs.unlinkSync(checkFile);
}

const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
const siteUrl = String(process.env.SITE_URL || (vercelHost ? `https://${vercelHost}/` : '')).trim();
const escapedSiteUrl = escapeHtmlAttr(siteUrl);
const canonicalTag = escapedSiteUrl ? `\n  <link rel="canonical" href="${escapedSiteUrl}" />` : '';
const ogUrlTag = escapedSiteUrl ? `\n  <meta property="og:url" content="${escapedSiteUrl}" />` : '';

const STANDALONE_META_AND_STYLES = `  <meta name="description" content="《少年股神》— 虛擬台灣歷史股票與多元資產交易模擬網頁遊戲。12 檔產業股、指數型 ETF、黃金、美債、獨立房地產、每日 ±10% 漲跌停鎖單、財經早報、當沖與借貸，挑戰你的操盤實力！" />${canonicalTag}
  <meta property="og:title" content="少年股神 — 虛擬台灣歷史股票交易遊戲" />
  <meta property="og:description" content="12 檔產業代表股 × 指數型 ETF・黃金・美債 × 獨立房地產 NPC × 隨機真實歷史台股季度走勢，打造你的少年股神傳奇。" />
  <meta property="og:type" content="website" />${ogUrlTag}
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
  <meta name="apple-mobile-web-app-title" content="少年股神" />
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Cdefs%3E%3ClinearGradient id='bg' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0%25' stop-color='%230e2852'/%3E%3Cstop offset='100%25' stop-color='%23040d1d'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='64' height='64' rx='14' fill='url(%23bg)'/%3E%3Cpath d='M12 44 L24 31 L33 37 L49 18' fill='none' stroke='%23f87171' stroke-width='4.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3Cpath d='M40 18 H49 V27' fill='none' stroke='%23f87171' stroke-width='4.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3Ccircle cx='24' cy='31' r='2.8' fill='%23eef4fc'/%3E%3Ccircle cx='33' cy='37' r='2.8' fill='%23eef4fc'/%3E%3C/svg%3E" />
  <style>/* Tailwind CSS v4 (precompiled) */
${tailwindCss}
  </style>
  <style>
    /* 獨立公開網站深藍精英金融色票（不影響 Antigravity Artifact 宿主主題） */
    :root {
      color-scheme: dark;
      --background: #071122;
      --foreground: #eef4fc;
      --card: #0e1c36;
      --card-border: #1c3157;
      --border: #253d6a;
      --primary: #3b82f6;
      --primary-foreground: #ffffff;
      --secondary: #162848;
      --muted-foreground: #94a9c9;
      --error: #f87171;
      --success: #4ade80;
      --link: #60a5fa;
    }
    html.light {
      color-scheme: light;
      --background: #f4f7fb;
      --foreground: #0f172a;
      --card: #ffffff;
      --card-border: #dbe3ef;
      --border: #cbd5e1;
      --primary: #2563eb;
      --primary-foreground: #ffffff;
      --secondary: #e8eef7;
      --muted-foreground: #475569;
      --error: #dc2626;
      --success: #15803d;
      --link: #2563eb;
    }
    @layer base {
      html, body {
        background-color: var(--background);
        color: var(--foreground);
      }
    }
  </style>`;

const tailwindScriptTag = '  <script src="https://www.gstatic.com/antigravity/web/dev/tailwindcss.min.js"></script>';
const inlineScriptsPlaceholder = '<!-- INLINE_SCRIPTS_PLACEHOLDER -->';
if (!tpl.includes(tailwindScriptTag)) {
  throw new Error('Expected Tailwind script placeholder not found in template.html');
}
if (!tpl.includes(inlineScriptsPlaceholder)) {
  throw new Error('Expected INLINE_SCRIPTS_PLACEHOLDER not found in template.html');
}

const finalHtml = tpl
  .replace(tailwindScriptTag, () => STANDALONE_META_AND_STYLES)
  .replace(
    inlineScriptsPlaceholder,
    () => `<script>\n${safeJs}\n</script>`
  );

// 1. 清空並輸出完整獨立應用至 dist/（供 Vercel 乾淨發佈並自動注入 GOOGLE_CLIENT_ID）
const distDir = path.join(dir, 'dist');
fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });
fs.writeFileSync(path.join(distDir, 'index.html'), finalHtml, 'utf8');
for (const staticPage of ['privacy.html', 'terms.html']) {
  const srcPath = path.join(dir, staticPage);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Required static page missing: ${staticPage}`);
  }
  fs.copyFileSync(srcPath, path.join(distDir, staticPage));
}

// 2. 根目錄 index.html（供 GitHub Pages 載入）自動導向正式 Vercel 網址，集中單一網域與 Google OAuth 來源
const CANONICAL_VERCEL_URL = 'https://tw-stock-game.vercel.app/';
const ghPagesRedirectHtml = `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>少年股神 — 正在前往正式網站</title>
  <link rel="canonical" href="${CANONICAL_VERCEL_URL}" />
  <meta http-equiv="refresh" content="0; url=${CANONICAL_VERCEL_URL}" />
  <script>
    (function () {
      var target = ${JSON.stringify(CANONICAL_VERCEL_URL)} + (window.location.search || '') + (window.location.hash || '');
      window.location.replace(target);
    })();
  </script>
  <style>
    :root { color-scheme: dark; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: radial-gradient(circle at 30% 15%, #0f254a 0%, #071122 65%);
      color: #eef4fc;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang TC", "Noto Sans TC", "Microsoft JhengHei", sans-serif;
      text-align: center;
      padding: 24px;
    }
    .card {
      background: #0e1c36;
      border: 1px solid #253d6a;
      border-radius: 18px;
      padding: 28px 32px;
      max-width: 420px;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
    }
    h1 { margin: 0 0 8px; font-size: 22px; font-weight: 900; font-style: italic; }
    p { margin: 0 0 18px; font-size: 13.5px; color: #94a9c9; }
    a {
      display: inline-block;
      padding: 10px 22px;
      border-radius: 999px;
      background: #eef4fc;
      color: #071122;
      font-weight: 800;
      font-size: 14px;
      text-decoration: none;
    }
  </style>
</head>
<body>
  <main class="card">
    <h1>少年股神</h1>
    <p>正在自動為您導向正式版網站…</p>
    <a href="${CANONICAL_VERCEL_URL}">立即前往正式版 →</a>
  </main>
</body>
</html>
`;
fs.writeFileSync(path.join(dir, 'index.html'), ghPagesRedirectHtml, 'utf8');
console.log(`Built dist/index.html (${finalHtml.length} bytes) & GitHub Pages redirect index.html -> ${CANONICAL_VERCEL_URL}`);


