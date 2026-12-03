// ============================================================================
// 《少年股神》Google OAuth + Google Drive (appDataFolder) 跨裝置雲端同步模組
// 純前端無伺服器架構：使用 Google Identity Services (GIS) 取得授權，
// 將一般模式存檔、韭留美模式存檔、帳號暱稱與好友榜單安全存於玩家個人
// Google 雲端硬碟專屬隱藏空間（appDataFolder），無法存取玩家其他雲端檔案。
// ============================================================================

const CLOUD_FILE_NAME = 'tw_stock_god_cloud_save_v1.json';
const GOOGLE_CLOUD_SCOPES = 'https://www.googleapis.com/auth/drive.appdata openid email profile';
const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const LS_CUSTOM_GOOGLE_CID = 'tw_blind_stock_google_client_id_v1';
const SS_OAUTH_SESSION = 'tw_blind_stock_google_oauth_session_v1';

// 若部署於 GitHub Pages 等無環境變數平台，可直接將公開的 Google OAuth Web Client ID 填於此處；
// 若部署於 Vercel，建議直接設定 GOOGLE_CLIENT_ID 環境變數，build.mjs 會於建置時自動注入。
const DEFAULT_GOOGLE_CLIENT_ID = '';

function isValidGoogleClientId(cid) {
  const s = String(cid || '').trim();
  return s.length >= 20 && s.endsWith('.apps.googleusercontent.com') && !/\s/.test(s);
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
    return proto === 'https:' || proto === 'http:';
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
  const ts = Number(slot.updatedAt) || (hasData ? 1 : 0);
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

function mergeLeaderboardLists(localList, cloudList) {
  const map = new Map();
  const ingest = (arr) => {
    if (!Array.isArray(arr)) return;
    for (const item of arr) {
      if (!item || typeof item !== 'object' || !item.id) continue;
      if (String(item.id).startsWith('npc_friend_')) continue;
      if (!map.has(item.id)) {
        map.set(item.id, item);
      }
    }
  };
  // 先載入本機再補上雲端（相同 id 保留第一筆）
  ingest(localList);
  ingest(cloudList);
  return Array.from(map.values()).slice(0, 40);
}

/**
 * 純函式：雙向合併本機與雲端存檔快照（支援一般模式／韭留美模式獨立合併、重置墓碑與榜單聯集）
 */
function mergeCloudAndLocalSnapshot(localSnap, cloudSnap) {
  const loc = localSnap || {};
  const cld = cloudSnap || null;

  const locSaves = (loc.saves && typeof loc.saves === 'object') ? loc.saves : {};
  const cldSaves = (cld && cld.saves && typeof cld.saves === 'object') ? cld.saves : {};

  const normalMerge = pickNewerSaveSlot(locSaves.normal, cldSaves.normal);
  const leekMerge = pickNewerSaveSlot(locSaves.leek, cldSaves.leek);

  const mergedLeaderboard = mergeLeaderboardLists(loc.leaderboard, cld ? cld.leaderboard : []);

  const locSettingsTs = Number(loc.settingsUpdatedAt) || 0;
  const cldSettingsTs = Number(cld && cld.settingsUpdatedAt) || 0;
  const mergedSettings =
    cld && cld.leaderboardSettings && cldSettingsTs > locSettingsTs
      ? cld.leaderboardSettings
      : (loc.leaderboardSettings || (cld ? cld.leaderboardSettings : null));
  const settingsUpdatedAt = Math.max(locSettingsTs, cldSettingsTs);

  const locProfile = (loc.profile && typeof loc.profile === 'object') ? loc.profile : {};
  const cldProfile = (cld && cld.profile && typeof cld.profile === 'object') ? cld.profile : {};
  const locProfTs = Number(locProfile.updatedAt) || 0;
  const cldProfTs = Number(cldProfile.updatedAt) || 0;
  const chosenName =
    cldProfile.name && cldProfTs > locProfTs
      ? cldProfile.name
      : (locProfile.name || cldProfile.name || '');

  const mergedProfile = {
    email: locProfile.email || cldProfile.email || '',
    name: chosenName,
    picture: locProfile.picture || cldProfile.picture || '',
    updatedAt: Math.max(locProfTs, cldProfTs),
  };

  const now = Date.now();
  const merged = {
    schemaVersion: 1,
    updatedAt: Math.max(now, Number(loc.updatedAt) || 0, Number(cld && cld.updatedAt) || 0),
    profile: mergedProfile,
    saves: {
      normal: normalMerge.chosen,
      leek: leekMerge.chosen,
    },
    leaderboard: mergedLeaderboard,
    leaderboardSettings: mergedSettings,
    settingsUpdatedAt,
  };

  const cloudLbCount = Array.isArray(cld && cld.leaderboard) ? cld.leaderboard.length : 0;
  const localLbCount = Array.isArray(loc.leaderboard) ? loc.leaderboard.length : 0;

  const needsLocalApply =
    normalMerge.winner === 'cloud' ||
    leekMerge.winner === 'cloud' ||
    mergedLeaderboard.length > localLbCount ||
    (cldSettingsTs > locSettingsTs && Boolean(cld && cld.leaderboardSettings)) ||
    (cldProfTs > locProfTs && Boolean(cldProfile.name));

  const needsCloudUpload =
    !cld ||
    normalMerge.winner === 'local' ||
    leekMerge.winner === 'local' ||
    mergedLeaderboard.length > cloudLbCount ||
    locSettingsTs > cldSettingsTs ||
    locProfTs > cldProfTs;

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

async function fetchGoogleUserProfile(accessToken, fetchImpl = fetch) {
  // 優先使用 OIDC userinfo，失敗時以 Drive about API 作為備援
  try {
    const resp = await fetchImpl('https://www.googleapis.com/oauth2/v3/userinfo', {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (resp.status === 401) throw createCloudHttpError(401, 'Google 登入憑證已過期');
    if (resp.ok) {
      const data = await resp.json();
      if (data && data.email) {
        return {
          email: String(data.email).trim().toLowerCase(),
          name: String(data.name || data.given_name || data.email.split('@')[0]).trim().slice(0, 24),
          picture: typeof data.picture === 'string' ? data.picture : '',
        };
      }
    }
  } catch (err) {
    if (err && err.status === 401) throw err;
  }

  const aboutResp = await fetchImpl(
    'https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,photoLink)',
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${accessToken}` },
    }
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
    picture: typeof u.photoLink === 'string' ? u.photoLink : '',
  };
}

async function findDriveAppDataFile(accessToken, fetchImpl = fetch) {
  const q = encodeURIComponent(`name='${CLOUD_FILE_NAME}' and trashed=false`);
  const url =
    `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}` +
    `&fields=files(id,name,modifiedTime)&orderBy=modifiedTime%20desc&pageSize=5`;

  const resp = await fetchImpl(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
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

async function downloadDriveAppDataFile(accessToken, fileId, fetchImpl = fetch) {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`;
  const resp = await fetchImpl(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (resp.status === 401) throw createCloudHttpError(401, 'Google 授權已過期');
  if (resp.status === 404) return null;
  if (!resp.ok) {
    throw createCloudHttpError(resp.status, `下載雲端存檔失敗 (${resp.status})`);
  }
  const text = await resp.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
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
    `--${boundary}--`
  );
}

async function uploadDriveAppDataFile(accessToken, payloadObj, existingFileId = null, fetchImpl = fetch) {
  const contentStr = JSON.stringify(payloadObj);

  // 已有 fileId 時使用 PATCH uploadType=media（不傳 parents，避免 appDataFolder 403 錯誤）
  if (existingFileId) {
    const patchUrl = `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existingFileId)}?uploadType=media&fields=id,modifiedTime`;
    const patchResp = await fetchImpl(patchUrl, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: contentStr,
    });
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

  // 首次建立於 appDataFolder（multipart/related）
  const boundary = `tw_stock_god_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const metadata = {
    name: CLOUD_FILE_NAME,
    parents: ['appDataFolder'],
    mimeType: 'application/json',
  };
  const body = buildMultipartRelatedBody(metadata, contentStr, boundary);
  const postUrl = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime';
  const postResp = await fetchImpl(postUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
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
    const timer = setTimeout(() => {
      _gisLoadPromise = null;
      reject(new Error('載入 Google 登入元件逾時，請檢查網路連線或廣告攔截設定'));
    }, 12000);

    const existing = document.querySelector(`script[src="${GIS_SCRIPT_URL}"]`);
    const finishOk = () => {
      clearTimeout(timer);
      if (window.google && window.google.accounts && window.google.accounts.oauth2) {
        resolve(window.google);
      } else {
        _gisLoadPromise = null;
        reject(new Error('Google 登入元件尚未就緒，請稍後再試'));
      }
    };
    const finishErr = () => {
      clearTimeout(timer);
      _gisLoadPromise = null;
      reject(new Error('無法連線至 Google 登入服務（請確認網路正常）'));
    };

    if (existing) {
      existing.addEventListener('load', finishOk, { once: true });
      existing.addEventListener('error', finishErr, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = finishOk;
    script.onerror = finishErr;
    document.head.appendChild(script);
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
    inFlightUpload: false,
    pendingUpload: false,
    uploadTimer: null,
  };

  function markStoredGoogleAccount(profile) {
    if (!profile || !profile.email) return;
    if (hasValidToken() && runtime.email.toLowerCase() === profile.email.toLowerCase()) return;
    runtime.email = String(profile.email).trim().toLowerCase();
    runtime.name = profile.name || runtime.email.split('@')[0];
    runtime.picture = profile.picture || '';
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
        runtime.email = parsed.email;
        runtime.name = parsed.name || '';
        runtime.picture = parsed.picture || '';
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
      runtime.email = parsed.email;
      runtime.name = parsed.name || '';
      runtime.picture = parsed.picture || '';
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
      runtime.state = 'token_expired';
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
      const done = (fn, val) => {
        if (settled) return;
        settled = true;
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
   * 完整雙向同步：從 Google Drive appDataFolder 下載 -> 合併本機與雲端 -> 回寫本機 -> 需要時上傳雲端
   */
  async function syncNow() {
    if (!hasValidToken()) {
      handleTokenExpired();
      return { ok: false, expired: true, message: 'Google 授權已過期，請點「重新連線」以恢復跨裝置同步' };
    }
    if (runtime.uploadTimer) {
      clearTimeout(runtime.uploadTimer);
      runtime.uploadTimer = null;
    }

    runtime.inFlightUpload = true;
    runtime.pendingUpload = false;
    runtime.state = 'syncing';
    runtime.lastError = '';
    emitChange();

    try {
      const foundFile = await findDriveAppDataFile(runtime.accessToken, fetchImpl);
      runtime.fileId = foundFile ? foundFile.id : null;

      let cloudSnap = null;
      if (runtime.fileId) {
        cloudSnap = await downloadDriveAppDataFile(runtime.accessToken, runtime.fileId, fetchImpl);
      }

      const localSnap = getLocalSnapshot({
        email: runtime.email,
        name: runtime.name,
        picture: runtime.picture,
      });

      const mergeResult = mergeCloudAndLocalSnapshot(localSnap, cloudSnap);

      if (mergeResult.needsLocalApply) {
        applyMergedSnapshot(mergeResult.merged, mergeResult.winners);
      }

      if (mergeResult.needsCloudUpload) {
        const upRes = await uploadDriveAppDataFile(
          runtime.accessToken,
          mergeResult.merged,
          runtime.fileId,
          fetchImpl
        );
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
      } else if (mergeResult.needsCloudUpload) {
        msg = '☁️ 已將最新進度備份至 Google 雲端硬碟！';
      }
      return {
        ok: true,
        message: msg,
        winners: mergeResult.winners,
        needsLocalApply: mergeResult.needsLocalApply,
        needsCloudUpload: mergeResult.needsCloudUpload,
      };
    } catch (err) {
      if (err && err.status === 401) {
        handleTokenExpired();
        return { ok: false, expired: true, message: 'Google 登入授權已過期，請重新連線同步' };
      }
      runtime.state = 'error';
      runtime.lastError = err && err.message ? err.message : '雲端同步失敗';
      emitChange();
      return { ok: false, message: runtime.lastError };
    } finally {
      runtime.inFlightUpload = false;
      if (runtime.pendingUpload && hasValidToken()) {
        runtime.pendingUpload = false;
        scheduleUpload(true);
      }
    }
  }

  /**
   * 僅上傳最新本機快照（用於遊戲盤中自動存檔防抖背景同步，避免重複下載）
   */
  async function flushUploadNow() {
    if (!hasValidToken() || !runtime.email) return { ok: false, skipped: true };
    if (runtime.inFlightUpload) {
      runtime.pendingUpload = true;
      return { ok: true, queued: true };
    }

    runtime.inFlightUpload = true;
    runtime.pendingUpload = false;
    runtime.state = 'syncing';
    emitChange();

    try {
      // 若還不知道 fileId，先查一次避免重複建檔
      if (!runtime.fileId) {
        const found = await findDriveAppDataFile(runtime.accessToken, fetchImpl);
        if (found && found.id) runtime.fileId = found.id;
      }
      const snap = getLocalSnapshot({
        email: runtime.email,
        name: runtime.name,
        picture: runtime.picture,
      });
      const payload = {
        schemaVersion: 1,
        updatedAt: Date.now(),
        profile: snap.profile || { email: runtime.email, name: runtime.name, picture: runtime.picture, updatedAt: Date.now() },
        saves: {
          normal: normalizeSaveSlot(snap.saves && snap.saves.normal),
          leek: normalizeSaveSlot(snap.saves && snap.saves.leek),
        },
        leaderboard: mergeLeaderboardLists(snap.leaderboard, []),
        leaderboardSettings: snap.leaderboardSettings || null,
        settingsUpdatedAt: Number(snap.settingsUpdatedAt) || Date.now(),
      };

      const upRes = await uploadDriveAppDataFile(runtime.accessToken, payload, runtime.fileId, fetchImpl);
      if (upRes && upRes.id) runtime.fileId = upRes.id;

      runtime.lastSyncedAt = Date.now();
      runtime.state = 'synced';
      runtime.lastError = '';
      persistSession();
      emitChange();
      return { ok: true };
    } catch (err) {
      if (err && err.status === 401) {
        handleTokenExpired();
        return { ok: false, expired: true };
      }
      runtime.state = 'error';
      runtime.lastError = err && err.message ? err.message : '背景上傳失敗';
      emitChange();
      return { ok: false, message: runtime.lastError };
    } finally {
      runtime.inFlightUpload = false;
      if (runtime.pendingUpload && hasValidToken()) {
        runtime.pendingUpload = false;
        scheduleUpload(true);
      }
    }
  }

  function scheduleUpload(immediate = false) {
    if (!hasValidToken() || !runtime.email) return;
    if (runtime.uploadTimer) {
      clearTimeout(runtime.uploadTimer);
      runtime.uploadTimer = null;
    }
    const delay = immediate ? 350 : 2500;
    runtime.uploadTimer = setTimeout(() => {
      runtime.uploadTimer = null;
      flushUploadNow();
    }, delay);
  }

  async function signIn({ prompt = 'select_account', hint = '' } = {}) {
    runtime.state = 'signing_in';
    runtime.lastError = '';
    emitChange();

    try {
      const tokenResp = await requestOAuthAccessToken({ prompt, hint });
      const expiresSec = Math.max(120, Number(tokenResp.expires_in) || 3500);
      runtime.accessToken = tokenResp.access_token;
      runtime.tokenExpiresAt = Date.now() + (expiresSec - 90) * 1000;

      const userInfo = await fetchGoogleUserProfile(runtime.accessToken, fetchImpl);
      runtime.email = userInfo.email;
      runtime.name = userInfo.name;
      runtime.picture = userInfo.picture;
      runtime.fileId = null;
      persistSession();
      try {
        onAuthenticated(userInfo);
      } catch {}

      // 登入成功後立即雙向同步（自動合併或下載雲端最新存檔）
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
      runtime.state = runtime.email ? 'token_expired' : 'disconnected';
      runtime.lastError = err && err.message ? err.message : 'Google 登入失敗';
      emitChange();
      return { ok: false, message: runtime.lastError };
    }
  }

  async function reconnect(hintEmail = '') {
    return await signIn({ prompt: '', hint: hintEmail || runtime.email });
  }

  function signOut() {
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
    runtime.state = 'disconnected';
    sessionStore.remove(SS_OAUTH_SESSION);
    emitChange();

    try {
      if (
        tokenToRevoke &&
        typeof window !== 'undefined' &&
        window.google &&
        window.google.accounts &&
        window.google.accounts.oauth2
      ) {
        window.google.accounts.oauth2.revoke(tokenToRevoke, () => {});
      }
    } catch {}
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
