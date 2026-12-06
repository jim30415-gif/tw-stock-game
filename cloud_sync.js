// ============================================================================
// 《少年股神》Google OAuth + Google Drive (appDataFolder) 跨裝置雲端同步模組
// 純前端無伺服器架構：使用 Google Identity Services (GIS) 取得授權，
// 將一般模式存檔、特殊模式存檔、帳號暱稱與好友榜單安全存於玩家個人
// Google 雲端硬碟專屬隱藏空間（appDataFolder），無法存取玩家其他雲端檔案。
// ============================================================================

const CLOUD_FILE_NAME = 'tw_stock_god_cloud_save_v1.json';
const GOOGLE_CLOUD_SCOPES = 'https://www.googleapis.com/auth/drive.appdata openid email profile';
const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const LS_CUSTOM_GOOGLE_CID = 'tw_blind_stock_google_client_id_v1';
const SS_OAUTH_SESSION = 'tw_blind_stock_google_oauth_session_v1';
const CLOUD_FETCH_TIMEOUT_MS = 15000;
const OAUTH_POPUP_TIMEOUT_MS = 90000;
const MAX_CLOCK_SKEW_FUTURE_MS = 24 * 60 * 60 * 1000; // 容許最多 +24 小時時鐘偏差，防 Infinity／未來世紀毒化
const MAX_CLOUD_PAYLOAD_BYTES = 4.6 * 1024 * 1024; // 留緩衝避免觸及 Google Drive 5 MB simple/multipart 上限

// 若部署於 GitHub Pages 等無環境變數平台，可直接將公開的 Google OAuth Web Client ID 填於此處；
// 若部署於 Vercel，建議直接設定 GOOGLE_CLIENT_ID 環境變數，build.mjs 會於建置時自動注入。
const DEFAULT_GOOGLE_CLIENT_ID = '';

function isValidGoogleClientId(cid) {
  const s = String(cid || '').trim();
  return s.length >= 20 && s.endsWith('.apps.googleusercontent.com') && !/\s/.test(s);
}

function sanitizeHttpsUrl(url) {
  const s = String(url || '').trim();
  if (!s) return '';
  return /^https:\/\/[^\s"'<>]+$/i.test(s) ? s.slice(0, 512) : '';
}

function sanitizeTimestamp(rawTs, fallbackIfPositive = 0) {
  const n = Number(rawTs);
  if (!Number.isFinite(n) || n <= 0) return fallbackIfPositive;
  const maxAllowed = Date.now() + MAX_CLOCK_SKEW_FUTURE_MS;
  return Math.min(Math.floor(n), maxAllowed);
}

function getBuildInjectedGoogleClientId() {
  try {
    if (typeof window !== 'undefined' && typeof window.__GOOGLE_CLIENT_ID__ === 'string') {
      return window.__GOOGLE_CLIENT_ID__.trim();
    }
  } catch {}
  return '';
}

function isSupportedOAuthOrigin() {
  try {
    if (typeof window === 'undefined' || !window.location) return false;
    const proto = window.location.protocol;
    const host = String(window.location.hostname || '').toLowerCase();
    if (proto === 'https:') return true;
    if (proto === 'http:') {
      return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
    }
    return false;
  } catch {
    return false;
  }
}

function parseSaveProgressScore(rawData) {
  if (!rawData || typeof rawData !== 'string') return -1;
  try {
    const p = JSON.parse(rawData);
    if (!p || typeof p !== 'object') return -1;
    return (Number(p.totalDaysElapsed) || 0) * 1000 + (Number(p.minuteIndex) || 0);
  } catch {
    return -1;
  }
}

function normalizeSaveSlot(slot) {
  if (!slot || typeof slot !== 'object') {
    return { updatedAt: 0, data: null };
  }
  const hasData = typeof slot.data === 'string' && slot.data.length > 0;
  const ts = sanitizeTimestamp(slot.updatedAt, hasData ? 1 : 0);
  return {
    updatedAt: ts,
    data: hasData ? slot.data : null,
  };
}

function pickNewerSaveSlot(localSlotRaw, cloudSlotRaw) {
  const localSlot = normalizeSaveSlot(localSlotRaw);
  const cloudSlot = normalizeSaveSlot(cloudSlotRaw);

  // 兩邊皆完全無紀錄且無刪除墓碑
  if (localSlot.updatedAt === 0 && cloudSlot.updatedAt === 0 && !localSlot.data && !cloudSlot.data) {
    return { chosen: { updatedAt: 0, data: null }, winner: 'same' };
  }

  // 內容完全一致時取較新時間戳
  if (localSlot.data === cloudSlot.data) {
    return {
      chosen: {
        updatedAt: Math.max(localSlot.updatedAt, cloudSlot.updatedAt),
        data: localSlot.data,
      },
      winner: 'same',
    };
  }

  // 嚴格時間戳優先（支援重置墓碑：若裝置 A 明確清空存檔且時間戳更新，裝置 B 同步後亦會尊重清空）
  if (cloudSlot.updatedAt > localSlot.updatedAt) {
    return { chosen: cloudSlot, winner: 'cloud' };
  }
  if (localSlot.updatedAt > cloudSlot.updatedAt) {
    return { chosen: localSlot, winner: 'local' };
  }

  // 時間戳相等時，優先保留有資料且天數／分鐘進度較高者
  const localScore = parseSaveProgressScore(localSlot.data);
  const cloudScore = parseSaveProgressScore(cloudSlot.data);
  if (cloudScore > localScore) {
    return { chosen: cloudSlot, winner: 'cloud' };
  }
  if (localScore > cloudScore) {
    return { chosen: localSlot, winner: 'local' };
  }
  return { chosen: localSlot.data ? localSlot : cloudSlot, winner: localSlot.data ? 'local' : 'cloud' };
}

function sanitizeLeaderboardRecord(item) {
  if (!item || typeof item !== 'object') return null;
  const id = String(item.id || '').trim().slice(0, 120);
  if (!id || id.startsWith('npc_friend_')) return null;
  const netAssets = Number(item.netAssets);
  const returnPct = Number(item.returnPct);
  const year = Math.max(1, Math.floor(Number(item.year) || 1));
  const days = Math.max(0, Math.floor(Number(item.days) || 0));
  const rawSavedTs =
    item.savedAt !== undefined
      ? item.savedAt
      : item.updatedAtMs !== undefined
        ? item.updatedAtMs
        : typeof item.updatedAt === 'number'
          ? item.updatedAt
          : 0;
  const savedAt = sanitizeTimestamp(rawSavedTs, 0);
  return {
    ...item,
    id,
    name: String(item.name || '股神玩家').trim().slice(0, 30),
    email: String(item.email || '').trim().slice(0, 64),
    title: String(item.title || '').trim().slice(0, 24),
    grade: String(item.grade || 'C').trim().slice(0, 6),
    status: item.status === 'bankrupt' ? 'bankrupt' : 'settled',
    netAssets: Number.isFinite(netAssets) ? Math.round(netAssets) : 0,
    returnPct: Number.isFinite(returnPct) ? returnPct : 0,
    year,
    days,
    savedAt,
  };
}

function mergeLeaderboardLists(localList, cloudList, deletedIds = [], clearedAt = 0) {
  const deletedSet = new Set(Array.isArray(deletedIds) ? deletedIds.map((x) => String(x || '')) : []);
  const clearTs = sanitizeTimestamp(clearedAt, 0);
  const map = new Map();

  const ingest = (arr) => {
    if (!Array.isArray(arr)) return;
    for (const rawItem of arr) {
      const item = sanitizeLeaderboardRecord(rawItem);
      if (!item) continue;
      if (deletedSet.has(item.id)) continue;
      if (clearTs > 0 && item.savedAt <= clearTs) continue;
      const existing = map.get(item.id);
      if (!existing || (item.savedAt || 0) > (existing.savedAt || 0)) {
        map.set(item.id, item);
      }
    }
  };
  ingest(localList);
  ingest(cloudList);

  // 排序後再截斷上限 40 筆（先留已通關與高淨值／最新紀錄，絕不因插序丟棄雲端高分）
  const sorted = Array.from(map.values()).sort((a, b) => {
    const aAlive = a.status !== 'bankrupt' ? 1 : 0;
    const bAlive = b.status !== 'bankrupt' ? 1 : 0;
    if (aAlive !== bAlive) return bAlive - aAlive;
    if (b.netAssets !== a.netAssets) return b.netAssets - a.netAssets;
    return (b.savedAt || 0) - (a.savedAt || 0);
  });
  return sorted.slice(0, 40);
}

function leaderboardSignature(arr) {
  if (!Array.isArray(arr) || arr.length === 0) return '';
  return arr
    .map((x) => `${x.id}:${x.netAssets}:${x.savedAt || 0}:${x.name || ''}`)
    .sort()
    .join('|');
}

/**
 * 純函式：雙向合併本機與雲端存檔快照（支援雙模式獨立取新、重置墓碑、榜單排序去重聯集與刪除墓碑）
 */
function mergeCloudAndLocalSnapshot(localSnap, cloudSnap) {
  const loc = localSnap || {};
  const cld = cloudSnap || null;

  const locSaves = (loc.saves && typeof loc.saves === 'object') ? loc.saves : {};
  const cldSaves = (cld && cld.saves && typeof cld.saves === 'object') ? cld.saves : {};

  const normalMerge = pickNewerSaveSlot(locSaves.normal, cldSaves.normal);
  const leekMerge = pickNewerSaveSlot(locSaves.leek, cldSaves.leek);

  const locDeleted = Array.isArray(loc.leaderboardDeletedIds) ? loc.leaderboardDeletedIds : [];
  const cldDeleted = Array.isArray(cld && cld.leaderboardDeletedIds) ? cld.leaderboardDeletedIds : [];
  const mergedDeletedIds = Array.from(new Set([...locDeleted, ...cldDeleted].map((x) => String(x || '')).filter(Boolean))).slice(-100);
  const locClearedAt = sanitizeTimestamp(loc.leaderboardClearedAt, 0);
  const cldClearedAt = sanitizeTimestamp(cld && cld.leaderboardClearedAt, 0);
  const mergedClearedAt = Math.max(locClearedAt, cldClearedAt);

  const mergedLeaderboard = mergeLeaderboardLists(
    loc.leaderboard,
    cld ? cld.leaderboard : [],
    mergedDeletedIds,
    mergedClearedAt
  );

  const locSettingsTs = sanitizeTimestamp(loc.settingsUpdatedAt, 0);
  const cldSettingsTs = sanitizeTimestamp(cld && cld.settingsUpdatedAt, 0);
  const mergedSettings =
    cld && cld.leaderboardSettings && (cldSettingsTs > locSettingsTs || !loc.leaderboardSettings)
      ? cld.leaderboardSettings
      : (loc.leaderboardSettings || (cld ? cld.leaderboardSettings : null));
  const settingsUpdatedAt = Math.max(locSettingsTs, cldSettingsTs);

  const locProfile = (loc.profile && typeof loc.profile === 'object') ? loc.profile : {};
  const cldProfile = (cld && cld.profile && typeof cld.profile === 'object') ? cld.profile : {};
  const locProfTs = sanitizeTimestamp(locProfile.updatedAt, 0);
  const cldProfTs = sanitizeTimestamp(cldProfile.updatedAt, 0);
  const chosenName =
    cldProfile.name && (cldProfTs > locProfTs || !locProfile.name)
      ? String(cldProfile.name).trim().slice(0, 24)
      : String(locProfile.name || cldProfile.name || '').trim().slice(0, 24);

  const mergedProfile = {
    email: String(locProfile.email || cldProfile.email || '').trim().toLowerCase(),
    name: chosenName,
    picture: sanitizeHttpsUrl(locProfile.picture) || sanitizeHttpsUrl(cldProfile.picture) || '',
    updatedAt: Math.max(locProfTs, cldProfTs),
  };

  const now = Date.now();
  const merged = {
    schemaVersion: 1,
    updatedAt: Math.max(now, sanitizeTimestamp(loc.updatedAt, 0), sanitizeTimestamp(cld && cld.updatedAt, 0)),
    profile: mergedProfile,
    saves: {
      normal: normalMerge.chosen,
      leek: leekMerge.chosen,
    },
    leaderboard: mergedLeaderboard,
    leaderboardDeletedIds: mergedDeletedIds,
    leaderboardClearedAt: mergedClearedAt,
    leaderboardSettings: mergedSettings,
    settingsUpdatedAt,
  };

  const mergedSig = leaderboardSignature(mergedLeaderboard);
  const localSanitizedLb = mergeLeaderboardLists(loc.leaderboard, [], [], 0);
  const cloudSanitizedLb = mergeLeaderboardLists(cld ? cld.leaderboard : [], [], [], 0);
  const localLbDiffers = mergedSig !== leaderboardSignature(localSanitizedLb) || mergedDeletedIds.length > locDeleted.length || mergedClearedAt > locClearedAt;
  const cloudLbDiffers = mergedSig !== leaderboardSignature(cloudSanitizedLb) || mergedDeletedIds.length > cldDeleted.length || mergedClearedAt > cldClearedAt;

  const needsLocalApply =
    normalMerge.winner === 'cloud' ||
    leekMerge.winner === 'cloud' ||
    localLbDiffers ||
    (Boolean(cld && cld.leaderboardSettings) && (cldSettingsTs > locSettingsTs || !loc.leaderboardSettings)) ||
    (Boolean(cldProfile.name) && (cldProfTs > locProfTs || !locProfile.name));

  const needsCloudUpload =
    !cld ||
    normalMerge.winner === 'local' ||
    leekMerge.winner === 'local' ||
    cloudLbDiffers ||
    (Boolean(loc.leaderboardSettings) && (locSettingsTs > cldSettingsTs || !(cld && cld.leaderboardSettings))) ||
    (Boolean(locProfile.name) && (locProfTs > cldProfTs || !cldProfile.name));

  return {
    merged,
    winners: {
      normal: normalMerge.winner,
      leek: leekMerge.winner,
    },
    needsLocalApply,
    needsCloudUpload,
  };
}

// ---------------- Google Drive API v3 (appDataFolder) REST 封裝 ----------------

function createCloudHttpError(status, message) {
  const err = new Error(message || `Google API HTTP ${status}`);
  err.status = status;
  return err;
}

async function fetchWithTimeout(fetchImpl, url, opts = {}, timeoutMs = CLOUD_FETCH_TIMEOUT_MS, parentSignal = null) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('目前環境不支援網路請求 (fetch)');
  }
  const hasAbort = typeof AbortController === 'function';
  if (!hasAbort) {
    return await fetchImpl(url, opts);
  }
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try { controller.abort(); } catch {}
  }, timeoutMs);

  const onParentAbort = () => {
    try { controller.abort(); } catch {}
  };
  if (parentSignal) {
    if (parentSignal.aborted) {
      clearTimeout(timer);
      const abErr = new Error('同步作業已取消');
      abErr.aborted = true;
      throw abErr;
    }
    parentSignal.addEventListener('abort', onParentAbort, { once: true });
  }

  try {
    return await fetchImpl(url, { ...opts, signal: controller.signal });
  } catch (err) {
    if (timedOut) {
      throw new Error('連線 Google 雲端逾時，請檢查網路狀態後重試');
    }
    if (parentSignal && parentSignal.aborted) {
      const abErr = new Error('同步作業已取消');
      abErr.aborted = true;
      throw abErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (parentSignal) parentSignal.removeEventListener('abort', onParentAbort);
  }
}

async function fetchGoogleUserProfile(accessToken, fetchImpl = fetch, signal = null) {
  // 優先使用 OIDC userinfo，失敗時以 Drive about API 作為備援
  try {
    const resp = await fetchWithTimeout(
      fetchImpl,
      'https://www.googleapis.com/oauth2/v3/userinfo',
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
      },
      CLOUD_FETCH_TIMEOUT_MS,
      signal
    );
    if (resp.status === 401) throw createCloudHttpError(401, 'Google 登入憑證已過期');
    if (resp.ok) {
      const data = await resp.json();
      if (data && data.email) {
        return {
          email: String(data.email).trim().toLowerCase(),
          name: String(data.name || data.given_name || data.email.split('@')[0]).trim().slice(0, 24),
          picture: sanitizeHttpsUrl(data.picture),
        };
      }
    }
  } catch (err) {
    if (err && (err.status === 401 || err.aborted)) throw err;
  }

  const aboutResp = await fetchWithTimeout(
    fetchImpl,
    'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,photoLink)',
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    CLOUD_FETCH_TIMEOUT_MS,
    signal
  );
  if (aboutResp.status === 401) throw createCloudHttpError(401, 'Google 登入憑證已過期');
  if (!aboutResp.ok) {
    throw createCloudHttpError(aboutResp.status, `無法取得 Google 帳號資料 (${aboutResp.status})`);
  }
  const aboutData = await aboutResp.json();
  const u = (aboutData && aboutData.user) || {};
  if (!u.emailAddress) {
    throw new Error('無法自 Google 取得信箱資訊，請確認已同意 email 權限');
  }
  return {
    email: String(u.emailAddress).trim().toLowerCase(),
    name: String(u.displayName || u.emailAddress.split('@')[0]).trim().slice(0, 24),
    picture: sanitizeHttpsUrl(u.photoLink),
  };
}

async function findDriveAppDataFile(accessToken, fetchImpl = fetch, signal = null) {
  const q = encodeURIComponent(`name='${CLOUD_FILE_NAME}' and trashed=false`);
  const url =
    `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}` +
    `&fields=files(id,name,modifiedTime)&orderBy=modifiedTime%20desc&pageSize=5`;

  const resp = await fetchWithTimeout(
    fetchImpl,
    url,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    CLOUD_FETCH_TIMEOUT_MS,
    signal
  );
  if (resp.status === 401) throw createCloudHttpError(401, 'Google 授權已過期');
  if (!resp.ok) {
    let detail = '';
    try {
      const errJson = await resp.json();
      detail = errJson && errJson.error && errJson.error.message ? `：${errJson.error.message}` : '';
    } catch {}
    throw createCloudHttpError(resp.status, `查詢雲端存檔失敗 (${resp.status})${detail}`);
  }
  const data = await resp.json();
  const files = Array.isArray(data && data.files) ? data.files : [];
  return files.length > 0 ? files[0] : null;
}

async function downloadDriveAppDataFile(accessToken, fileId, fetchImpl = fetch, signal = null) {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
  const resp = await fetchWithTimeout(
    fetchImpl,
    url,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    CLOUD_FETCH_TIMEOUT_MS,
    signal
  );
  if (resp.status === 401) throw createCloudHttpError(401, 'Google 授權已過期');
  if (resp.status === 404) return null;
  if (!resp.ok) {
    throw createCloudHttpError(resp.status, `下載雲端存檔失敗 (${resp.status})`);
  }
  const text = await resp.text();
  if (!text || !text.trim()) return null;
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('格式非有效 JSON 物件');
    }
    return parsed;
  } catch (e) {
    const parseErr = new Error(`雲端存檔格式異常，為防覆蓋已中止本次寫入（${e.message || 'JSON 解析失敗'}）`);
    parseErr.corruptCloud = true;
    throw parseErr;
  }
}

function buildMultipartRelatedBody(metadataObj, contentJsonStr, boundary) {
  return (
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadataObj)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${contentJsonStr}\r\n` +
    `--${boundary}--\r\n`
  );
}

async function uploadDriveAppDataFile(accessToken, payloadObj, existingFileId = null, fetchImpl = fetch, signal = null) {
  const contentStr = JSON.stringify(payloadObj);
  if (contentStr.length > MAX_CLOUD_PAYLOAD_BYTES) {
    throw new Error('存檔體積過大，暫停上傳以避免超出 Google Drive 單次請求上限');
  }

  // 已有 fileId 時使用 PATCH uploadType=media（不傳 parents，避免 appDataFolder 403 錯誤）
  if (existingFileId) {
    const patchUrl = `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFileId)}?uploadType=media&fields=id,modifiedTime`;
    const patchResp = await fetchWithTimeout(
      fetchImpl,
      patchUrl,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
        },
        body: contentStr,
      },
      CLOUD_FETCH_TIMEOUT_MS,
      signal
    );
    if (patchResp.status === 401) throw createCloudHttpError(401, 'Google 授權已過期');
    if (patchResp.ok) {
      return await patchResp.json();
    }
    // 若檔案已在雲端被手動清除 (404)，自動降級為重新建立
    if (patchResp.status !== 404) {
      let detail = '';
      try {
        const ej = await patchResp.json();
        detail = ej && ej.error && ej.error.message ? `：${ej.error.message}` : '';
      } catch {}
      throw createCloudHttpError(patchResp.status, `更新雲端存檔失敗 (${patchResp.status})${detail}`);
    }
  }

  // 首次建立於 appDataFolder（multipart/related），確保 boundary 不與內文衝突
  let boundary = `tw_stock_god_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  while (contentStr.includes(boundary)) {
    boundary += Math.random().toString(36).slice(2, 6);
  }
  const metadata = {
    name: CLOUD_FILE_NAME,
    parents: ['appDataFolder'],
    mimeType: 'application/json',
  };
  const body = buildMultipartRelatedBody(metadata, contentStr, boundary);
  const postUrl = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime';
  const postResp = await fetchWithTimeout(
    fetchImpl,
    postUrl,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    },
    CLOUD_FETCH_TIMEOUT_MS,
    signal
  );
  if (postResp.status === 401) throw createCloudHttpError(401, 'Google 授權已過期');
  if (!postResp.ok) {
    let detail = '';
    try {
      const ej = await postResp.json();
      detail = ej && ej.error && ej.error.message ? `：${ej.error.message}` : '';
    } catch {}
    throw createCloudHttpError(postResp.status, `建立雲端存檔失敗 (${postResp.status})${detail}`);
  }
  return await postResp.json();
}

// ---------------- 動態按需載入 Google Identity Services (GIS) ----------------

let _gisLoadPromise = null;

function defaultLoadGisScript() {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('僅支援於瀏覽器環境進行 Google 登入'));
  }
  if (window.google && window.google.accounts && window.google.accounts.oauth2) {
    return Promise.resolve(window.google);
  }
  if (_gisLoadPromise) return _gisLoadPromise;

  _gisLoadPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GIS_SCRIPT_URL}"]`);
    let scriptEl = existing;
    // 若殘留上次離線失敗的 dead script 標籤，先移除再重新插入避免永遠逾時死鎖
    if (existing && existing.dataset.gisFailed === '1') {
      try { existing.remove(); } catch {}
      scriptEl = null;
    }

    const cleanupFailedScript = () => {
      if (scriptEl) {
        scriptEl.dataset.gisFailed = '1';
        try { scriptEl.remove(); } catch {}
      }
      _gisLoadPromise = null;
    };

    const timer = setTimeout(() => {
      cleanupFailedScript();
      reject(new Error('載入 Google 登入元件逾時，請檢查網路連線或廣告攔截設定'));
    }, 12000);

    const finishOk = () => {
      clearTimeout(timer);
      if (window.google && window.google.accounts && window.google.accounts.oauth2) {
        resolve(window.google);
      } else {
        cleanupFailedScript();
        reject(new Error('Google 登入元件尚未就緒，請稍後再試'));
      }
    };
    const finishErr = () => {
      clearTimeout(timer);
      cleanupFailedScript();
      reject(new Error('無法連線至 Google 登入服務（請確認網路正常）'));
    };

    if (scriptEl) {
      scriptEl.addEventListener('load', finishOk, { once: true });
      scriptEl.addEventListener('error', finishErr, { once: true });
      return;
    }

    scriptEl = document.createElement('script');
    scriptEl.src = GIS_SCRIPT_URL;
    scriptEl.async = true;
    scriptEl.defer = true;
    scriptEl.onload = finishOk;
    scriptEl.onerror = finishErr;
    document.head.appendChild(scriptEl);
  });

  return _gisLoadPromise;
}

// ---------------- 雲端同步控制器工廠 ----------------

function createCloudSyncController(options = {}) {
  const fetchImpl = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  const loadGis = options.loadGis || defaultLoadGisScript;
  const storage = options.storage || {
    get: (k) => {
      try { return localStorage.getItem(k); } catch { return null; }
    },
    set: (k, v) => {
      try { localStorage.setItem(k, v); } catch {}
    },
    remove: (k) => {
      try { localStorage.removeItem(k); } catch {}
    },
  };
  const sessionStore = options.sessionStore || {
    get: (k) => {
      try { return sessionStorage.getItem(k); } catch { return null; }
    },
    set: (k, v) => {
      try { sessionStorage.setItem(k, v); } catch {}
    },
    remove: (k) => {
      try { sessionStorage.removeItem(k); } catch {}
    },
  };
  const getLocalSnapshot = options.getLocalSnapshot || (() => ({}));
  const applyMergedSnapshot = options.applyMergedSnapshot || (() => {});
  const onAuthenticated = options.onAuthenticated || (() => {});
  const onStatusChange = options.onStatusChange || (() => {});
  const checkOriginSupported = options.isOriginSupported || isSupportedOAuthOrigin;

  const runtime = {
    state: 'disconnected', // 'disconnected' | 'signing_in' | 'syncing' | 'synced' | 'token_expired' | 'error'
    accessToken: '',
    tokenExpiresAt: 0,
    email: '',
    name: '',
    picture: '',
    fileId: null,
    lastSyncedAt: 0,
    lastError: '',
    inFlightOp: false,
    pendingUpload: false,
    uploadTimer: null,
    sessionEpoch: 0,
    abortController: null,
    opQueue: Promise.resolve(),
  };

  function getSessionSignal() {
    if (typeof AbortController !== 'function') return null;
    if (!runtime.abortController || runtime.abortController.signal.aborted) {
      runtime.abortController = new AbortController();
    }
    return runtime.abortController.signal;
  }

  function enqueueOp(fn) {
    const run = runtime.opQueue.then(fn, fn);
    runtime.opQueue = run.catch(() => {});
    return run;
  }

  function markStoredGoogleAccount(profile) {
    if (!profile || !profile.email) return;
    if (hasValidToken() && runtime.email.toLowerCase() === profile.email.toLowerCase()) return;
    runtime.email = String(profile.email).trim().toLowerCase();
    runtime.name = String(profile.name || runtime.email.split('@')[0]).trim().slice(0, 24);
    runtime.picture = sanitizeHttpsUrl(profile.picture);
    runtime.accessToken = '';
    runtime.tokenExpiresAt = 0;
    runtime.state = 'token_expired';
    emitChange();
  }

  function resolveClientIdConfig() {
    const buildCid = getBuildInjectedGoogleClientId();
    if (isValidGoogleClientId(buildCid)) {
      return { clientId: buildCid, configuredVia: 'env' };
    }
    if (isValidGoogleClientId(DEFAULT_GOOGLE_CLIENT_ID)) {
      return { clientId: DEFAULT_GOOGLE_CLIENT_ID.trim(), configuredVia: 'code' };
    }
    const customCid = String(storage.get(LS_CUSTOM_GOOGLE_CID) || '').trim();
    if (isValidGoogleClientId(customCid)) {
      return { clientId: customCid, configuredVia: 'custom' };
    }
    return { clientId: '', configuredVia: 'none' };
  }

  function persistSession() {
    if (!runtime.accessToken || !runtime.email) {
      sessionStore.remove(SS_OAUTH_SESSION);
      return;
    }
    try {
      sessionStore.set(
        SS_OAUTH_SESSION,
        JSON.stringify({
          accessToken: runtime.accessToken,
          tokenExpiresAt: runtime.tokenExpiresAt,
          email: runtime.email,
          name: runtime.name,
          picture: runtime.picture,
          fileId: runtime.fileId,
          lastSyncedAt: runtime.lastSyncedAt,
        })
      );
    } catch {}
  }

  function restoreSessionIfValid(expectedEmail = '') {
    try {
      const raw = sessionStore.get(SS_OAUTH_SESSION);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.accessToken || !parsed.email) return false;
      if (expectedEmail && parsed.email.toLowerCase() !== expectedEmail.toLowerCase()) return false;
      if (Date.now() >= (Number(parsed.tokenExpiresAt) || 0)) {
        runtime.email = String(parsed.email).trim().toLowerCase();
        runtime.name = String(parsed.name || '').trim().slice(0, 24);
        runtime.picture = sanitizeHttpsUrl(parsed.picture);
        runtime.fileId = parsed.fileId || null;
        runtime.accessToken = '';
        runtime.tokenExpiresAt = 0;
        runtime.state = 'token_expired';
        sessionStore.remove(SS_OAUTH_SESSION);
        emitChange();
        return false;
      }
      runtime.accessToken = parsed.accessToken;
      runtime.tokenExpiresAt = Number(parsed.tokenExpiresAt) || 0;
      runtime.email = String(parsed.email).trim().toLowerCase();
      runtime.name = String(parsed.name || '').trim().slice(0, 24);
      runtime.picture = sanitizeHttpsUrl(parsed.picture);
      runtime.fileId = parsed.fileId || null;
      runtime.lastSyncedAt = Number(parsed.lastSyncedAt) || 0;
      runtime.state = 'synced';
      emitChange();
      return true;
    } catch {
      return false;
    }
  }

  function emitChange() {
    try {
      onStatusChange(getStatus());
    } catch {}
  }

  function hasValidToken() {
    return Boolean(runtime.accessToken) && Date.now() < runtime.tokenExpiresAt;
  }

  function handleTokenExpired(reasonMsg = 'Google 登入授權已逾時，請點擊重新連線') {
    runtime.accessToken = '';
    runtime.tokenExpiresAt = 0;
    runtime.state = 'token_expired';
    runtime.lastError = reasonMsg;
    sessionStore.remove(SS_OAUTH_SESSION);
    emitChange();
  }

  function getStatus() {
    const cidInfo = resolveClientIdConfig();
    if (runtime.accessToken && Date.now() >= runtime.tokenExpiresAt) {
      runtime.accessToken = '';
      runtime.tokenExpiresAt = 0;
      runtime.state = 'token_expired';
      sessionStore.remove(SS_OAUTH_SESSION);
    }
    return {
      configured: Boolean(cidInfo.clientId),
      configuredVia: cidInfo.configuredVia,
      clientId: cidInfo.clientId,
      isOriginSupported: checkOriginSupported(),
      state: runtime.state,
      isConnected: hasValidToken() && Boolean(runtime.email),
      email: runtime.email,
      name: runtime.name,
      picture: runtime.picture,
      fileId: runtime.fileId,
      lastSyncedAt: runtime.lastSyncedAt,
      lastError: runtime.lastError,
      hasPendingUpload: runtime.pendingUpload,
    };
  }

  function setCustomClientId(rawCid) {
    const cid = String(rawCid || '').trim();
    if (!isValidGoogleClientId(cid)) {
      return {
        ok: false,
        message: 'Client ID 格式不正確（應以 .apps.googleusercontent.com 結尾）',
      };
    }
    storage.set(LS_CUSTOM_GOOGLE_CID, cid);
    emitChange();
    return { ok: true, message: '✅ 已儲存 Google OAuth Client ID，現在可以點「使用 Google 登入」了！' };
  }

  function clearCustomClientId() {
    storage.remove(LS_CUSTOM_GOOGLE_CID);
    emitChange();
  }

  async function requestOAuthAccessToken({ prompt = 'select_account', hint = '' } = {}) {
    const cidInfo = resolveClientIdConfig();
    if (!cidInfo.clientId) {
      throw new Error('尚未設定 Google OAuth Client ID，請先於下方展開設定填入');
    }
    if (!checkOriginSupported()) {
      throw new Error('Google 登入僅支援於正式網址（https://）或 localhost 開啟，離線本機檔案將自動使用本機存檔');
    }

    const googleObj = await loadGis();
    return await new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        done(reject, new Error('Google 登入視窗逾時未回應，若使用 LINE/IG 內建瀏覽器請改用系統瀏覽器開啟'));
      }, OAUTH_POPUP_TIMEOUT_MS);

      const done = (fn, val) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(val);
      };

      try {
        const client = googleObj.accounts.oauth2.initTokenClient({
          client_id: cidInfo.clientId,
          scope: GOOGLE_CLOUD_SCOPES,
          callback: (resp) => {
            if (!resp || resp.error) {
              const code = resp && resp.error ? resp.error : 'oauth_error';
              done(reject, new Error(`Google 授權未完成（${code}）`));
              return;
            }
            if (!resp.access_token) {
              done(reject, new Error('未取得 Google 存取權杖'));
              return;
            }
            if (typeof resp.scope === 'string' && resp.scope.trim() && !resp.scope.includes('drive.appdata')) {
              done(reject, new Error('請勾選「應用程式專屬雲端硬碟空間 (drive.appdata)」權限以啟用跨裝置存檔'));
              return;
            }
            done(resolve, resp);
          },
          error_callback: (err) => {
            const typ = err && err.type ? err.type : 'popup_closed';
            if (typ === 'popup_closed') {
              done(reject, new Error('已取消 Google 登入視窗'));
            } else if (typ === 'popup_failed_to_open') {
              done(reject, new Error('瀏覽器攔截了 Google 登入彈出視窗，請允許此網站彈出視窗後再試'));
            } else {
              done(reject, new Error(`Google 登入失敗（${typ}）`));
            }
          },
        });

        const reqOpts = { prompt };
        if (hint) reqOpts.hint = hint;
        client.requestAccessToken(reqOpts);
      } catch (e) {
        done(reject, new Error(`初始化 Google 登入失敗：${e.message || e}`));
      }
    });
  }

  /**
   * 內部共用序列化雙向同步（syncNow 與 flushUploadNow 皆先讀合併再寫，徹底杜絕並發重複建檔與跨裝置盲蓋）
   */
  async function _runSerializedSync({ forceUploadIfMissing = false, mode = 'sync' } = {}) {
    if (!hasValidToken() || !runtime.email) {
      if (runtime.email) handleTokenExpired();
      return { ok: false, expired: Boolean(runtime.email), skipped: !runtime.email, message: 'Google 授權已過期，請點「重新連線」以恢復跨裝置同步' };
    }
    if (runtime.uploadTimer) {
      clearTimeout(runtime.uploadTimer);
      runtime.uploadTimer = null;
    }

    const epoch = runtime.sessionEpoch;
    const signal = getSessionSignal();
    const token = runtime.accessToken;

    runtime.inFlightOp = true;
    runtime.pendingUpload = false;
    runtime.state = 'syncing';
    runtime.lastError = '';
    emitChange();

    try {
      let targetFileId = runtime.fileId;
      if (!targetFileId || mode === 'sync') {
        const foundFile = await findDriveAppDataFile(token, fetchImpl, signal);
        if (epoch !== runtime.sessionEpoch) return { ok: false, aborted: true };
        targetFileId = foundFile ? foundFile.id : null;
        runtime.fileId = targetFileId;
      }

      let cloudSnap = null;
      if (targetFileId) {
        cloudSnap = await downloadDriveAppDataFile(token, targetFileId, fetchImpl, signal);
        if (epoch !== runtime.sessionEpoch) return { ok: false, aborted: true };
      }

      const localSnap = getLocalSnapshot({
        email: runtime.email,
        name: runtime.name,
        picture: runtime.picture,
      });

      const mergeResult = mergeCloudAndLocalSnapshot(localSnap, cloudSnap);
      if (epoch !== runtime.sessionEpoch) return { ok: false, aborted: true };

      if (mergeResult.needsLocalApply) {
        applyMergedSnapshot(mergeResult.merged, mergeResult.winners);
      }

      const shouldUpload = mergeResult.needsCloudUpload || (forceUploadIfMissing && !cloudSnap);
      if (shouldUpload) {
        const upRes = await uploadDriveAppDataFile(
          token,
          mergeResult.merged,
          targetFileId,
          fetchImpl,
          signal
        );
        if (epoch !== runtime.sessionEpoch) return { ok: false, aborted: true };
        if (upRes && upRes.id) runtime.fileId = upRes.id;
      }

      runtime.lastSyncedAt = Date.now();
      runtime.state = 'synced';
      runtime.lastError = '';
      persistSession();
      emitChange();

      let msg = '☁️ 雲端存檔已是最新狀態';
      if (mergeResult.winners.normal === 'cloud' || mergeResult.winners.leek === 'cloud') {
        msg = '☁️ 已從 Google 雲端硬碟同步最新進度！';
      } else if (shouldUpload) {
        msg = '☁️ 已將最新進度備份至 Google 雲端硬碟！';
      }
      return {
        ok: true,
        message: msg,
        winners: mergeResult.winners,
        needsLocalApply: mergeResult.needsLocalApply,
        needsCloudUpload: shouldUpload,
      };
    } catch (err) {
      if (epoch !== runtime.sessionEpoch || (err && err.aborted)) {
        return { ok: false, aborted: true };
      }
      if (err && err.status === 401) {
        handleTokenExpired();
        return { ok: false, expired: true, message: 'Google 登入授權已過期，請重新連線同步' };
      }
      // 保留未上傳標記以便恢復連線後自動補傳
      if (mode === 'upload' && !(err && err.corruptCloud)) {
        runtime.pendingUpload = true;
      }
      runtime.state = 'error';
      runtime.lastError = err && err.message ? err.message : '雲端同步失敗';
      emitChange();
      return { ok: false, message: runtime.lastError };
    } finally {
      if (epoch === runtime.sessionEpoch) {
        runtime.inFlightOp = false;
        if (runtime.pendingUpload && runtime.state === 'synced' && hasValidToken()) {
          runtime.pendingUpload = false;
          scheduleUpload(true);
        }
      }
    }
  }

  /**
   * 完整雙向同步：序列排隊執行，從 Google Drive appDataFolder 下載 -> 合併本機與雲端 -> 回寫本機 -> 需要時上傳雲端
   */
  function syncNow() {
    if (!hasValidToken()) {
      handleTokenExpired();
      return Promise.resolve({ ok: false, expired: true, message: 'Google 授權已過期，請點「重新連線」以恢復跨裝置同步' });
    }
    return enqueueOp(() => _runSerializedSync({ forceUploadIfMissing: false, mode: 'sync' }));
  }

  /**
   * 合併後上傳最新本機快照（同樣先讀取遠端合併，防止多裝置／多分頁盲蓋較新進度）
   */
  function flushUploadNow() {
    if (!runtime.email) return Promise.resolve({ ok: false, skipped: true });
    if (!hasValidToken()) {
      handleTokenExpired();
      return Promise.resolve({ ok: false, expired: true });
    }
    if (runtime.inFlightOp) {
      runtime.pendingUpload = true;
      return Promise.resolve({ ok: true, queued: true });
    }
    return enqueueOp(() => _runSerializedSync({ forceUploadIfMissing: true, mode: 'upload' }));
  }

  function scheduleUpload(immediate = false) {
    if (!runtime.email) return;
    if (!hasValidToken()) {
      handleTokenExpired();
      return;
    }
    runtime.pendingUpload = true;
    if (runtime.uploadTimer) {
      if (!immediate) return; // 保留既有排程，避免 10x 盤中持續重設 timer 導致永遠不上傳
      clearTimeout(runtime.uploadTimer);
      runtime.uploadTimer = null;
    }
    const sinceLastSync = Date.now() - (runtime.lastSyncedAt || 0);
    const delay = immediate ? 400 : Math.max(4000, Math.min(30000, 30000 - sinceLastSync));
    runtime.uploadTimer = setTimeout(() => {
      runtime.uploadTimer = null;
      flushUploadNow();
    }, delay);
  }

  async function signIn({ prompt = 'select_account', hint = '' } = {}) {
    if (runtime.state === 'signing_in') {
      return { ok: false, message: '正在開啟 Google 登入視窗，請稍候…' };
    }
    const prevWasConnected = hasValidToken() && Boolean(runtime.email);
    const prevState = runtime.state;

    runtime.state = 'signing_in';
    runtime.lastError = '';
    emitChange();

    try {
      const tokenResp = await requestOAuthAccessToken({ prompt, hint });
      const rawExpires = Number(tokenResp.expires_in);
      const expiresSec = Number.isFinite(rawExpires) && rawExpires > 0 ? rawExpires : 3500;
      const safetyMargin = Math.min(90, Math.floor(expiresSec * 0.2));
      const nextToken = tokenResp.access_token;
      const nextExpiresAt = Date.now() + Math.max(15, expiresSec - safetyMargin) * 1000;

      const userInfo = await fetchGoogleUserProfile(nextToken, fetchImpl, getSessionSignal());

      runtime.accessToken = nextToken;
      runtime.tokenExpiresAt = nextExpiresAt;
      runtime.email = userInfo.email;
      runtime.name = userInfo.name;
      runtime.picture = userInfo.picture;
      runtime.fileId = null;
      persistSession();
      try {
        onAuthenticated(userInfo);
      } catch {}

      // 登入成功後立即序列雙向同步（自動合併或下載雲端最新存檔）
      const syncRes = await syncNow();
      return {
        ok: syncRes.ok,
        email: runtime.email,
        name: runtime.name,
        picture: runtime.picture,
        syncResult: syncRes,
        message: syncRes.ok
          ? `✅ 已登入 ${runtime.email}（${syncRes.message.replace(/^☁️\s*/, '')}）`
          : `✅ 已登入 ${runtime.email}，但初次雲端同步失敗：${syncRes.message}`,
      };
    } catch (err) {
      // 若使用者原本已連線、僅取消「切換帳號」彈窗，保留原本有效連線狀態不降級為過期
      runtime.state = prevWasConnected && hasValidToken() ? (prevState === 'signing_in' ? 'synced' : prevState) : runtime.email ? 'token_expired' : 'disconnected';
      runtime.lastError = err && err.message ? err.message : 'Google 登入失敗';
      emitChange();
      return { ok: false, message: runtime.lastError };
    }
  }

  async function reconnect(hintEmail = '') {
    return await signIn({ prompt: '', hint: hintEmail || runtime.email });
  }

  function signOut() {
    runtime.sessionEpoch += 1;
    if (runtime.abortController) {
      try { runtime.abortController.abort(); } catch {}
      runtime.abortController = null;
    }
    if (runtime.uploadTimer) {
      clearTimeout(runtime.uploadTimer);
      runtime.uploadTimer = null;
    }
    const tokenToRevoke = runtime.accessToken;
    runtime.accessToken = '';
    runtime.tokenExpiresAt = 0;
    runtime.email = '';
    runtime.name = '';
    runtime.picture = '';
    runtime.fileId = null;
    runtime.lastSyncedAt = 0;
    runtime.lastError = '';
    runtime.pendingUpload = false;
    runtime.inFlightOp = false;
    runtime.state = 'disconnected';
    sessionStore.remove(SS_OAUTH_SESSION);
    emitChange();

    if (tokenToRevoke) {
      let revokedViaGis = false;
      try {
        if (
          typeof window !== 'undefined' &&
          window.google &&
          window.google.accounts &&
          window.google.accounts.oauth2
        ) {
          window.google.accounts.oauth2.revoke(tokenToRevoke, () => {});
          revokedViaGis = true;
        }
      } catch {}
      // 若頁面重整後尚未載入 GIS，改走 OAuth2 revoke endpoint（RFC 7009 POST body，不把權杖放進 URL）
      if (!revokedViaGis && typeof fetchImpl === 'function') {
        try {
          fetchImpl('https://oauth2.googleapis.com/revoke', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: `token=${encodeURIComponent(tokenToRevoke)}`,
          }).catch(() => {});
        } catch {}
      }
    }
  }

  return {
    getStatus,
    setCustomClientId,
    clearCustomClientId,
    markStoredGoogleAccount,
    restoreSessionIfValid,
    signIn,
    reconnect,
    syncNow,
    scheduleUpload,
    flushUploadNow,
    signOut,
  };
}

const TwCloudSync = {
  CLOUD_FILE_NAME,
  GOOGLE_CLOUD_SCOPES,
  LS_CUSTOM_GOOGLE_CID,
  isValidGoogleClientId,
  sanitizeHttpsUrl,
  mergeLeaderboardLists,
  mergeCloudAndLocalSnapshot,
  findDriveAppDataFile,
  downloadDriveAppDataFile,
  uploadDriveAppDataFile,
  fetchGoogleUserProfile,
  createCloudSyncController,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = TwCloudSync;
}
