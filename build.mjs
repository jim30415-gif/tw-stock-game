import fs from 'node:fs';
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
const tailwindCss = fs.readFileSync(tailwindCssPath, 'utf8').replace(/<\/style>/gi, '<\\/style>');

function stripModuleExports(code) {
  return code.replace(/if\s*\(typeof module !== 'undefined' && module\.exports\)\s*\{[\s\S]*?\}\s*$/, '');
}

const googleClientId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
const runtimeConfigJs = `window.__GOOGLE_CLIENT_ID__ = ${JSON.stringify(googleClientId)};`;

const combinedJs = [
  runtimeConfigJs,
  stripModuleExports(dataJs),
  stripModuleExports(engineJs),
  visualsJs,
  stripModuleExports(cloudSyncJs),
  appJs,
].join('\n\n');

// 使用 node --check 自動驗證合併後腳本語法，完成後清理暫存檔
const checkFile = path.join(dir, '_bundle_check.js');
fs.writeFileSync(checkFile, combinedJs, 'utf8');
try {
  execFileSync(process.execPath, ['--check', checkFile], { stdio: 'inherit' });
} finally {
  if (fs.existsSync(checkFile)) fs.unlinkSync(checkFile);
}

const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
const siteUrl = process.env.SITE_URL || (vercelHost ? `https://${vercelHost}/` : '');
const ogUrlTag = siteUrl ? `\n  <meta property="og:url" content="${siteUrl}" />` : '';

const STANDALONE_META_AND_STYLES = `  <meta name="description" content="《少年股神》— 虛擬台灣歷史股票與多元資產交易模擬網頁遊戲。12 檔產業股、指數型 ETF、黃金、美債、獨立房地產、每日 ±10% 漲跌停鎖單、財經早報、當沖與借貸，挑戰你的操盤實力！" />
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
if (!tpl.includes(tailwindScriptTag)) {
  throw new Error('Expected Tailwind script placeholder not found in template.html');
}

// 確保 </script> 不會出現在 inline script 字串中
const safeJs = combinedJs.replace(/<\/script>/gi, '<\\/script>');
const finalHtml = tpl
  .replace(tailwindScriptTag, () => STANDALONE_META_AND_STYLES)
  .replace(
    '<!-- INLINE_SCRIPTS_PLACEHOLDER -->',
    () => `<script>\n${safeJs}\n</script>`
  );

// 同時輸出 dist/index.html（供 Vercel 乾淨發佈，不暴露原始碼）與根目錄 index.html
const distDir = path.join(dir, 'dist');
fs.mkdirSync(distDir, { recursive: true });
fs.writeFileSync(path.join(distDir, 'index.html'), finalHtml, 'utf8');
fs.writeFileSync(path.join(dir, 'index.html'), finalHtml, 'utf8');
for (const staticPage of ['privacy.html', 'terms.html']) {
  const srcPath = path.join(dir, staticPage);
  if (fs.existsSync(srcPath)) {
    fs.copyFileSync(srcPath, path.join(distDir, staticPage));
  }
}
console.log(`Built standalone index.html & dist/index.html (${finalHtml.length} bytes)`);

