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

// 6. 並發互斥佇列 + 寫入前合併（Merge-Before-Write）：防止裝置 A 上傳覆寫掉裝置 B 較新的另一模式進度，且不產生重複檔
const raceDriveStore = new Map();
let raceFileCounter = 1;
const raceFetch = async (url, opts = {}) => {
  const method = (opts.method || 'GET').toUpperCase();
  // 人為加入微幅非同步延遲以觸發並發競爭條件
  await new Promise((r) => setTimeout(r, 15));
  if (url.includes('/oauth2/v3/userinfo')) {
    return { status: 200, ok: true, json: async () => ({ email: 'race@gmail.com', name: '競態測試員' }) };
  }
  if (method === 'GET' && url.includes('/drive/v3/files?spaces=appDataFolder')) {
    const files = [];
    for (const [id, rec] of raceDriveStore.entries()) {
      files.push({ id, name: rec.name, modifiedTime: new Date().toISOString() });
    }
    return { status: 200, ok: true, json: async () => ({ files }) };
  }
  const mediaMatch = url.match(/\/drive\/v3\/files\/([^?]+)\?alt=media/);
  if (method === 'GET' && mediaMatch) {
    const rec = raceDriveStore.get(decodeURIComponent(mediaMatch[1]));
    if (!rec) return { status: 404, ok: false, text: async () => '' };
    return { status: 200, ok: true, text: async () => rec.content };
  }
  if (method === 'POST' && url.includes('/upload/drive/v3/files?uploadType=multipart')) {
    const ct = opts.headers['Content-Type'] || '';
    const bMatch = ct.match(/boundary=([^\s;]+)/);
    const parts = String(opts.body).split(`--${bMatch[1]}`).filter((p) => p.includes('\r\n\r\n'));
    const content = parts[1].split('\r\n\r\n')[1].trim();
    const id = `race_file_${raceFileCounter++}`;
    raceDriveStore.set(id, { name: TwCloudSync.CLOUD_FILE_NAME, parents: ['appDataFolder'], content });
    return { status: 200, ok: true, json: async () => ({ id }) };
  }
  const patchMatch = url.match(/\/upload\/drive\/v3\/files\/([^?]+)\?uploadType=media/);
  if (method === 'PATCH' && patchMatch) {
    const rec = raceDriveStore.get(decodeURIComponent(patchMatch[1]));
    if (!rec) return { status: 404, ok: false, json: async () => ({}) };
    rec.content = String(opts.body);
    return { status: 200, ok: true, json: async () => ({ id: decodeURIComponent(patchMatch[1]) }) };
  }
  if (url.includes('oauth2.googleapis.com/revoke')) {
    return { status: 200, ok: true, text: async () => '' };
  }
  throw new Error(`Unexpected race fetch: ${method} ${url}`);
};

let dev1Snap = {
  profile: { email: 'race@gmail.com', name: '競態測試員', updatedAt: 1000 },
  saves: { normal: { updatedAt: 2000, data: normalOld }, leek: { updatedAt: 1000, data: null } },
  leaderboard: [],
};
const dev1Ctrl = TwCloudSync.createCloudSyncController({
  fetchImpl: raceFetch,
  loadGis: createMockGis('tok_race_1'),
  storage: createMemStore(),
  sessionStore: createMemStore(),
  isOriginSupported: () => true,
  getLocalSnapshot: () => dev1Snap,
  applyMergedSnapshot: (m) => { dev1Snap = m; },
});
dev1Ctrl.setCustomClientId('999888777666-stockgod.apps.googleusercontent.com');
await dev1Ctrl.signIn();

// 同時並發呼叫 syncNow + flushUploadNow -> 必須序列化且只保留單一檔案
dev1Snap.saves.normal = { updatedAt: 4000, data: normalNew };
const [r1, r2] = await Promise.all([dev1Ctrl.syncNow(), dev1Ctrl.flushUploadNow()]);
assert.equal(r1.ok, true);
assert.equal(r2.ok, true);
assert.equal(raceDriveStore.size, 1, '並發同步與上傳不得建立重複雲端檔案');

// 模擬裝置 B 在雲端寫入更新的 leek 模式存檔（ts=8000），接著裝置 A 更新 normal（ts=9000）並上傳 -> 必須保留裝置 B 的 leek！
const onlyFile = [...raceDriveStore.values()][0];
const cloudObj = JSON.parse(onlyFile.content);
cloudObj.saves.leek = { updatedAt: 8000, data: leekNew };
onlyFile.content = JSON.stringify(cloudObj);

dev1Snap.saves.normal = { updatedAt: 9000, data: JSON.stringify({ year: 2, totalDaysElapsed: 60, gameMode: 'normal' }) };
const mbwRes = await dev1Ctrl.flushUploadNow();
assert.equal(mbwRes.ok, true);
const finalCloudObj = JSON.parse([...raceDriveStore.values()][0].content);
assert.equal(finalCloudObj.saves.leek.data, leekNew, 'Merge-before-write 必須完整保留他機較新的韭留美模式存檔');
assert.equal(dev1Snap.saves.leek.data, leekNew, 'Merge-before-write 亦須將他機較新模式回寫至本機狀態');
console.log('✅ 6. 並發互斥鎖與 Merge-Before-Write（零重複建檔、零跨模式靜默覆寫）驗證通過');

// 7. 榜單合併進階驗證：同筆數 ID 差異偵測、截斷 40 筆前先依績效排序、刪除與清空墓碑同步
const localRecsSameLen = [{ id: 'rec_A', name: '玩家A', netAssets: 3000000, returnPct: 200 }];
const cloudRecsSameLen = [{ id: 'rec_B', name: '玩家B', netAssets: 4000000, returnPct: 300 }];
const diffMerge = TwCloudSync.mergeCloudAndLocalSnapshot(
  { saves: {}, leaderboard: localRecsSameLen },
  { saves: {}, leaderboard: cloudRecsSameLen }
);
assert.equal(diffMerge.needsLocalApply, true, '本機與雲端榜單筆數相同但內容不同時必須觸發 needsLocalApply');
assert.equal(diffMerge.needsCloudUpload, true, '本機與雲端榜單筆數相同但內容不同時必須觸發 needsCloudUpload');
assert.equal(diffMerge.merged.leaderboard.length, 2);

// 45 筆高績效 + 低績效混合 -> 截斷至 40 筆時必須保留最高績效者，不得丟棄最強紀錄
const manyRecs = [];
for (let i = 0; i < 42; i++) {
  manyRecs.push({ id: `low_${i}`, name: `低分${i}`, netAssets: 1100000 + i * 1000, returnPct: 10 + i * 0.1 });
}
const topRec = { id: 'top_goat', name: '股神本人', netAssets: 99999999, returnPct: 9899 };
const capMerge = TwCloudSync.mergeCloudAndLocalSnapshot(
  { saves: {}, leaderboard: manyRecs },
  { saves: {}, leaderboard: [topRec] }
);
assert.equal(capMerge.merged.leaderboard.length, 40, '榜單上限應精確截斷至 40 筆');
assert.equal(capMerge.merged.leaderboard[0].id, 'top_goat', '截斷 40 筆前應先排序，絕不可丟棄最高績效紀錄');

// 單筆刪除墓碑（leaderboardDeletedIds）與清空墓碑（leaderboardClearedAt）防止舊紀錄跨裝置復活
const delMerge = TwCloudSync.mergeCloudAndLocalSnapshot(
  {
    saves: {},
    leaderboard: [{ id: 'keep_1', name: '保留', netAssets: 2000000, updatedAt: 5000 }],
    leaderboardDeletedIds: ['del_me'],
    leaderboardClearedAt: 4000,
  },
  {
    saves: {},
    leaderboard: [
      { id: 'del_me', name: '應被刪', netAssets: 9000000, updatedAt: 3000 },
      { id: 'old_before_clear', name: '清空前舊紀錄', netAssets: 8000000, updatedAt: 2000 },
      { id: 'new_after_clear', name: '清空後新紀錄', netAssets: 6000000, updatedAt: 6000 },
    ],
    leaderboardDeletedIds: [],
    leaderboardClearedAt: 0,
  }
);
const mergedIds = delMerge.merged.leaderboard.map((r) => r.id);
assert.ok(mergedIds.includes('keep_1'), '應保留有效本機紀錄');
assert.ok(mergedIds.includes('new_after_clear'), '清空時間點之後的新紀錄應保留');
assert.ok(!mergedIds.includes('del_me'), '已寫入 leaderboardDeletedIds 墓碑的紀錄不可復活');
assert.ok(!mergedIds.includes('old_before_clear'), '早於 leaderboardClearedAt 的舊紀錄不可復活');
console.log('✅ 7. 榜單合併（同長 ID 差異偵測、先排序再截斷 40 筆、刪除／清空墓碑不復活）驗證通過');

// 8. 損毀雲端 JSON 防護（不誤覆寫雲端資料）與 signOut 非 GIS 備援撤銷權杖
const corruptStore = new Map([
  ['bad_file_1', { name: TwCloudSync.CLOUD_FILE_NAME, parents: ['appDataFolder'], content: '{CORRUPT_JSON_TRUNCATED' }],
]);
const corruptFetch = async (url, opts = {}) => {
  const method = (opts.method || 'GET').toUpperCase();
  if (url.includes('/oauth2/v3/userinfo')) {
    return { status: 200, ok: true, json: async () => ({ email: 'corrupt@gmail.com', name: '受損測試' }) };
  }
  if (method === 'GET' && url.includes('/drive/v3/files?spaces=appDataFolder')) {
    return { status: 200, ok: true, json: async () => ({ files: [{ id: 'bad_file_1', name: TwCloudSync.CLOUD_FILE_NAME }] }) };
  }
  if (method === 'GET' && url.includes('alt=media')) {
    return { status: 200, ok: true, text: async () => corruptStore.get('bad_file_1').content };
  }
  if (url.includes('oauth2.googleapis.com/revoke')) {
    revokeCalledCount += 1;
    return { status: 200, ok: true, text: async () => '' };
  }
  if (method === 'PATCH' || method === 'POST') {
    throw new Error('損毀雲端 JSON 絕不應被靜默覆寫！');
  }
  throw new Error(`Unexpected corruptFetch: ${method} ${url}`);
};
let revokeCalledCount = 0;
const corruptCtrl = TwCloudSync.createCloudSyncController({
  fetchImpl: corruptFetch,
  loadGis: createMockGis('tok_corrupt_test'),
  storage: createMemStore(),
  sessionStore: createMemStore(),
  isOriginSupported: () => true,
  getLocalSnapshot: () => ({ saves: { normal: { updatedAt: 1000, data: normalOld } }, leaderboard: [] }),
  applyMergedSnapshot: () => {},
});
corruptCtrl.setCustomClientId('999888777666-stockgod.apps.googleusercontent.com');
const corruptSignIn = await corruptCtrl.signIn();
assert.equal(corruptSignIn.ok, false, '雲端 JSON 損毀時 signIn 應回報 ok: false 提醒使用者');
assert.equal(corruptSignIn.email, 'corrupt@gmail.com');
assert.equal(corruptSignIn.syncResult.ok, false, '雲端 JSON 損毀時同步應回報錯誤而非視為空檔覆寫');
assert.equal(corruptStore.get('bad_file_1').content, '{CORRUPT_JSON_TRUNCATED', '受損雲端檔案不得被靜默覆寫');

// signOut 在 window.google 不存在時，應透過 oauth2.googleapis.com/revoke 撤銷權杖
corruptCtrl.signOut();
await new Promise((r) => setTimeout(r, 20));
assert.equal(corruptCtrl.getStatus().isConnected, false, 'signOut 後必須中斷連線狀態');
assert.ok(revokeCalledCount >= 1, '非 GIS 環境下 signOut 應透過 OAuth2 revoke 端點撤銷存取權杖');
console.log('✅ 8. 損毀雲端 JSON 保護（不覆寫）與 signOut 非 GIS 權杖撤銷備援驗證通過');

console.log('🎉 所有 Google 雲端存檔自動化測試（8/8）全數通過！');
