import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const TwCloudSync = require('./cloud_sync.js');

console.log('=== 《少年股神》Google 雲端存檔 (OAuth + Drive appDataFolder) 自動化測試 ===');

function createMemStore() {
  const m = new Map();
  return {
    get: (k) => (m.has(k) ? m.get(k) : null),
    set: (k, v) => m.set(k, String(v)),
    remove: (k) => m.delete(k),
    dump: () => Object.fromEntries(m.entries()),
  };
}

// 1. Client ID 格式驗證
assert.equal(TwCloudSync.isValidGoogleClientId('1234567890-abcdef123456.apps.googleusercontent.com'), true);
assert.equal(TwCloudSync.isValidGoogleClientId('invalid-id'), false);
assert.equal(TwCloudSync.isValidGoogleClientId(''), false);
assert.equal(TwCloudSync.isValidGoogleClientId('1234567890-abc def.apps.googleusercontent.com'), false);
console.log('✅ 1. Google OAuth Client ID 格式驗證通過');

// 2. 純合併引擎：跨裝置合併、雙模式獨立取新、重置墓碑與榜單去重聯集
const normalOld = JSON.stringify({ year: 1, totalDaysElapsed: 5, minuteIndex: 30, gameMode: 'normal' });
const normalNew = JSON.stringify({ year: 1, totalDaysElapsed: 18, minuteIndex: 120, gameMode: 'normal' });
const leekNew = JSON.stringify({ year: 1, totalDaysElapsed: 45, minuteIndex: 90, gameMode: 'leek' });

// 2a. 裝置 B 全新登入，拉下雲端一般模式與韭留美模式
const pullMerge = TwCloudSync.mergeCloudAndLocalSnapshot(
  {
    profile: { email: 'trader@gmail.com', name: 'Trader', updatedAt: 0 },
    saves: { normal: { updatedAt: 0, data: null }, leek: { updatedAt: 0, data: null } },
    leaderboard: [],
  },
  {
    profile: { email: 'trader@gmail.com', name: '少年股神A', updatedAt: 2000 },
    saves: {
      normal: { updatedAt: 2000, data: normalNew },
      leek: { updatedAt: 2500, data: leekNew },
    },
    leaderboard: [
      { id: 'rec_1', name: '少年股神A', netAssets: 3500000 },
      { id: 'npc_friend_legacy', name: '舊預設好友', netAssets: 9999999 },
    ],
  }
);
assert.equal(pullMerge.winners.normal, 'cloud');
assert.equal(pullMerge.winners.leek, 'cloud');
assert.equal(pullMerge.needsLocalApply, true);
assert.equal(pullMerge.merged.saves.normal.data, normalNew);
assert.equal(pullMerge.merged.saves.leek.data, leekNew);
assert.equal(pullMerge.merged.leaderboard.length, 1, '應過濾 npc_friend_ 預設好友並保留真實紀錄');
assert.equal(pullMerge.merged.profile.name, '少年股神A');

// 2b. 雙模式獨立衝突解決（本機一般模式較新、雲端韭留美模式較新 + 榜單聯集）
const mixedMerge = TwCloudSync.mergeCloudAndLocalSnapshot(
  {
    profile: { email: 'trader@gmail.com', name: '本機暱稱', updatedAt: 4000 },
    saves: {
      normal: { updatedAt: 5000, data: normalNew },
      leek: { updatedAt: 1000, data: normalOld },
    },
    leaderboard: [{ id: 'rec_local', name: '本機好友', netAssets: 2200000 }],
  },
  {
    profile: { email: 'trader@gmail.com', name: '舊暱稱', updatedAt: 2000 },
    saves: {
      normal: { updatedAt: 3000, data: normalOld },
      leek: { updatedAt: 6000, data: leekNew },
    },
    leaderboard: [
      { id: 'rec_cloud', name: '雲端好友', netAssets: 4800000 },
      { id: 'rec_local', name: '本機好友重複', netAssets: 2200000 },
    ],
  }
);
assert.equal(mixedMerge.winners.normal, 'local');
assert.equal(mixedMerge.winners.leek, 'cloud');
assert.equal(mixedMerge.needsLocalApply, true);
assert.equal(mixedMerge.needsCloudUpload, true);
assert.equal(mixedMerge.merged.saves.normal.data, normalNew);
assert.equal(mixedMerge.merged.saves.leek.data, leekNew);
assert.equal(mixedMerge.merged.leaderboard.length, 2, '本機與雲端榜單應聯集去重');
assert.equal(mixedMerge.merged.profile.name, '本機暱稱');

// 2c. 重置墓碑（裝置 A 於 ts=9000 清空存檔，不應被裝置 B 較舊 ts=4000 的存檔復活）
const tombstoneMerge = TwCloudSync.mergeCloudAndLocalSnapshot(
  {
    saves: { normal: { updatedAt: 4000, data: normalOld }, leek: { updatedAt: 0, data: null } },
    leaderboard: [],
  },
  {
    saves: { normal: { updatedAt: 9000, data: null }, leek: { updatedAt: 0, data: null } },
    leaderboard: [],
  }
);
assert.equal(tombstoneMerge.winners.normal, 'cloud');
assert.equal(tombstoneMerge.merged.saves.normal.data, null, '較新的重製墓碑應清空舊存檔');
console.log('✅ 2. 跨裝置合併引擎（雙模式獨立取新、重置墓碑、榜單聯集去重）驗證通過');

// 3. 模擬完整雙裝置 Google OAuth + Google Drive appDataFolder 同步流程
const mockDriveStore = new Map(); // fileId -> { name, parents, content }
let nextFileNum = 1;
const httpLog = [];

function createMockFetch({ failUserinfo = false, force401 = false } = {}) {
  return async (url, opts = {}) => {
    const method = (opts.method || 'GET').toUpperCase();
    const auth = (opts.headers && opts.headers.Authorization) || '';
    httpLog.push({ method, url });

    if (force401 || !auth.startsWith('Bearer ')) {
      return { status: 401, ok: false, json: async () => ({ error: { message: 'Invalid Credentials' } }), text: async () => '' };
    }

    if (url.includes('/oauth2/v3/userinfo')) {
      if (failUserinfo) return { status: 500, ok: false, json: async () => ({}), text: async () => '' };
      return {
        status: 200,
        ok: true,
        json: async () => ({ email: 'Hero@Gmail.com', name: '台股少年神', picture: 'https://example.com/p.png' }),
      };
    }

    if (url.includes('/drive/v3/about')) {
      return {
        status: 200,
        ok: true,
        json: async () => ({
          user: { emailAddress: 'Hero@Gmail.com', displayName: 'Drive備援名稱', photoLink: 'https://example.com/a.png' },
        }),
      };
    }

    // List files in appDataFolder
    if (method === 'GET' && url.includes('/drive/v3/files?spaces=appDataFolder')) {
      const files = [];
      for (const [id, rec] of mockDriveStore.entries()) {
        if (rec.name === TwCloudSync.CLOUD_FILE_NAME && rec.parents.includes('appDataFolder')) {
          files.push({ id, name: rec.name, modifiedTime: new Date().toISOString() });
        }
      }
      return { status: 200, ok: true, json: async () => ({ files }) };
    }

    // Download file content
    const getMediaMatch = url.match(/\/drive\/v3\/files\/([^?]+)\?alt=media/);
    if (method === 'GET' && getMediaMatch) {
      const id = decodeURIComponent(getMediaMatch[1]);
      if (!mockDriveStore.has(id)) return { status: 404, ok: false, text: async () => '' };
      return { status: 200, ok: true, text: async () => mockDriveStore.get(id).content };
    }

    // Multipart create in appDataFolder
    if (method === 'POST' && url.includes('/upload/drive/v3/files?uploadType=multipart')) {
      const ct = opts.headers['Content-Type'] || '';
      const bMatch = ct.match(/boundary=([^\s;]+)/);
      assert.ok(bMatch, 'Multipart POST 必須帶 boundary');
      const parts = String(opts.body).split(`--${bMatch[1]}`).filter((p) => p.includes('\r\n\r\n'));
      assert.equal(parts.length, 2, 'Multipart 應包含 metadata 與 media 兩段');
      const meta = JSON.parse(parts[0].split('\r\n\r\n')[1].trim());
      const content = parts[1].split('\r\n\r\n')[1].trim();
      assert.equal(meta.name, TwCloudSync.CLOUD_FILE_NAME);
      assert.deepEqual(meta.parents, ['appDataFolder']);
      const id = `file_${nextFileNum++}`;
      mockDriveStore.set(id, { name: meta.name, parents: meta.parents, content });
      return { status: 200, ok: true, json: async () => ({ id, modifiedTime: new Date().toISOString() }) };
    }

    // Media PATCH update
    const patchMatch = url.match(/\/upload\/drive\/v3\/files\/([^?]+)\?uploadType=media/);
    if (method === 'PATCH' && patchMatch) {
      const id = decodeURIComponent(patchMatch[1]);
      if (!mockDriveStore.has(id)) return { status: 404, ok: false, json: async () => ({ error: { message: 'Not Found' } }) };
      const rec = mockDriveStore.get(id);
      rec.content = String(opts.body);
      return { status: 200, ok: true, json: async () => ({ id, modifiedTime: new Date().toISOString() }) };
    }

    throw new Error(`Unexpected fetch: ${method} ${url}`);
  };
}

function createMockGis(token = 'mock_access_token_xyz') {
  return async () => ({
    accounts: {
      oauth2: {
        initTokenClient: ({ client_id, scope, callback }) => {
          assert.ok(client_id.endsWith('.apps.googleusercontent.com'));
          assert.ok(scope.includes('https://www.googleapis.com/auth/drive.appdata'));
          return {
            requestAccessToken: () => {
              callback({ access_token: token, expires_in: 3600 });
            },
          };
        },
        revoke: () => {},
      },
    },
  });
}

// 裝置 A：本機已有進度 -> 登入 Google -> 自動建立 appDataFolder 檔案並上傳
const devAStore = createMemStore();
const devASess = createMemStore();
let devAData = {
  profile: { email: 'hero@gmail.com', name: '台股少年神', updatedAt: 1000 },
  saves: {
    normal: { updatedAt: 3000, data: normalNew },
    leek: { updatedAt: 3200, data: leekNew },
  },
  leaderboard: [{ id: 'rec_hero_1', name: '台股少年神', netAssets: 5800000 }],
  leaderboardSettings: { sortBy: 'returnPct', includeBankrupt: true, defaultTab: 'all' },
  settingsUpdatedAt: 3100,
};

const devACtrl = TwCloudSync.createCloudSyncController({
  fetchImpl: createMockFetch(),
  loadGis: createMockGis('tok_dev_a'),
  storage: devAStore,
  sessionStore: devASess,
  isOriginSupported: () => true,
  getLocalSnapshot: () => devAData,
  applyMergedSnapshot: (m) => { devAData = m; },
});
assert.equal(devACtrl.setCustomClientId('999888777666-stockgod.apps.googleusercontent.com').ok, true);
const signInA = await devACtrl.signIn();
assert.equal(signInA.ok, true);
assert.equal(signInA.email, 'hero@gmail.com');
assert.equal(mockDriveStore.size, 1, '裝置 A 首次登入應於 appDataFolder 建立 1 筆存檔');
assert.equal(devACtrl.getStatus().state, 'synced');

// 裝置 A 繼續遊玩並背景更新 -> 應走 PATCH uploadType=media 而非重複建檔
const normalNewer = JSON.stringify({ year: 1, totalDaysElapsed: 25, minuteIndex: 200, gameMode: 'normal' });
devAData.saves.normal = { updatedAt: 5000, data: normalNewer };
const flushA = await devACtrl.flushUploadNow();
assert.equal(flushA.ok, true);
assert.equal(mockDriveStore.size, 1, '背景更新應覆寫同一個 fileId 而非產生重複檔案');
assert.ok(httpLog.some((r) => r.method === 'PATCH' && r.url.includes('uploadType=media')), '應使用 PATCH uploadType=media 更新');

// 裝置 B（全新空瀏覽器）：登入同一 Google 帳號 -> 自動下載裝置 A 的一般模式、韭留美模式與榜單！
const devBStore = createMemStore();
const devBSess = createMemStore();
let devBData = {
  profile: { email: '', name: '', updatedAt: 0 },
  saves: { normal: { updatedAt: 0, data: null }, leek: { updatedAt: 0, data: null } },
  leaderboard: [],
  leaderboardSettings: null,
  settingsUpdatedAt: 0,
};
let devBAuthEmail = '';

const devBCtrl = TwCloudSync.createCloudSyncController({
  fetchImpl: createMockFetch(),
  loadGis: createMockGis('tok_dev_b'),
  storage: devBStore,
  sessionStore: devBSess,
  isOriginSupported: () => true,
  onAuthenticated: (u) => { devBAuthEmail = u.email; },
  getLocalSnapshot: () => devBData,
  applyMergedSnapshot: (m) => { devBData = m; },
});
devBCtrl.setCustomClientId('999888777666-stockgod.apps.googleusercontent.com');
const signInB = await devBCtrl.signIn();
assert.equal(signInB.ok, true);
assert.equal(devBAuthEmail, 'hero@gmail.com');
assert.equal(devBData.saves.normal.data, normalNewer, '裝置 B 必須精準還原裝置 A 最新一般模式存檔');
assert.equal(devBData.saves.leek.data, leekNew, '裝置 B 必須精準還原裝置 A 最新韭留美模式存檔');
assert.equal(devBData.leaderboard.length, 1, '裝置 B 必須同步好友榜單');
assert.equal(devBData.leaderboardSettings.sortBy, 'returnPct', '裝置 B 必須同步榜單設定');
console.log('✅ 3. 裝置 A 上傳 (POST/PATCH) → 裝置 B 無縫跨裝置還原（雙模式＋榜單＋設定）驗證通過');

// 4. 雲端檔案遭手動清除 (PATCH 404) 時自動降級重新建立
mockDriveStore.clear();
const recoverRes = await devACtrl.flushUploadNow();
assert.equal(recoverRes.ok, true, 'PATCH 遇 404 應自動重新 POST 建立新檔');
assert.equal(mockDriveStore.size, 1, '應於 appDataFolder 重建雲端存檔');
console.log('✅ 4. 雲端檔案遺失 (404) 自動重建恢復機制驗證通過');

// 5. 同分頁 sessionStorage 還原 + 401 權杖過期優雅降級 + userinfo 500 備援
const devBReloaded = TwCloudSync.createCloudSyncController({
  fetchImpl: createMockFetch({ force401: true }),
  loadGis: createMockGis('tok_dev_b'),
  storage: devBStore,
  sessionStore: devBSess,
  isOriginSupported: () => true,
  getLocalSnapshot: () => devBData,
  applyMergedSnapshot: () => {},
});
assert.equal(devBReloaded.restoreSessionIfValid('hero@gmail.com'), true, '有效 sessionStorage 應可免彈窗還原');
const expiredSync = await devBReloaded.syncNow();
assert.equal(expiredSync.ok, false);
assert.equal(expiredSync.expired, true);
assert.equal(devBReloaded.getStatus().state, 'token_expired', '遇 401 應優雅轉入 token_expired 而不遺失本機存檔');

// userinfo 500 備援 Drive about API
const fallbackProfile = await TwCloudSync.fetchGoogleUserProfile('tok_ok', createMockFetch({ failUserinfo: true }));
assert.equal(fallbackProfile.email, 'hero@gmail.com');
assert.equal(fallbackProfile.name, 'Drive備援名稱');
console.log('✅ 5. Session 還原、401 權杖過期優雅處理與 Drive About 備援驗證通過');

console.log('🎉 所有 Google 雲端存檔自動化測試（5/5）全數通過！');
