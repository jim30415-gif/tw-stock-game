// ============================================================================
// 《少年股神》前端互動控制器
// 支援：初始頁 Google 雲端同步與好友排行榜、NPC 券商當沖/借券放空、純新聞盤後快報、
// 獨立個股頁（往右滑返回）以及市場標的「折線圖／列表」模式切換
// ============================================================================

(function () {
  const LS_ACTIVE_GMAIL = 'tw_blind_stock_active_gmail_v2';
  const LS_PROFILES = 'tw_blind_stock_profiles_v2';
  const LS_LEADERBOARD = 'tw_blind_stock_leaderboard_v2';
  const LS_LB_DELETED = 'tw_blind_stock_lb_deleted_v2';
  const LS_LB_CLEARED_AT = 'tw_blind_stock_lb_cleared_at_v2';
  const LS_SAVE_PREFIX = 'tw_blind_stock_save_v2_';

  const dataLib = {
    TW_STOCKS_BASE,
    HISTORICAL_QUARTERS,
    MORNING_PAPER_SOURCES,
    MACRO_NEWS_TEMPLATES,
    STOCK_NEWS_PATTERNS,
    RUMOR_SOURCES,
    POLICE_VIGNETTES,
    BANK_POLICY_EVENTS,
    BROKER_POLICY_EVENTS,
    REAL_ESTATE_CATALOG,
    REAL_ESTATE_EVENTS,
    getInvestorRank,
  };

  const engine = new TwStockGameEngine(dataLib);

  // ---------------- 本機存檔、XSS 跳脫與好友排行榜儲存層 ----------------

  let lastQuotaToastTs = 0;

  function isQuotaError(err) {
    if (!err) return false;
    return (
      err.name === 'QuotaExceededError' ||
      err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
      err.code === 22 ||
      err.code === 1014
    );
  }

  function safeGetLS(key) {
    try {
      const v = localStorage.getItem(key);
      if (v !== null) return v;
    } catch {}
    try {
      const sv = sessionStorage.getItem(key);
      if (sv !== null) return sv;
    } catch {}
    return null;
  }

  function safeSetLS(key, val, opts = {}) {
    try {
      localStorage.setItem(key, val);
      return { ok: true, quotaExceeded: false };
    } catch (err) {
      const quotaExceeded = isQuotaError(err);
      if (!opts.skipSessionFallback) {
        try {
          sessionStorage.setItem(key, val);
          return { ok: true, quotaExceeded };
        } catch (err2) {
          return { ok: false, quotaExceeded: quotaExceeded || isQuotaError(err2) };
        }
      }
      return { ok: false, quotaExceeded };
    }
  }

  function safeRemoveLS(key) {
    try {
      localStorage.removeItem(key);
    } catch {}
    try {
      sessionStorage.removeItem(key);
    } catch {}
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isSafeHttpsUrl(url) {
    return typeof url === 'string' && /^https:\/\/[^\s"'<>]+$/i.test(url.trim());
  }

  function loadProfiles() {
    try {
      const parsed = JSON.parse(safeGetLS(LS_PROFILES) || '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveProfiles(profiles) {
    safeSetLS(LS_PROFILES, JSON.stringify(profiles || {}));
  }

  function getActiveEmail() {
    return safeGetLS(LS_ACTIVE_GMAIL) || '';
  }

  function setActiveEmail(email) {
    if (email) safeSetLS(LS_ACTIVE_GMAIL, email);
    else safeRemoveLS(LS_ACTIVE_GMAIL);
  }

  const LS_SAVE_TS_PREFIX = 'tw_blind_stock_save_ts_v2_';
  const LS_LB_SETTINGS = 'tw_blind_stock_lb_settings_v2';
  const LS_LB_SETTINGS_TS = 'tw_blind_stock_lb_settings_ts_v2';

  function getCurrentProfile() {
    const email = getActiveEmail();
    if (!email) return null;
    const profiles = loadProfiles();
    const p = profiles[email];
    if (p && typeof p === 'object') return p;
    return { email, name: email.split('@')[0], seenGuide: false, authType: 'local' };
  }

  function getSaveKeyForEmail(email, mode = 'normal') {
    const base = email ? String(email).trim().toLowerCase() : 'guest';
    return mode === 'leek' ? `${LS_SAVE_PREFIX}${base}_leek` : `${LS_SAVE_PREFIX}${base}`;
  }

  function getSaveTsKeyForEmail(email, mode = 'normal') {
    const base = email ? String(email).trim().toLowerCase() : 'guest';
    return mode === 'leek' ? `${LS_SAVE_TS_PREFIX}${base}_leek` : `${LS_SAVE_TS_PREFIX}${base}`;
  }

  function getSaveKeyForCurrentUser(modeOverride) {
    const email = getActiveEmail();
    const mode = modeOverride || (typeof ui !== 'undefined' && ui.selectedMode ? ui.selectedMode : 'normal');
    return getSaveKeyForEmail(email, mode);
  }

  function readSaveSlotForEmail(email, mode = 'normal') {
    const data = safeGetLS(getSaveKeyForEmail(email, mode));
    const tsRaw = safeGetLS(getSaveTsKeyForEmail(email, mode));
    const updatedAt = Number(tsRaw) || (data ? 1 : 0);
    return {
      updatedAt,
      data: data || null,
    };
  }

  function writeSaveSlotForEmail(email, mode, data, updatedAt = Date.now()) {
    const key = getSaveKeyForEmail(email, mode);
    const tsKey = getSaveTsKeyForEmail(email, mode);
    if (data && typeof data === 'string') {
      const res = safeSetLS(key, data, { skipSessionFallback: true });
      if (!res.ok) {
        return res;
      }
      safeSetLS(tsKey, String(updatedAt || Date.now()));
      return { ok: true, quotaExceeded: false };
    }
    safeRemoveLS(key);
    safeSetLS(tsKey, String(updatedAt || Date.now()));
    return { ok: true, quotaExceeded: false };
  }

  function loadLeaderboardDeletedIds() {
    try {
      const parsed = JSON.parse(safeGetLS(LS_LB_DELETED) || '[]');
      return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string' && id).slice(0, 200) : [];
    } catch {
      return [];
    }
  }

  function saveLeaderboardDeletedIds(ids) {
    const clean = Array.from(new Set((Array.isArray(ids) ? ids : []).filter((id) => typeof id === 'string' && id))).slice(-200);
    safeSetLS(LS_LB_DELETED, JSON.stringify(clean));
  }

  function loadLeaderboardClearedAt() {
    const ts = Number(safeGetLS(LS_LB_CLEARED_AT));
    return Number.isFinite(ts) && ts > 0 ? ts : 0;
  }

  function saveLeaderboardClearedAt(ts) {
    const clean = Number.isFinite(Number(ts)) && Number(ts) > 0 ? Math.floor(Number(ts)) : 0;
    if (clean > 0) safeSetLS(LS_LB_CLEARED_AT, String(clean));
    else safeRemoveLS(LS_LB_CLEARED_AT);
  }

  function formatSyncClock(ts) {
    if (!ts) return '';
    try {
      return new Date(ts).toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch {
      return '';
    }
  }

  function syncActiveModalToEngineStatus() {
    if (!engine.state) return;
    if (engine.state.status === 'premarket') ui.activeModal = 'paper';
    else if (engine.state.status === 'postmarket') ui.activeModal = 'debrief';
    else if (engine.state.status === 'annual_settlement') ui.activeModal = 'annual';
    else if (engine.state.status === 'bankrupt') ui.activeModal = 'bankrupt';
    else if (['paper', 'debrief', 'annual', 'bankrupt'].includes(ui.activeModal)) ui.activeModal = null;
  }

  const cloudSync = typeof TwCloudSync !== 'undefined'
    ? TwCloudSync.createCloudSyncController({
        storage: {
          get: safeGetLS,
          set: (k, v) => safeSetLS(k, v),
          remove: safeRemoveLS,
        },
        onAuthenticated: (userInfo) => {
          const email = userInfo.email;
          const profiles = loadProfiles();
          const existing = profiles[email] || { seenGuide: false };
          const safePic = isSafeHttpsUrl(userInfo.picture) ? userInfo.picture : isSafeHttpsUrl(existing.picture) ? existing.picture : '';
          profiles[email] = {
            ...existing,
            email,
            name: existing.customName ? existing.name : (userInfo.name || existing.name || email.split('@')[0]),
            picture: safePic,
            authType: 'google',
            updatedAt: existing.updatedAt || 0,
          };
          saveProfiles(profiles);
          setActiveEmail(email);
        },
        getLocalSnapshot: ({ email, name, picture }) => {
          const targetEmail = (email || getActiveEmail() || '').toLowerCase();
          const profiles = loadProfiles();
          const prof = profiles[targetEmail] || {};
          const rawPic = picture || prof.picture || '';
          return {
            updatedAt: Date.now(),
            profile: {
              email: targetEmail,
              name: prof.name || name || (targetEmail ? targetEmail.split('@')[0] : ''),
              picture: isSafeHttpsUrl(rawPic) ? rawPic : '',
              updatedAt: Number(prof.updatedAt) || 0,
            },
            saves: {
              normal: readSaveSlotForEmail(targetEmail, 'normal'),
              leek: readSaveSlotForEmail(targetEmail, 'leek'),
            },
            leaderboard: loadLeaderboard(),
            leaderboardDeletedIds: loadLeaderboardDeletedIds(),
            leaderboardClearedAt: loadLeaderboardClearedAt(),
            leaderboardSettings: loadLeaderboardSettings(),
            settingsUpdatedAt: Number(safeGetLS(LS_LB_SETTINGS_TS)) || 0,
          };
        },
        applyMergedSnapshot: (merged, winners) => {
          const targetEmail = (merged.profile && merged.profile.email) || getActiveEmail();
          if (targetEmail) {
            const profiles = loadProfiles();
            const existing = profiles[targetEmail] || { seenGuide: false };
            const mergedProfTs = Number(merged.profile && merged.profile.updatedAt) || 0;
            const mergedPic = merged.profile && isSafeHttpsUrl(merged.profile.picture)
              ? merged.profile.picture
              : isSafeHttpsUrl(existing.picture)
              ? existing.picture
              : '';
            profiles[targetEmail] = {
              ...existing,
              email: targetEmail,
              name: (merged.profile && merged.profile.name) || existing.name || targetEmail.split('@')[0],
              picture: mergedPic,
              authType: 'google',
              customName: Boolean(mergedProfTs > 0 || existing.customName),
              updatedAt: mergedProfTs,
            };
            saveProfiles(profiles);

            if (merged.saves) {
              if (merged.saves.normal) {
                writeSaveSlotForEmail(targetEmail, 'normal', merged.saves.normal.data, merged.saves.normal.updatedAt);
              }
              if (merged.saves.leek) {
                writeSaveSlotForEmail(targetEmail, 'leek', merged.saves.leek.data, merged.saves.leek.updatedAt);
              }
            }
          }
          if (Array.isArray(merged.leaderboard)) {
            safeSetLS(LS_LEADERBOARD, JSON.stringify(merged.leaderboard.slice(0, 40)));
          }
          if (Array.isArray(merged.leaderboardDeletedIds)) {
            saveLeaderboardDeletedIds(merged.leaderboardDeletedIds);
          }
          if (Number.isFinite(Number(merged.leaderboardClearedAt))) {
            saveLeaderboardClearedAt(merged.leaderboardClearedAt);
          }
          if (merged.leaderboardSettings) {
            safeSetLS(LS_LB_SETTINGS, JSON.stringify(merged.leaderboardSettings));
            if (merged.settingsUpdatedAt) {
              safeSetLS(LS_LB_SETTINGS_TS, String(merged.settingsUpdatedAt));
            }
          }
          // 若目前在遊戲中且當前模式由雲端覆寫為較新進度，即時套用至引擎並重繪畫面
          if (typeof ui !== 'undefined') {
            const activeMode = (engine.state && engine.state.gameMode) || ui.selectedMode || 'normal';
            if (ui.screen === 'game' && winners && winners[activeMode] === 'cloud' && merged.saves && merged.saves[activeMode]) {
              const cloudSlot = merged.saves[activeMode];
              if (cloudSlot.data) {
                if (engine.importSaveData(cloudSlot.data)) {
                  resetDynamicRenderCaches();
                  syncActiveModalToEngineStatus();
                  renderAll();
                }
              } else {
                // 雲端同步到較新的重製墓碑：保留當前安全狀態並提示玩家
                showToast('☁️ 偵測到其他裝置已重製本模式進度', 'info');
              }
            }
            if (ui.screen === 'landing') {
              syncLandingResetButton();
            }
          }
        },
        onStatusChange: () => {
          if (typeof ui === 'undefined') return;
          if (ui.screen === 'game' && ui.gameView === 'market' && engine.state) {
            renderTopBar();
          }
          if (ui.activeModal === 'landing_menu') {
            const activeEl = document.activeElement;
            const typingInMenu = activeEl && (activeEl.id === 'input-google-client-id' || activeEl.id === 'input-nickname');
            if (!typingInMenu) {
              renderModals();
            }
          }
        },
      })
    : null;

  function saveGame(force = false) {
    if (!engine.state) return false;
    if (!force && !ui.sessionActive) return false;
    const mode = engine.state.gameMode || ui.selectedMode || 'normal';
    const email = getActiveEmail();
    const res = writeSaveSlotForEmail(email, mode, engine.exportSaveData(), Date.now());
    lastAutoSaveTs = Date.now();
    if (!res.ok) {
      if (Date.now() - lastQuotaToastTs > 8000) {
        lastQuotaToastTs = Date.now();
        showToast(
          res.quotaExceeded
            ? '⚠️ 瀏覽器儲存空間不足，本次存檔失敗，請清理瀏覽器資料後重試！'
            : '⚠️ 無法寫入本機存檔，請確認瀏覽器未封鎖儲存權限',
          'error'
        );
      }
      return false;
    }
    if (cloudSync) cloudSync.scheduleUpload(Boolean(force));
    return true;
  }

  function hasSavedGame(modeOverride) {
    return Boolean(safeGetLS(getSaveKeyForCurrentUser(modeOverride)));
  }

  function peekSavedGameSummary(modeOverride) {
    const raw = safeGetLS(getSaveKeyForCurrentUser(modeOverride));
    if (!raw) return null;
    try {
      const p = JSON.parse(raw);
      if (!p || typeof p !== 'object' || !Number.isFinite(Number(p.year))) return null;
      const year = Math.max(1, Math.floor(Number(p.year)));
      const quarter = Math.max(1, Math.min(4, Math.floor(Number(p.quarter) || 1)));
      const monthInQuarter = Math.max(1, Math.min(3, Math.floor(Number(p.monthInQuarter) || 1)));
      const dayInMonth = Math.max(1, Math.min(20, Math.floor(Number(p.dayInMonth) || 1)));
      let clock = '08:30 盤前';
      if (p.status === 'postmarket') clock = '13:30 盤後';
      else if (p.status === 'annual_settlement') clock = '年度結算';
      else if (p.status === 'bankrupt') clock = '破產清算';
      else if (p.status === 'trading') clock = formatMinuteToClock(Math.max(0, Math.min(MINUTES_PER_DAY, Math.floor(Number(p.minuteIndex) || 0))));
      return {
        mode: p.gameMode === 'leek' ? 'leek' : 'normal',
        dateLabel: `第 ${year} 年 Q${quarter}・第 ${monthInQuarter} 月・第 ${dayInMonth} 日`,
        clock,
        cash: Number.isFinite(Number(p.cash)) ? Number(p.cash) : 0,
        debt: Number.isFinite(Number(p.debt)) ? Number(p.debt) : 0,
        status: String(p.status || 'premarket'),
      };
    } catch {
      return null;
    }
  }

  function clearSavedGame(modeOverride) {
    const email = getActiveEmail();
    const mode = modeOverride || (typeof ui !== 'undefined' && ui.selectedMode ? ui.selectedMode : 'normal');
    // 寫入清除墓碑時間戳，讓其他裝置同步時也會尊重此次重製
    writeSaveSlotForEmail(email, mode, null, Date.now());
    if (cloudSync) cloudSync.scheduleUpload(true);
  }

  function loadLeaderboardSettings() {
    try {
      const parsed = JSON.parse(safeGetLS(LS_LB_SETTINGS) || '{}');
      if (!parsed || typeof parsed !== 'object') {
        return { sortBy: 'netAssets', includeBankrupt: true, defaultTab: 'all' };
      }
      return {
        sortBy: ['netAssets', 'returnPct', 'days'].includes(parsed.sortBy) ? parsed.sortBy : 'netAssets',
        includeBankrupt: parsed.includeBankrupt !== false,
        defaultTab: ['all', 'settled', 'bankrupt'].includes(parsed.defaultTab) ? parsed.defaultTab : 'all',
      };
    } catch {
      return { sortBy: 'netAssets', includeBankrupt: true, defaultTab: 'all' };
    }
  }

  function saveLeaderboardSettings(settings) {
    safeSetLS(LS_LB_SETTINGS, JSON.stringify(settings));
    safeSetLS(LS_LB_SETTINGS_TS, String(Date.now()));
    if (cloudSync) cloudSync.scheduleUpload(true);
  }

  function loadLeaderboard() {
    try {
      const raw = safeGetLS(LS_LEADERBOARD);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          // 過濾無效物件與舊版預設虛擬好友
          return parsed
            .filter((x) => x && typeof x === 'object' && !String(x.id || '').startsWith('npc_friend_'))
            .map((x) => ({
              ...x,
              id: String(x.id || ''),
              name: String(x.name || '投資人').slice(0, 20),
              email: String(x.email || 'guest@local').slice(0, 40),
              status: x.status === 'bankrupt' ? 'bankrupt' : 'settled',
              year: Math.max(1, Math.floor(Number(x.year) || 1)),
              days: Math.max(0, Math.floor(Number(x.days) || 0)),
              netAssets: Number.isFinite(Number(x.netAssets)) ? Math.round(Number(x.netAssets)) : 0,
              returnPct: Number.isFinite(Number(x.returnPct)) ? Number(x.returnPct) : 0,
              grade: String(x.grade || 'B').slice(0, 4),
              title: String(x.title || '投資戰績').slice(0, 20),
              updatedAt: String(x.updatedAt || ''),
              updatedAtMs: Number.isFinite(Number(x.updatedAtMs)) ? Number(x.updatedAtMs) : 0,
            }))
            .filter((x) => x.id);
        }
      }
    } catch {}
    return [];
  }

  function saveLeaderboard(list) {
    safeSetLS(LS_LEADERBOARD, JSON.stringify((Array.isArray(list) ? list : []).slice(0, 40)));
    if (cloudSync) cloudSync.scheduleUpload(true);
  }

  function recordOutcomeToLeaderboard(statusType) {
    // statusType: 'settled' | 'bankrupt'
    const settings = loadLeaderboardSettings();
    if (statusType === 'bankrupt' && !settings.includeBankrupt) return;

    const s = engine.state;
    const profile = getCurrentProfile();
    const email = profile ? profile.email : 'guest@local';
    const name = profile ? profile.name : '訪客投資人';
    const net = engine.getNetAssets();
    const totalRetPct = ((net - INITIAL_CASH) / INITIAL_CASH) * 100;

    const runTag = s.runId || 'r0';
    const entryId = `rec_${email}_${runTag}_${statusType}_y${s.year}_d${s.totalDaysElapsed}`;
    const list = loadLeaderboard();
    if (list.some((x) => x.id === entryId)) return;

    const isSettled = statusType === 'settled' && s.annualReport;
    const nowMs = Date.now();
    const nowStr = new Date(nowMs).toLocaleDateString('zh-TW', { month: 'numeric', day: 'numeric' });

    const newRec = {
      id: entryId,
      name,
      email,
      isSelf: true,
      status: statusType,
      year: s.year,
      days: s.totalDaysElapsed,
      netAssets: net,
      returnPct: Number(totalRetPct.toFixed(2)),
      grade: isSettled ? s.annualReport.rank.grade : '💀',
      title: isSettled ? s.annualReport.rank.title : '破產清算',
      updatedAt: `${nowStr} 紀錄`,
      updatedAtMs: nowMs,
      savedAt: nowMs,
    };

    list.unshift(newRec);
    saveLeaderboard(list.slice(0, 40));
  }

  function encodeShareCode(rec) {
    const payload = {
      n: String(rec.name || '').slice(0, 20),
      e: String(rec.email || '').slice(0, 40),
      s: rec.status === 'bankrupt' ? 'bankrupt' : 'settled',
      y: Math.max(1, Math.floor(Number(rec.year) || 1)),
      d: Math.max(0, Math.floor(Number(rec.days) || 0)),
      a: Math.round(Number(rec.netAssets) || 0),
      r: Number((Number(rec.returnPct) || 0).toFixed(2)),
      g: String(rec.grade || 'B').slice(0, 4),
      t: String(rec.title || '好友戰績').slice(0, 16),
    };
    const json = JSON.stringify(payload);
    const bytes = new TextEncoder().encode(json);
    let bin = '';
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    return 'TWSTK:' + btoa(bin);
  }

  function decodeShareCode(codeStr) {
    const trimmed = (codeStr || '').trim();
    if (!trimmed.startsWith('TWSTK:') || trimmed.length > 4096) return null;
    try {
      const bin = atob(trimmed.slice(6));
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      const json = new TextDecoder().decode(bytes);
      const p = JSON.parse(json);
      if (
        !p ||
        typeof p !== 'object' ||
        typeof p.n !== 'string' ||
        !p.n.trim() ||
        typeof p.a !== 'number' ||
        !Number.isFinite(p.a) ||
        Math.abs(p.a) > 1e15
      ) {
        return null;
      }
      const rawR = Number(p.r);
      const safeR = Number.isFinite(rawR) ? Math.max(-100000, Math.min(1e7, rawR)) : 0;
      const rawY = Math.floor(Number(p.y));
      const rawD = Math.floor(Number(p.d));
      const nowTs = Date.now();
      return {
        id: `imp_${nowTs}_${Math.random().toString(36).slice(2, 6)}`,
        name: p.n.trim().slice(0, 20),
        email: String(p.e || 'friend@gmail.com').trim().slice(0, 40),
        status: p.s === 'bankrupt' ? 'bankrupt' : 'settled',
        year: Number.isFinite(rawY) && rawY >= 1 && rawY <= 999 ? rawY : 1,
        days: Number.isFinite(rawD) && rawD >= 0 && rawD <= 999999 ? rawD : 240,
        netAssets: Math.round(p.a),
        returnPct: Number(safeR.toFixed(2)),
        grade: String(p.g || 'B').slice(0, 4),
        title: String(p.t || '好友戰績').slice(0, 16),
        updatedAt: '好友匯入',
        updatedAtMs: nowTs,
        savedAt: nowTs,
      };
    } catch {
      return null;
    }
  }

  // ---------------- UI 狀態 ----------------

  const ui = {
    screen: 'landing', // 'landing' | 'game'
    selectedMode: 'normal', // 'normal' | 'leek'（一般模式 | 韭留美模式）
    sessionActive: false, // 避免首頁尚未載入存檔時覆寫掉原本存檔
    gameView: 'market', // 'market' | 'stock'
    lbTab: loadLeaderboardSettings().defaultTab, // 'all' | 'settled' | 'bankrupt'
    selectedStockId: 'semi',
    leftTab: 'all', // 'all' | 'stocks' | 'macro' | 'holdings' | 'log'
    marketViewMode: 'chart', // 'chart' | 'list'（預設折線圖，想切換列表再自行點選）
    homeTaiexMode: 'intraday', // 'intraday' | 'kline'
    chartTab: 'intraday', // 'intraday' | 'kline'
    ticketMode: 'instant', // 'instant' | 'cond'
    orderSide: 'buy', // 'buy' | 'sell' | 'day_long' | 'day_short' | 'borrow_short'
    orderUnit: 'lot', // 'lot' | 'odd'
    orderQty: 1,
    condSide: 'buy', // 'buy' | 'sell'
    condCondition: 'lte', // 'lte' | 'gte'
    condUnit: 'lot', // 'lot' | 'odd'
    condQty: 1,
    condPrice: '',
    brokerLotsDraft: {}, // stockId -> 整張借券張數草稿（僅限整張）
    reBuyQtyDraft: {}, // catalogId -> 房地產買進戶數草稿
    reSellQtyDraft: {}, // catalogId -> 房地產賣出戶數草稿
    speed: 1,
    paused: false,
    activeModal: null, // null | 'confirm_reset' | 'landing_menu' | 'friends' | 'guide' | 'paper' | 'debrief' | 'rumors' | 'broker' | 'bank' | 'realestate' | 'police' | 'annual' | 'bankrupt' | 'share_code' | 'import_friend'
    hoverIndex: null,
    toastTimer: null,
    policeWorking: false,
    policeSkipRequested: false,
    policeSummary: null,
    policeAnimator: null,
    policeTimer: null,
    landingBgAnimator: null,
    gmailEditing: false,
  };

  let tickAccumSeconds = 0;
  let lastFrameTs = null;
  let rafLoopId = null;
  let lastOrderBookMinute = -1;
  let lastOrderBookLockKey = '';
  let cachedOrderBook = { bids: [], asks: [], lockState: null, lockLots: 0 };
  let lastAutoSaveTs = 0;
  let lastPersistTs = 0;
  const AUTO_SAVE_INTERVAL_MS = 15000;

  // 效能優化：快取列表與卡片 DOM 節點，避免 10x 盤中每秒 9 次整塊重建 innerHTML 導致卡頓與點選丟失
  let marketCacheKey = '';
  let marketRowNodes = new Map();
  let lastTradeLogKey = '';
  let lastFlashLogKey = '';
  let lastCondListKey = '';
  let lastPolicyBannerKey = '';
  let lastPositionsStripKey = '';
  let lastOrderBannerKey = '';

  function resetDynamicRenderCaches() {
    marketCacheKey = '';
    marketRowNodes.clear();
    lastTradeLogKey = '';
    lastFlashLogKey = '';
    lastCondListKey = '';
    lastPolicyBannerKey = '';
    lastPositionsStripKey = '';
    lastOrderBannerKey = '';
    lastOrderBookMinute = -1;
    lastOrderBookLockKey = '';
  }

  const $ = (id) => document.getElementById(id);

  function showToast(msg, tone = 'info') {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.className =
      'fixed toast-safe-bottom left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl text-xs font-semibold shadow-lg border transition-all duration-200 max-w-[92vw] text-center ' +
      (tone === 'error'
        ? 'bg-[var(--card)] border-[var(--error)] text-[var(--error)]'
        : tone === 'warn'
        ? 'bg-[var(--card)] tone-panel-warn'
        : tone === 'success'
        ? 'bg-[var(--card)] border-[var(--success)] text-[var(--foreground)]'
        : 'bg-[var(--card)] border-[var(--border)] text-[var(--foreground)]');
    el.style.opacity = '1';
    el.style.pointerEvents = 'auto';
    clearTimeout(ui.toastTimer);
    ui.toastTimer = setTimeout(() => {
      el.style.opacity = '0';
      el.style.pointerEvents = 'none';
    }, 3400);
  }

  function flushEngineTickAlerts() {
    const alerts = engine.consumeTickAlerts();
    if (!alerts || alerts.length === 0) return false;
    // 優先顯示強制平倉警示，否則顯示最新一筆條件單成交通知
    const errAlert = alerts.find((a) => a.tone === 'error');
    const chosen = errAlert || alerts[alerts.length - 1];
    showToast(chosen.message, chosen.tone);
    return true;
  }

  function twColorClass(val) {
    if (val > 0.0001) return 'tw-up';
    if (val < -0.0001) return 'tw-down';
    return 'text-[var(--muted-foreground)]';
  }

  function twBgBadgeClass(val) {
    if (val > 0.0001) return 'tw-up-bg';
    if (val < -0.0001) return 'tw-down-bg';
    return 'bg-[var(--secondary)] text-[var(--muted-foreground)]';
  }

  function formatPct(val, withSign = true) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '0.00%';
    const sign = withSign && n > 0 ? '+' : '';
    return `${sign}${n.toFixed(2)}%`;
  }

  function formatPriceDiff(diff, price, prev) {
    const ref = Math.min(Math.abs(Number(price) || 0), Math.abs(Number(prev) || 0));
    const dec = ref >= 500 ? 0 : ref >= 50 ? 1 : 2;
    return Math.abs(Number(diff) || 0).toFixed(dec);
  }

  function formatRemainingCountdown() {
    const s = engine.state;
    const remMins = Math.max(0, MINUTES_PER_DAY - s.minuteIndex);
    const remRealSecs = Math.ceil((remMins / MINUTES_PER_DAY) * REAL_SECONDS_PER_DAY);
    const mm = String(Math.floor(remRealSecs / 60)).padStart(2, '0');
    const ss = String(remRealSecs % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  function syncMetaThemeColor() {
    const meta = $('meta-theme-color');
    if (!meta) return;
    if (ui.screen === 'landing') {
      meta.setAttribute('content', '#040d1d');
      return;
    }
    const isLight = document.documentElement.classList.contains('light');
    meta.setAttribute('content', isLight ? '#f4f7fb' : '#090d16');
  }

  // ---------------- 主時間推進迴圈（按需啟動 rAF，非盤中自動休眠零耗電） ----------------

  function isMainLoopNeeded() {
    return Boolean(
      ui.screen === 'game' &&
        engine.state &&
        engine.state.status === 'trading' &&
        !ui.paused &&
        !ui.policeWorking &&
        !ui.activeModal
    );
  }

  function stopMainLoop() {
    if (rafLoopId !== null) {
      cancelAnimationFrame(rafLoopId);
      rafLoopId = null;
    }
    lastFrameTs = null;
  }

  function syncMainLoop() {
    if (!isMainLoopNeeded()) {
      stopMainLoop();
      return;
    }
    if (rafLoopId !== null) return;
    lastFrameTs = performance.now();

    const step = (ts) => {
      if (!isMainLoopNeeded()) {
        stopMainLoop();
        return;
      }
      if (document.hidden) {
        lastFrameTs = ts;
        rafLoopId = requestAnimationFrame(step);
        return;
      }

      const dt = Math.min(0.25, Math.max(0, (ts - (lastFrameTs || ts)) / 1000));
      lastFrameTs = ts;

      const secsPerVirtualMin = REAL_SECONDS_PER_DAY / MINUTES_PER_DAY;
      tickAccumSeconds += dt * ui.speed;
      const minsToStep = Math.floor(tickAccumSeconds / secsPerVirtualMin);
      if (minsToStep >= 1) {
        tickAccumSeconds -= minsToStep * secsPerVirtualMin;
        const res = engine.stepMinutes(minsToStep);
        const hadAlert = flushEngineTickAlerts();
        if (res.bankrupt) {
          recordOutcomeToLeaderboard('bankrupt');
          ui.activeModal = 'bankrupt';
          saveGame();
          renderAll();
          stopMainLoop();
          return;
        } else if (res.closed) {
          if (engine.state.status === 'annual_settlement') {
            recordOutcomeToLeaderboard('settled');
            ui.activeModal = 'annual';
          } else {
            ui.activeModal = 'debrief';
          }
          saveGame();
          renderAll();
          stopMainLoop();
          return;
        } else {
          // 依真實時間節流（每 15 秒）或發生強平／條件單成交即刻保存，避免 10x 倍速下頻繁同步寫入阻塞主執行緒
          const now = Date.now();
          if (hadAlert || now - lastAutoSaveTs >= AUTO_SAVE_INTERVAL_MS) {
            saveGame();
          }
          renderLiveTickUpdate();
        }
      }

      rafLoopId = requestAnimationFrame(step);
    };

    rafLoopId = requestAnimationFrame(step);
  }

  function handleStartTradingDay() {
    if (!engine.state || engine.state.status !== 'premarket') return;
    engine.startTradingDay();
    flushEngineTickAlerts();
    ui.paused = false;
    tickAccumSeconds = 0;
    if (engine.state.status === 'bankrupt') {
      recordOutcomeToLeaderboard('bankrupt');
      ui.activeModal = 'bankrupt';
    } else {
      ui.activeModal = null;
    }
    saveGame();
    renderAll();
  }

  // ---------------- 畫面切換：首頁 ⇄ 大盤主頁 ⇄ 獨立個股頁 ----------------

  function openStockPage(stockId) {
    ui.selectedStockId = stockId;
    ui.hoverIndex = null;
    lastOrderBookMinute = -1;
    lastOrderBookLockKey = '';
    lastPositionsStripKey = '';
    lastCondListKey = '';
    lastOrderBannerKey = '';
    ui.gameView = 'stock';
    // 預填預設條件單價格（目前價位 -3%，方便快速微調）
    const curPrice = engine.state && engine.state.prices ? engine.state.prices[stockId] : 100;
    ui.condPrice = String(roundTwseTick(curPrice * 0.97));
    ui.condCondition = 'lte';
    const stockView = $('view-stock');
    if (stockView) {
      stockView.classList.remove('stock-page-enter');
      void stockView.offsetWidth;
      stockView.classList.add('stock-page-enter');
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
    renderAll();
  }

  function backToMarketPage() {
    ui.gameView = 'market';
    ui.hoverIndex = null;
    window.scrollTo({ top: 0, behavior: 'instant' });
    renderAll();
  }

  function goToLandingScreen() {
    if (ui.policeWorking) return;
    ui.paused = true;
    ui.activeModal = null;
    saveGame();
    ui.screen = 'landing';
    renderAll();
  }

  function syncLandingModeSelector() {
    const normBtn = $('btn-mode-normal');
    const leekBtn = $('btn-mode-leek');
    const hintEl = $('landing-mode-hint');
    const isLeek = ui.selectedMode === 'leek';
    if (normBtn) {
      normBtn.classList.toggle('is-active', !isLeek);
      normBtn.setAttribute('aria-selected', String(!isLeek));
    }
    if (leekBtn) {
      leekBtn.classList.toggle('is-active', isLeek);
      leekBtn.setAttribute('aria-selected', String(isLeek));
    }
    if (hintEl) {
      hintEl.textContent = isLeek
        ? '特殊模式・銀行借錢與券商借券皆無額度上限'
        : '標準制度・銀行額度 5x（依隨機政策浮動）';
    }
  }

  function syncLandingResetButton() {
    syncLandingModeSelector();
    const resetBtn = $('btn-landing-reset');
    const openBtn = $('btn-landing-open-market');
    const hasSave = hasSavedGame(ui.selectedMode);
    if (resetBtn) {
      resetBtn.classList.toggle('hidden', !hasSave);
    }
    if (openBtn) {
      openBtn.setAttribute('aria-label', hasSave ? '開市（繼續遊戲）' : '開市');
    }
  }

  // ---------------- 全畫面總渲染 ----------------

  function syncLandingBgAnimation() {
    if (ui.screen === 'landing' && !ui.activeModal) {
      const canvas = $('landing-bg-canvas');
      if (canvas) {
        if (!ui.landingBgAnimator) {
          ui.landingBgAnimator = new LandingStockBgAnimator(canvas);
        }
        ui.landingBgAnimator.start();
      }
    } else if (ui.landingBgAnimator) {
      ui.landingBgAnimator.stop();
    }
  }

  function redrawActiveCharts() {
    if (ui.screen === 'landing') {
      if (ui.landingBgAnimator) ui.landingBgAnimator.draw();
      return;
    }
    if (ui.screen === 'game' && engine.state) {
      if (ui.gameView === 'market') {
        renderHomeTaiexCard();
        if (ui.marketViewMode === 'chart' && ui.leftTab !== 'log') {
          redrawMarketMiniCanvasesOnly();
        }
      } else {
        renderStockChart();
      }
    }
    if (ui.activeModal === 'annual' && engine.state && engine.state.annualReport) {
      const eqCanvas = $('annual-equity-canvas');
      if (eqCanvas) drawAnnualEquityChart(eqCanvas, engine.state.annualReport.equityCurve);
    }
    if (ui.activeModal === 'police' && ui.policeAnimator && ui.policeAnimator.reducedMotion) {
      ui.policeAnimator.draw(0);
    }
  }

  function renderAll() {
    const landingEl = $('screen-landing');
    const gameEl = $('screen-game');
    if (!landingEl || !gameEl) return;

    syncMetaThemeColor();

    if (ui.screen === 'landing') {
      landingEl.classList.remove('hidden');
      gameEl.classList.add('hidden');
      syncLandingResetButton();
      renderModals();
      syncLandingBgAnimation();
      syncMainLoop();
      return;
    }

    syncLandingBgAnimation();
    landingEl.classList.add('hidden');
    gameEl.classList.remove('hidden');

    if (ui.gameView === 'market') {
      $('view-market').classList.remove('hidden');
      $('view-stock').classList.add('hidden');
      renderTopBar();
      renderPortfolioRibbon();
      if (!ui.activeModal) {
        renderHomeTaiexCard();
        renderMarketStocksPanel();
      } else {
        // 彈窗開啟時僅更新市場卡片 DOM 結構／頁籤文字，略過被遮擋的大面積 Canvas 重繪
        renderHomeTaiexCard(true);
        renderMarketStocksPanel(true);
      }
    } else {
      $('view-market').classList.add('hidden');
      $('view-stock').classList.remove('hidden');
      renderStockTopClock();
      renderStockDetail();
      if (!ui.activeModal) renderStockChart();
      renderStockPositionsStrip();
      renderOrderBookAndFlash();
      renderOrderTicket();
    }

    renderModals();
    syncMainLoop();
  }

  function renderLiveTickUpdate() {
    if (ui.screen !== 'game') return;
    if (ui.gameView === 'market') {
      renderTopBar();
      renderPortfolioRibbon();
      renderHomeTaiexCard();
      renderMarketStocksPanel();
    } else {
      renderStockTopClock();
      renderStockDetail();
      renderStockChart();
      renderStockPositionsStrip();
      renderOrderBookAndFlash();
      renderOrderTicketPreviewOnly();
      renderConditionalPanelLiveOnly();
    }
  }

  function enterGameFromLanding(forceNew = false) {
    const mode = ui.selectedMode === 'leek' ? 'leek' : 'normal';
    let loaded = false;
    if (!forceNew && hasSavedGame(mode)) {
      loaded = engine.importSaveData(safeGetLS(getSaveKeyForCurrentUser(mode)));
      if (loaded && engine.state.gameMode !== mode) {
        engine.state.gameMode = mode;
      }
    }
    ui.sessionActive = true;
    if (!loaded) {
      engine.createNewGame({ mode });
      saveGame(true);
    }

    resetDynamicRenderCaches();
    ui.screen = 'game';
    ui.gameView = 'market';
    ui.paused = false;

    if (!loaded) {
      // 進遊戲後、第 1 天開始前的規則與早報閱讀說明
      ui.activeModal = 'guide';
    } else if (engine.state.status === 'premarket') {
      ui.activeModal = 'paper';
    } else if (engine.state.status === 'postmarket') {
      ui.activeModal = 'debrief';
    } else if (engine.state.status === 'annual_settlement') {
      ui.activeModal = 'annual';
    } else if (engine.state.status === 'bankrupt') {
      ui.activeModal = 'bankrupt';
    } else {
      ui.activeModal = null;
    }

    renderAll();
  }

  // ---------------- 視圖一：大盤主畫面渲染 ----------------

  function renderTopBar() {
    const s = engine.state;
    const profile = getCurrentProfile();
    const cs = cloudSync ? cloudSync.getStatus() : null;
    $('top-date').textContent = `第 ${s.year} 年 Q${s.quarter}・第 ${s.monthInQuarter} 月・第 ${s.dayInMonth}/${TRADING_DAYS_PER_MONTH} 日`;
    const pill = $('top-account-pill');
    if (pill) {
      if (cs && cs.isConnected && profile) {
        pill.textContent = cs.state === 'syncing' ? `🔄 ${profile.name}・同步中…` : `☁️ ${profile.name}・已雲端同步`;
        pill.className = 'px-2.5 py-1.5 rounded-xl border text-xs font-semibold tone-badge-success hover:opacity-90 truncate max-w-[215px] cursor-pointer transition';
      } else if (cs && cs.state === 'token_expired' && profile) {
        pill.textContent = `🟡 ${profile.name}・點此續連雲端`;
        pill.className = 'px-2.5 py-1.5 rounded-xl border text-xs font-semibold tone-badge-warn hover:opacity-90 truncate max-w-[215px] cursor-pointer transition';
      } else if (profile) {
        pill.textContent = `📧 ${profile.name}（僅本機・點此雲端登入）`;
        pill.className = 'px-2.5 py-1.5 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:border-[var(--primary)]/60 truncate max-w-[215px] cursor-pointer transition';
      } else {
        pill.textContent = '☁️ 訪客模式（點此雲端登入）';
        pill.className = 'px-2.5 py-1.5 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:border-[var(--primary)]/60 truncate max-w-[215px] cursor-pointer transition';
      }
    }

    const modeBadge = $('top-mode-badge');
    if (modeBadge) {
      modeBadge.classList.toggle('hidden', s.gameMode !== 'leek');
    }

    const clockEl = $('top-clock');
    const countdownEl = $('top-countdown');
    const statusPill = $('top-status-pill');

    if (s.status === 'premarket') {
      clockEl.textContent = '08:30';
      countdownEl.textContent = '剩餘 05:00';
      statusPill.textContent = '盤前準備';
      statusPill.className = 'px-2.5 py-1 rounded-full text-xs font-bold bg-[var(--secondary)] text-[var(--foreground)]';
    } else if (s.status === 'trading') {
      clockEl.textContent = formatMinuteToClock(s.minuteIndex);
      countdownEl.textContent = `剩餘 ${formatRemainingCountdown()}`;
      statusPill.textContent = ui.paused ? '已暫停' : '盤中交易';
      statusPill.className = ui.paused
        ? 'px-2.5 py-1 rounded-full text-xs font-bold bg-[var(--secondary)] text-[var(--muted-foreground)]'
        : 'px-2.5 py-1 rounded-full text-xs font-bold tw-up-bg';
    } else if (s.status === 'postmarket') {
      clockEl.textContent = '13:30';
      countdownEl.textContent = '已收盤';
      statusPill.textContent = '盤後';
      statusPill.className = 'px-2.5 py-1 rounded-full text-xs font-bold bg-[var(--secondary)] text-[var(--muted-foreground)]';
    } else if (s.status === 'annual_settlement') {
      clockEl.textContent = '年結';
      countdownEl.textContent = `Y${s.year}完`;
      statusPill.textContent = '年度結算';
      statusPill.className = 'px-2.5 py-1 rounded-full text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)]';
    } else {
      clockEl.textContent = '清算';
      countdownEl.textContent = '破產';
      statusPill.textContent = '遊戲結束';
      statusPill.className = 'px-2.5 py-1 rounded-full text-xs font-bold tw-down-bg';
    }

    [1, 3, 10].forEach((spd) => {
      const btn = $(`btn-speed-${spd}`);
      if (!btn) return;
      const active = !ui.paused && ui.speed === spd;
      btn.className = active
        ? 'px-2.5 py-1.5 min-h-[34px] sm:min-h-0 rounded-lg text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)] transition'
        : 'px-2.5 py-1.5 min-h-[34px] sm:min-h-0 rounded-lg text-xs font-semibold bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition';
    });
    const pauseBtn = $('btn-pause');
    if (pauseBtn) {
      pauseBtn.textContent = ui.paused ? '▶' : '⏸';
      pauseBtn.className = ui.paused
        ? 'px-2.5 py-1.5 min-h-[34px] sm:min-h-0 rounded-lg text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)]'
        : 'px-2.5 py-1.5 min-h-[34px] sm:min-h-0 rounded-lg text-xs font-semibold bg-[var(--secondary)] text-[var(--muted-foreground)]';
    }

    // 更新 6 大加高 NPC 卡片即時徽章與動態副標題
    const badge = $('rumor-badge');
    if (badge) {
      if (s.unreadRumors > 0) {
        badge.textContent = s.unreadRumors;
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }
    }
    const subPaper = $('npc-sub-paper');
    if (subPaper && s.morningPaper) {
      subPaper.textContent = s.morningPaper.source || '今日焦點與產業脈動';
    }
    const subRumors = $('npc-sub-rumors');
    if (subRumors) {
      subRumors.textContent = s.unreadRumors > 0 ? `${s.unreadRumors} 則未讀新情報！` : '每月・每季神秘線報';
    }

    const ratePctStr = `${(engine.getCurrentLoanRate() * 100).toFixed(1).replace(/\.0$/, '')}%`;
    const bankDot = $('bank-debt-dot');
    if (bankDot) bankDot.classList.toggle('hidden', s.debt <= 0 && (!s.bankPolicy || s.bankPolicy.code === 'normal'));
    const subBank = $('npc-sub-bank');
    if (subBank) {
      const capLabel = engine.isUnlimitedMode() ? '無上限' : `上限 ${engine.getCurrentLoanCapMult()}x`;
      subBank.textContent = `${capLabel}・季息 ${ratePctStr}`;
    }

    const hasBrokerActivity =
      Object.keys(s.borrowedPool || {}).length > 0 ||
      Object.keys(s.borrowShorts || {}).length > 0 ||
      Object.keys(s.dayShorts || {}).length > 0 ||
      Object.keys(s.dayLongs || {}).length > 0 ||
      (s.brokerPolicy && s.brokerPolicy.code !== 'normal');
    const brokerDot = $('broker-active-dot');
    if (brokerDot) brokerDot.classList.toggle('hidden', !hasBrokerActivity);
    const subBroker = $('npc-sub-broker');
    if (subBroker) {
      const bCapLabel = engine.isUnlimitedMode() ? '無上限' : `${engine.getCurrentBrokerCapMult()}x`;
      const feeNote =
        engine.getCurrentBrokerFeeMult() < 0.99
          ? '・費5折'
          : engine.getCurrentBrokerFeeMult() > 1.01
          ? '・費調升'
          : '';
      subBroker.textContent = `整張借券・${bCapLabel}${feeNote}`;
    }

    const reOwnedCount = engine.getTotalRealEstateUnits();
    const reBadge = $('re-owned-badge');
    if (reBadge) {
      reBadge.textContent = `${reOwnedCount} 戶`;
      reBadge.classList.toggle('hidden', reOwnedCount <= 0);
    }
    const subRe = $('npc-sub-realestate');
    if (subRe) {
      const hpiStr = (s.housePriceIndex || 100).toFixed(1);
      const evHint = s.housingEvent ? (s.housingEvent.tone === 'up' ? '・🔥多頭' : '・❄️利空') : '・成屋/預售';
      subRe.textContent = `房價 ${hpiStr}${evHint}`;
    }

    const subPolice = $('npc-sub-police');
    if (subPolice) {
      subPolice.textContent = s.policeDaysWorked > 0 ? `已執勤 ${s.policeDaysWorked} 日・領 ${formatCurrency(s.totalPoliceIncome)}` : '跳過看盤・穩領薪資';
    }

    // 渲染銀行／券商／房市即時政策事件公告條（有變化才更新 DOM）
    const policyEl = $('policy-event-banner');
    if (policyEl) {
      const policyKey = [
        s.bankPolicy && s.bankPolicy.code !== 'normal' ? `${s.bankPolicy.code}:${s.bankPolicy.daysLeft}` : '',
        s.brokerPolicy && s.brokerPolicy.code !== 'normal' ? `${s.brokerPolicy.code}:${s.brokerPolicy.daysLeft}` : '',
        s.housingEvent ? `${s.housingEvent.id}:${s.housingEvent.daysLeft}` : '',
      ].join('|');
      if (policyKey !== lastPolicyBannerKey) {
        lastPolicyBannerKey = policyKey;
        const banners = [];
        if (s.bankPolicy && s.bankPolicy.code !== 'normal' && s.bankPolicy.banner) {
          const cls = s.bankPolicy.tone === 'up' ? 'tone-panel-danger' : 'tone-panel-success';
          banners.push(`<div class="px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 flex-wrap ${cls}"><span>${escapeHtml(s.bankPolicy.banner)}</span><span class="font-mono shrink-0 opacity-90">剩 ${s.bankPolicy.daysLeft} 交易日</span></div>`);
        }
        if (s.brokerPolicy && s.brokerPolicy.code !== 'normal' && s.brokerPolicy.banner) {
          const cls = s.brokerPolicy.tone === 'up' ? 'tone-panel-info' : 'tone-panel-warn';
          banners.push(`<div class="px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 flex-wrap ${cls}"><span>${escapeHtml(s.brokerPolicy.banner)}</span><span class="font-mono shrink-0 opacity-90">剩 ${s.brokerPolicy.daysLeft} 交易日</span></div>`);
        }
        if (s.housingEvent) {
          const cls = s.housingEvent.tone === 'up' ? 'tone-panel-danger' : 'tone-panel-warn';
          banners.push(`<div class="px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 flex-wrap ${cls}"><span>${escapeHtml(s.housingEvent.title)} — ${escapeHtml(s.housingEvent.desc)}</span><span class="font-mono shrink-0 opacity-90">剩 ${s.housingEvent.daysLeft} 交易日</span></div>`);
        }
        if (banners.length > 0) {
          policyEl.classList.remove('hidden');
          policyEl.innerHTML = banners.join('');
        } else {
          policyEl.classList.add('hidden');
          policyEl.innerHTML = '';
        }
      }
    }
  }

  function renderPortfolioRibbon() {
    const s = engine.state;
    const net = engine.getNetAssets();
    const portVal = engine.getPortfolioValue();
    const reVal = engine.getTotalRealEstateNetValue();
    const reCount = engine.getTotalRealEstateUnits();
    const dayLongPnL = engine.getDayLongUnrealizedPnL();
    const dayLongNotional = engine.getTotalDayLongNotional();
    const shortPnL = engine.getShortUnrealizedPnL();
    const shortNotional = engine.getTotalShortNotional();
    const longPnL = Object.keys(s.holdings || {}).reduce((acc, id) => {
      const hv = engine.getHoldingValuation(id);
      return acc + (hv ? hv.pnl : 0);
    }, 0);
    const totalRetPct = ((net - INITIAL_CASH) / INITIAL_CASH) * 100;
    const curRate = engine.getCurrentLoanRate();
    const ratePctStr = `${(curRate * 100).toFixed(1).replace(/\.0$/, '')}%`;
    const estInt = engine.getEstimatedQuarterlyInterest();
    const daysToInt = engine.getDaysUntilQuarterInterest();
    const dailyBorrowFee = engine.getEstimatedDailyBorrowFee();
    const remBorrow = engine.getRemainingBorrowLimit();

    $('stat-net').textContent = formatCurrency(net);
    $('stat-net-sub').innerHTML = `<span class="${twColorClass(totalRetPct)} font-semibold">累計 ${formatPct(totalRetPct)}</span>`;

    $('stat-cash').textContent = formatCurrency(s.cash);
    if (s.totalRentIncome > 0) {
      $('stat-cash-sub').textContent = `累計租金 ${formatCurrency(s.totalRentIncome)}${s.policeDaysWorked > 0 ? `・警薪 ${formatCurrency(s.totalPoliceIncome)}` : ''}`;
    } else if (s.policeDaysWorked > 0) {
      $('stat-cash-sub').textContent = `警薪累計 ${formatCurrency(s.totalPoliceIncome)}`;
    } else {
      $('stat-cash-sub').textContent = '可買股、買 ETF／黃金／美債、購屋或還款';
    }

    $('stat-holdings').textContent = formatCurrency(portVal + reVal);
    if (dayLongNotional > 0 || shortNotional > 0) {
      const dtPnL = dayLongPnL + shortPnL;
      $('stat-holdings-sub').innerHTML = `當沖／空單浮盈 <span class="${twColorClass(dtPnL)} font-semibold">${dtPnL >= 0 ? '+' : ''}${formatCurrency(dtPnL)}</span>${reCount > 0 ? `・房產 ${reCount} 戶` : ''}`;
    } else if (portVal > 0 && reCount > 0) {
      $('stat-holdings-sub').innerHTML = `證券 <span class="${twColorClass(longPnL)} font-semibold">${longPnL >= 0 ? '+' : ''}${formatCurrency(longPnL)}</span>・房產 ${reCount} 戶 (${formatCurrency(reVal)})`;
    } else if (reCount > 0) {
      const rePnL = reVal - engine.getTotalRealEstateCostBasis();
      $('stat-holdings-sub').innerHTML = `房產 ${reCount} 戶・估值損益 <span class="${twColorClass(rePnL)} font-semibold">${rePnL >= 0 ? '+' : ''}${formatCurrency(rePnL)}</span>`;
    } else if (portVal > 0) {
      $('stat-holdings-sub').innerHTML = `持倉淨損益 <span class="${twColorClass(longPnL)} font-semibold">${longPnL >= 0 ? '+' : ''}${formatCurrency(longPnL)}</span>`;
    } else {
      $('stat-holdings-sub').textContent = '目前空手觀望';
    }

    $('stat-debt').textContent = formatCurrency(s.debt);
    if (s.debt > 0) {
      $('stat-debt-sub').textContent = `季息${ratePctStr} ≈ ${formatCurrency(estInt)}（${daysToInt}日後扣・跌15%強平）`;
    } else if (dailyBorrowFee > 0) {
      $('stat-debt-sub').textContent = `每日借券費 ≈ ${formatCurrency(dailyBorrowFee)}`;
    } else if (engine.isUnlimitedMode()) {
      $('stat-debt-sub').textContent = `無負債（無額度上限・季利率 ${ratePctStr}）`;
    } else {
      $('stat-debt-sub').textContent = `額度 ${engine.getCurrentLoanCapMult()}x（可借 ${formatCurrency(remBorrow)}）・季息 ${ratePctStr}`;
    }

    const dangerBanner = $('danger-banner');
    if (dangerBanner) {
      const levNotional = s.debt + shortNotional + dayLongNotional;
      if (net <= 0 && s.status !== 'bankrupt') {
        dangerBanner.classList.remove('hidden');
        dangerBanner.textContent = `⚠️ 階段性帳面淨資產已轉負 (${formatCurrency(net)})！未賣出或未強平前不會強制破產；若賣出實現虧損、借貸持股跌 ≥15% 遭強平或扣息後已實現淨值歸零，將立刻破產！`;
      } else if (levNotional > 0 && net > 0 && (net < estInt * 1.5 || net < levNotional * 0.14)) {
        dangerBanner.classList.remove('hidden');
        dangerBanner.textContent = `⚠️ 淨值危機警報！目前帳面淨資產 ${formatCurrency(net)}，請注意槓桿／當沖與借貸 -15% 強制平倉風險！`;
      } else {
        dangerBanner.classList.add('hidden');
      }
    }
  }

  function renderHomeTaiexCard(skipCanvas = false) {
    const s = engine.state;
    const diff = s.taiex - s.taiexPrevClose;
    const pct = (diff / Math.max(1, s.taiexPrevClose)) * 100;

    $('home-taiex-value').textContent = s.taiex.toLocaleString('zh-TW', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    $('home-taiex-value').className = `text-lg sm:text-xl font-black font-mono tabular-nums ${twColorClass(diff)}`;
    $('home-taiex-change').textContent = `${diff >= 0 ? '▲' : '▼'}${Math.abs(diff).toFixed(1)} (${formatPct(pct)})`;
    $('home-taiex-change').className = `text-xs font-mono font-bold tabular-nums ${twColorClass(diff)}`;

    $('btn-home-taiex-intraday').className =
      ui.homeTaiexMode === 'intraday'
        ? 'px-2.5 py-1 rounded-lg text-xs font-semibold bg-[var(--primary)] text-[var(--primary-foreground)]'
        : 'px-2.5 py-1 rounded-lg text-xs font-medium bg-[var(--secondary)] text-[var(--muted-foreground)]';
    $('btn-home-taiex-kline').className =
      ui.homeTaiexMode === 'kline'
        ? 'px-2.5 py-1 rounded-lg text-xs font-semibold bg-[var(--primary)] text-[var(--primary-foreground)]'
        : 'px-2.5 py-1 rounded-lg text-xs font-medium bg-[var(--secondary)] text-[var(--muted-foreground)]';

    const startDayBtn = $('btn-home-start-day');
    if (startDayBtn) {
      startDayBtn.classList.toggle('hidden', s.status !== 'premarket');
    }

    if (skipCanvas) return;
    const canvas = $('taiex-home-canvas');
    if (!canvas) return;
    const taiexRel = s.currentIntraday && Array.isArray(s.currentIntraday.taiexRel) ? s.currentIntraday.taiexRel : [s.taiex / Math.max(1, s.taiexPrevClose)];
    if (ui.homeTaiexMode === 'intraday') {
      const tPrices = taiexRel.map((r) => s.taiexPrevClose * r);
      drawIntradayChart(canvas, {
        prices: tPrices,
        volumes: null,
        prevClose: s.taiexPrevClose,
        currentMinute: s.status === 'premarket' ? 0 : Math.min(tPrices.length - 1, s.minuteIndex),
        hoverIndex: null,
        isIndex: true,
      });
    } else {
      const endIdx = Math.min(taiexRel.length, s.minuteIndex + 1);
      const sliceP = taiexRel.slice(0, Math.max(1, endIdx)).map((r) => s.taiexPrevClose * r);
      const todayCandle =
        s.status === 'trading' && sliceP.length > 0
          ? {
              label: '今日',
              open: sliceP[0],
              high: Math.max(...sliceP),
              low: Math.min(...sliceP),
              close: s.taiex,
            }
          : null;
      drawKlineChart(canvas, {
        history: s.taiexHistory,
        todayCandle,
        hoverIndex: null,
        isIndex: true,
      });
    }
  }

  function countActivePositions() {
    const s = engine.state;
    const condIds = (s.conditionalOrders || []).map((o) => o.stockId);
    const set = new Set([
      ...Object.keys(s.holdings || {}),
      ...Object.keys(s.dayLongs || {}),
      ...Object.keys(s.dayShorts || {}),
      ...Object.keys(s.borrowShorts || {}),
      ...Object.keys(s.borrowedPool || {}),
      ...condIds,
    ]);
    return set.size;
  }

  function drawSingleMarketMiniCanvas(canvas, stId) {
    const s = engine.state;
    if (!canvas || !s) return;
    const intradaySeries = s.currentIntraday && s.currentIntraday.series && s.currentIntraday.series[stId];
    const useIntraday = Boolean(intradaySeries && s.status !== 'premarket' && s.minuteIndex >= 3);
    if (useIntraday) {
      const pts = intradaySeries.prices.slice(0, s.minuteIndex + 1);
      drawMiniStockSparkline(canvas, { points: pts, refPrice: s.prevCloses[stId], totalSlots: 271 });
    } else {
      const hist = (s.stockHistory[stId] || []).slice(-15).map((c) => c.close);
      const pts = [...hist, s.prices[stId]];
      drawMiniStockSparkline(canvas, { points: pts, refPrice: pts[0] || s.prevCloses[stId], totalSlots: pts.length });
    }
  }

  function redrawMarketMiniCanvasesOnly() {
    if (marketRowNodes.size === 0) return;
    marketRowNodes.forEach((node, stId) => {
      if (node.canvas) drawSingleMarketMiniCanvas(node.canvas, stId);
    });
  }

  function renderMarketStocksPanel(skipCanvas = false) {
    const s = engine.state;
    const container = $('market-stocks-container');
    if (!container) return;

    $('tab-left-holdings').textContent = `我的倉位 (${countActivePositions()})`;

    ['all', 'stocks', 'macro', 'holdings', 'log'].forEach((t) => {
      const el = $(`tab-left-${t}`);
      if (!el) return;
      el.className =
        ui.leftTab === t
          ? 'px-3 py-1.5 rounded-lg text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)] transition'
          : 'px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition';
    });

    // 列表 / 折線圖 觀看模式切換鈕樣式
    $('btn-view-list').className =
      ui.marketViewMode === 'list'
        ? 'px-2.5 py-1 rounded-lg text-xs font-semibold bg-[var(--primary)] text-[var(--primary-foreground)] transition'
        : 'px-2.5 py-1 rounded-lg text-xs font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition';
    $('btn-view-chart').className =
      ui.marketViewMode === 'chart'
        ? 'px-2.5 py-1 rounded-lg text-xs font-semibold bg-[var(--primary)] text-[var(--primary-foreground)] transition'
        : 'px-2.5 py-1 rounded-lg text-xs font-medium text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition';

    if (ui.leftTab === 'log') {
      marketCacheKey = '';
      marketRowNodes.clear();
      const modeHint = $('view-mode-hint');
      if (modeHint) modeHint.textContent = '目前：歷史成交紀錄';
      const head = s.tradeLog[0];
      const logKey = `${s.tradeLog.length}|${head ? `${head.time}:${head.side}:${head.name}:${head.total}` : 'empty'}`;
      if (logKey === lastTradeLogKey && container.dataset.viewTag === 'log') return;
      lastTradeLogKey = logKey;
      container.dataset.viewTag = 'log';

      if (s.tradeLog.length === 0) {
        container.innerHTML = `<div class="p-8 text-center text-xs text-[var(--muted-foreground)]">尚無成交紀錄，點擊任一標的或「🏠 房地產 NPC」即可進場交易！</div>`;
        return;
      }
      const sideLabel = {
        buy: { txt: '買多', cls: 'tw-up-bg' },
        sell: { txt: '賣多', cls: 'tw-down-bg' },
        cond_buy: { txt: '條件買', cls: 'tw-up-bg' },
        cond_sell: { txt: '條件賣', cls: 'tw-down-bg' },
        force_liq: { txt: '🚨強平', cls: 'tw-limit-down' },
        day_long: { txt: '當沖多', cls: 'tw-up-soft' },
        day_long_sell: { txt: '沖多平', cls: 'bg-[var(--secondary)] text-[var(--foreground)]' },
        day_short: { txt: '當沖空', cls: 'tw-short-soft' },
        day_cover: { txt: '當沖補', cls: 'bg-[var(--secondary)] text-[var(--foreground)]' },
        borrow_short: { txt: '借券空', cls: 'tw-short-soft' },
        borrow_cover: { txt: '還券補', cls: 'bg-[var(--secondary)] text-[var(--foreground)]' },
        re_buy: { txt: '🏠買房', cls: 'tw-up-bg' },
        re_sell: { txt: '🏠賣房', cls: 'tw-down-bg' },
        re_deliver: { txt: '🏗️交屋', cls: 'tone-badge-info' },
      };
      container.innerHTML = `<div class="divide-y divide-[var(--card-border)]">${s.tradeLog
        .map((tr) => {
          const sl = sideLabel[tr.side] || { txt: String(tr.side || ''), cls: 'bg-[var(--secondary)]' };
          const isRealEstate = tr.side === 're_buy' || tr.side === 're_sell' || tr.side === 're_deliver';
          const qtyPriceStr = isRealEstate
            ? `${(tr.qty || 1).toLocaleString()} 戶 @ 單價 ${formatCurrency(tr.price)}`
            : `${tr.qty.toLocaleString()}股 @ ${formatTwsePrice(tr.price)}`;
          return `
          <div class="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 flex-wrap">
                <span class="px-1.5 py-0.5 rounded font-bold ${sl.cls}">${escapeHtml(sl.txt)}</span>
                <span class="font-bold">${escapeHtml(tr.name)}</span>
                <span class="text-[var(--muted-foreground)] tabular-nums">${qtyPriceStr}</span>
              </div>
              <div class="text-[var(--muted-foreground)] mt-0.5 tabular-nums">${escapeHtml(tr.time)}</div>
            </div>
            <div class="text-right shrink-0 tabular-nums font-mono">
              <div class="font-semibold">${formatCurrency(tr.total)}</div>
              ${tr.pnl !== null && tr.pnl !== undefined ? `<div class="${twColorClass(tr.pnl)} font-bold">${tr.pnl >= 0 ? '+' : ''}${formatCurrency(tr.pnl)}</div>` : ''}
            </div>
          </div>`;
        })
        .join('')}</div>`;
      return;
    }

    lastTradeLogKey = '';
    container.dataset.viewTag = ui.marketViewMode;

    let list = TW_STOCKS_BASE;
    if (ui.leftTab === 'stocks') {
      list = TW_STOCKS_BASE.filter((st) => isEquityStock(st));
    } else if (ui.leftTab === 'macro') {
      list = TW_STOCKS_BASE.filter((st) => !isEquityStock(st));
    } else if (ui.leftTab === 'holdings') {
      list = TW_STOCKS_BASE.filter(
        (st) =>
          (s.holdings[st.id] && s.holdings[st.id].shares > 0) ||
          (s.dayLongs && s.dayLongs[st.id] && s.dayLongs[st.id].shares > 0) ||
          (s.dayShorts[st.id] && s.dayShorts[st.id].shares > 0) ||
          (s.borrowShorts[st.id] && s.borrowShorts[st.id].shares > 0) ||
          (s.borrowedPool[st.id] && s.borrowedPool[st.id] > 0) ||
          (s.conditionalOrders || []).some((o) => o.stockId === st.id)
      );
    }

    const modeHint = $('view-mode-hint');
    if (modeHint) {
      modeHint.textContent = ui.marketViewMode === 'chart' ? `目前：${list.length} 檔即時折線圖` : `目前：${list.length} 檔清單報價`;
    }

    if (list.length === 0) {
      if (marketCacheKey !== 'EMPTY') {
        marketCacheKey = 'EMPTY';
        marketRowNodes.clear();
        container.innerHTML = `<div class="p-8 text-center text-xs text-[var(--muted-foreground)]">目前沒有任何持股、當沖、空單或條件單！（若想查看房產請點上方「🏠 房地產 NPC」）</div>`;
      }
      return;
    }

    const fmtLots = (sh) => (sh >= 1000 && sh % 1000 === 0 ? `${sh / 1000}張` : `${sh.toLocaleString()}股`);

    const buildPosBadges = (stId) => {
      const parts = [];
      const pos = s.holdings[stId];
      if (pos && pos.shares > 0) {
        const hv = engine.getHoldingValuation(stId);
        const pnlPct = hv ? hv.pnlPct : 0;
        parts.push(`<span class="text-xs font-semibold tabular-nums ${twColorClass(hv ? hv.pnl : 0)}">多 ${fmtLots(pos.shares)} (${formatPct(pnlPct)})</span>`);
        if (pos.loanShares > 0 && s.debt > 0 && pos.loanAvgCost > 0) {
          const liqPrice = pos.loanAvgCost * (1 - LOAN_FORCE_LIQUIDATION_DROP);
          parts.push(`<span class="text-xs px-1.5 py-0.5 rounded tone-badge-warn font-semibold tabular-nums">⚠️強平 ${formatTwsePrice(liqPrice)}</span>`);
        }
      }
      const dl = (s.dayLongs || {})[stId];
      if (dl && dl.shares > 0) {
        const dv = engine.getDayLongValuation(stId);
        const pnl = dv ? dv.pnl : 0;
        parts.push(`<span class="text-xs px-1.5 py-0.5 rounded tw-up-soft font-semibold tabular-nums">⚡沖多 ${fmtLots(dl.shares)} (${pnl >= 0 ? '+' : ''}${formatCurrency(pnl)})</span>`);
      }
      const ds = s.dayShorts[stId];
      if (ds && ds.shares > 0) {
        const sv = engine.getShortValuation(stId, 'day');
        const pnl = sv ? sv.pnl : 0;
        parts.push(`<span class="text-xs px-1.5 py-0.5 rounded tw-short-soft font-semibold tabular-nums">⚡沖空 ${fmtLots(ds.shares)} (${pnl >= 0 ? '+' : ''}${formatCurrency(pnl)})</span>`);
      }
      const bs = s.borrowShorts[stId];
      if (bs && bs.shares > 0) {
        const bv = engine.getShortValuation(stId, 'borrow');
        const pnl = bv ? bv.pnl : 0;
        parts.push(`<span class="text-xs px-1.5 py-0.5 rounded tw-short-soft font-semibold tabular-nums">🔻券空 ${fmtLots(bs.shares)} (${pnl >= 0 ? '+' : ''}${formatCurrency(pnl)})</span>`);
      }
      const bp = s.borrowedPool[stId];
      if (bp && bp > 0) {
        parts.push(`<span class="text-xs text-[var(--muted-foreground)]">可空券 ${fmtLots(bp)}</span>`);
      }
      const condCnt = (s.conditionalOrders || []).filter((o) => o.stockId === stId).length;
      if (condCnt > 0) {
        parts.push(`<span class="text-xs px-1.5 py-0.5 rounded bg-[var(--secondary)] text-[var(--foreground)] font-semibold">🎯條件×${condCnt}</span>`);
      }
      return parts.join(' ');
    };

    const getPctBadgeHtml = (stId, price, diff, pct, limits) => {
      const lockInfo = engine.getLimitLockStatus(stId);
      const isLimitUp = price >= limits.up && s.status !== 'premarket';
      const isLimitDown = price <= limits.down && s.status !== 'premarket';
      if (lockInfo.lock === 'up_locked' && s.status !== 'premarket') {
        return `<span class="px-1.5 py-0.5 rounded text-xs font-extrabold tw-limit-up">🔒漲停鎖死</span>`;
      }
      if (lockInfo.lock === 'down_locked' && s.status !== 'premarket') {
        return `<span class="px-1.5 py-0.5 rounded text-xs font-extrabold tw-limit-down">🔒跌停鎖死</span>`;
      }
      if (isLimitUp) return `<span class="px-1.5 py-0.5 rounded text-xs font-bold tw-limit-up">漲停</span>`;
      if (isLimitDown) return `<span class="px-1.5 py-0.5 rounded text-xs font-bold tw-limit-down">跌停</span>`;
      return `<span class="px-1.5 py-0.5 rounded text-xs font-semibold tabular-nums ${twBgBadgeClass(diff)}">${formatPct(pct)}</span>`;
    };

    const structKey = `${ui.leftTab}|${ui.marketViewMode}|${s.totalDaysElapsed}|${list.map((st) => st.id).join(',')}`;
    const needRebuild = structKey !== marketCacheKey;

    if (needRebuild) {
      marketCacheKey = structKey;
      marketRowNodes.clear();

      if (ui.marketViewMode === 'chart') {
        container.innerHTML = `<div class="p-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">${list
          .map((st) => {
            const nonEquityAccent = !isEquityStock(st) ? 'border-amber-500/40' : 'border-[var(--border)]';
            return `
            <button type="button" data-stock-id="${st.id}" class="stock-card-btn text-left p-2.5 rounded-2xl bg-[var(--background)] border ${nonEquityAccent} hover:border-[var(--primary)] transition flex flex-col gap-1.5">
              <div class="flex items-start justify-between gap-1">
                <div class="min-w-0">
                  <div class="font-extrabold text-sm truncate">${escapeHtml(st.name)}</div>
                  <div class="text-xs text-[var(--muted-foreground)] truncate">${escapeHtml(st.code)}・${escapeHtml(st.sector)}</div>
                </div>
                <div class="text-right shrink-0">
                  <div data-role="price" class="font-mono font-black text-sm tabular-nums">--</div>
                  <div data-role="badge" class="mt-0.5"></div>
                </div>
              </div>
              <div class="w-full h-[58px]">
                <canvas class="mini-stock-canvas w-full h-full block" data-stock-id="${st.id}"></canvas>
              </div>
              <div data-role="pos" class="hidden flex flex-wrap gap-1 pt-0.5 border-t border-[var(--card-border)]"></div>
            </button>`;
          })
          .join('')}</div>`;
      } else {
        container.innerHTML = `<div class="divide-y divide-[var(--card-border)]">${list
          .map((st) => {
            const chips = s.currentDayPlan.stocks[st.id].chips;
            const chipDot = !isEquityStock(st)
              ? `<span class="text-xs px-1.5 py-0.5 rounded tone-badge-warn font-medium">${st.assetType === 'bond' ? '免交易稅' : '低稅 0.1%'}</span>`
              : chips.chipTag === '隔日沖警戒'
              ? `<span class="text-xs px-1.5 py-0.5 rounded tone-badge-warn font-medium">⚡隔日沖</span>`
              : chips.chipTag === '土洋合買' || chips.chipTag === '外資買超' || chips.chipTag === '投信認養'
              ? `<span class="text-xs px-1.5 py-0.5 rounded tw-up-soft">${escapeHtml(chips.chipTag)}</span>`
              : chips.chipTag === '外資提款' || chips.chipTag === '融資偏熱'
              ? `<span class="text-xs px-1.5 py-0.5 rounded tw-down-soft">${escapeHtml(chips.chipTag)}</span>`
              : '';

            return `
            <button type="button" data-stock-id="${st.id}" class="stock-row w-full text-left px-3.5 py-3 hover:bg-[var(--secondary)]/55 flex items-center justify-between gap-2 transition">
              <div class="min-w-0">
                <div class="flex items-center gap-1.5 flex-wrap">
                  <span class="font-extrabold text-sm">${escapeHtml(st.name)}</span>
                  <span class="text-xs text-[var(--muted-foreground)] font-mono">${escapeHtml(st.code)}</span>
                  <span class="text-xs px-1.5 py-0.5 rounded bg-[var(--background)] border border-[var(--border)] text-[var(--muted-foreground)]">${escapeHtml(st.sector)}</span>
                  ${chipDot}
                </div>
                <div data-role="pos" class="hidden flex items-center gap-1.5 mt-1 flex-wrap"></div>
              </div>
              <div class="flex items-center gap-2.5 shrink-0">
                <div class="text-right">
                  <div data-role="price" class="font-bold text-sm font-mono tabular-nums">--</div>
                  <div data-role="badge" class="mt-0.5"></div>
                </div>
                <span class="text-xs text-[var(--muted-foreground)]">›</span>
              </div>
            </button>`;
          })
          .join('')}</div>`;
      }

      container.querySelectorAll('[data-stock-id]').forEach((el) => {
        if (el.tagName === 'CANVAS') return;
        const stId = el.dataset.stockId;
        marketRowNodes.set(stId, {
          priceEl: el.querySelector('[data-role="price"]'),
          badgeEl: el.querySelector('[data-role="badge"]'),
          posEl: el.querySelector('[data-role="pos"]'),
          canvas: el.querySelector('.mini-stock-canvas'),
          lastPriceText: '',
          lastPriceCls: '',
          lastBadgeHtml: '',
          lastPosHtml: null,
        });
      });
    }

    // 就地差量更新價格、漲跌幅徽章、倉位標記與迷你走勢圖（零 DOM 銷毀，杜絕 10x 點擊遺失與捲動跳動）
    const isChart = ui.marketViewMode === 'chart';
    const priceBaseCls = isChart ? 'font-mono font-black text-sm tabular-nums ' : 'font-bold text-sm font-mono tabular-nums ';
    list.forEach((st) => {
      const node = marketRowNodes.get(st.id);
      if (!node) return;
      const price = s.prices[st.id];
      const prev = s.prevCloses[st.id];
      const diff = price - prev;
      const pct = (diff / Math.max(1e-6, prev)) * 100;
      const limits = s.currentDayPlan.stocks[st.id].limits;

      const priceText = formatTwsePrice(price);
      const priceCls = priceBaseCls + twColorClass(diff);
      if (node.priceEl) {
        if (node.lastPriceText !== priceText) {
          node.priceEl.textContent = priceText;
          node.lastPriceText = priceText;
        }
        if (node.lastPriceCls !== priceCls) {
          node.priceEl.className = priceCls;
          node.lastPriceCls = priceCls;
        }
      }

      const badgeHtml = getPctBadgeHtml(st.id, price, diff, pct, limits);
      if (node.badgeEl && node.lastBadgeHtml !== badgeHtml) {
        node.badgeEl.innerHTML = badgeHtml;
        node.lastBadgeHtml = badgeHtml;
      }

      const posHtml = buildPosBadges(st.id);
      if (node.posEl && node.lastPosHtml !== posHtml) {
        node.lastPosHtml = posHtml;
        if (posHtml) {
          node.posEl.innerHTML = posHtml;
          node.posEl.classList.remove('hidden');
        } else {
          node.posEl.innerHTML = '';
          node.posEl.classList.add('hidden');
        }
      }

      if (isChart && !skipCanvas && node.canvas) {
        drawSingleMarketMiniCanvas(node.canvas, st.id);
      }
    });
  }

  // ---------------- 視圖二：獨立個股交易頁面渲染 ----------------

  function renderStockTopClock() {
    const s = engine.state;
    const clockEl = $('stock-top-clock');
    if (clockEl) {
      if (s.status === 'premarket') clockEl.textContent = '08:30 盤前';
      else if (s.status === 'trading') clockEl.textContent = `${formatMinuteToClock(s.minuteIndex)}・剩 ${formatRemainingCountdown()}`;
      else clockEl.textContent = '13:30 收盤';
    }
    const pBtn = $('btn-stock-pause');
    if (pBtn) {
      pBtn.textContent = ui.paused ? '▶' : '⏸';
      pBtn.className = ui.paused
        ? 'px-2.5 py-1 min-h-[34px] sm:min-h-0 rounded-md text-xs font-semibold bg-[var(--primary)] text-[var(--primary-foreground)]'
        : 'px-2.5 py-1 min-h-[34px] sm:min-h-0 rounded-md text-xs font-medium bg-[var(--secondary)] text-[var(--muted-foreground)]';
    }
    [1, 3, 10].forEach((spd) => {
      const btn = $(`btn-stock-speed-${spd}`);
      if (!btn) return;
      const active = !ui.paused && ui.speed === spd;
      btn.className = active
        ? 'px-2.5 py-1 min-h-[34px] sm:min-h-0 rounded-md text-xs font-semibold bg-[var(--primary)] text-[var(--primary-foreground)] transition'
        : 'px-2.5 py-1 min-h-[34px] sm:min-h-0 rounded-md text-xs font-medium bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition';
    });
  }

  function renderStockDetail() {
    const s = engine.state;
    const st = TW_STOCKS_BASE.find((x) => x.id === ui.selectedStockId) || TW_STOCKS_BASE[0];
    const price = s.prices[st.id];
    const prev = s.prevCloses[st.id];
    const diff = price - prev;
    const pct = (diff / Math.max(1e-6, prev)) * 100;
    const plan = s.currentDayPlan.stocks[st.id];
    const chips = plan.chips;

    $('detail-name').textContent = st.name;
    $('detail-code').textContent = st.code;
    $('detail-sector').textContent = st.sector;

    const pEl = $('detail-price');
    pEl.textContent = formatTwsePrice(price);
    pEl.className = `text-3xl font-bold font-mono tabular-nums ${twColorClass(diff)}`;

    const lockInfo = engine.getLimitLockStatus(st.id);
    const isUpLocked = lockInfo.lock === 'up_locked' && s.status !== 'premarket';
    const isDownLocked = lockInfo.lock === 'down_locked' && s.status !== 'premarket';
    const lockBadge = $('detail-lock-badge');
    if (lockBadge) {
      if (isUpLocked) {
        lockBadge.textContent = `🔒 漲停鎖死・排買 ${lockInfo.lots.toLocaleString()} 張`;
        lockBadge.className = 'text-xs font-extrabold px-2 py-0.5 rounded-md tw-limit-up';
      } else if (isDownLocked) {
        lockBadge.textContent = `🔒 跌停鎖死・排賣 ${lockInfo.lots.toLocaleString()} 張`;
        lockBadge.className = 'text-xs font-extrabold px-2 py-0.5 rounded-md tw-limit-down';
      } else {
        lockBadge.className = 'hidden text-xs font-extrabold px-2 py-0.5 rounded-md';
        lockBadge.textContent = '';
      }
    }

    const isLimUp = price >= plan.limits.up && s.status !== 'premarket';
    const isLimDown = price <= plan.limits.down && s.status !== 'premarket';
    const limTag =
      !isUpLocked && isLimUp
        ? '<span class="ml-1 px-1.5 py-0.5 rounded text-xs font-bold tw-limit-up">漲停</span>'
        : !isDownLocked && isLimDown
        ? '<span class="ml-1 px-1.5 py-0.5 rounded text-xs font-bold tw-limit-down">跌停</span>'
        : '';
    $('detail-change').innerHTML = `<span class="font-mono tabular-nums font-semibold ${twColorClass(diff)}">${diff >= 0 ? '▲' : '▼'}${formatPriceDiff(diff, price, prev)} (${formatPct(pct)})</span> ${limTag}`;

    $('detail-open').textContent = s.status === 'premarket' ? '--' : formatTwsePrice(s.todayOpen[st.id]);
    $('detail-high').textContent = s.status === 'premarket' ? '--' : formatTwsePrice(s.todayHigh[st.id]);
    $('detail-low').textContent = s.status === 'premarket' ? '--' : formatTwsePrice(s.todayLow[st.id]);
    $('detail-prev').textContent = formatTwsePrice(prev);
    $('detail-vol').textContent = s.status === 'premarket' ? '0 張' : `${s.todayVolume[st.id].toLocaleString()} 張`;
    $('detail-limits').innerHTML = `<span class="tw-up">${formatTwsePrice(plan.limits.up)}</span> / <span class="tw-down">${formatTwsePrice(plan.limits.down)}</span>`;

    const chipsRow = $('detail-chips-row');
    const hideTaiwanChips = st.assetType === 'commodity' || st.assetType === 'bond';
    if (chipsRow) chipsRow.classList.toggle('hidden', hideTaiwanChips);
    if (!hideTaiwanChips) {
      const fmtNet = (n) => `<span class="font-mono tabular-nums font-semibold ${twColorClass(n)}">${n > 0 ? '+' : ''}${n.toLocaleString()}</span>`;
      $('chip-foreign').innerHTML = fmtNet(chips.foreignNet);
      $('chip-trust').innerHTML = fmtNet(chips.trustNet);
      $('chip-dealer').innerHTML = fmtNet(chips.dealerNet);
      $('chip-margin').innerHTML = fmtNet(chips.marginChange);
      $('chip-overnight').innerHTML =
        chips.overnightScore >= 72
          ? `<span class="font-bold tone-warn tabular-nums">${chips.overnightScore}%</span>`
          : `<span class="tabular-nums text-[var(--muted-foreground)]">${chips.overnightScore}%</span>`;
    }
  }

  function renderStockChart() {
    const canvas = $('main-chart-canvas');
    if (!canvas) return;
    const s = engine.state;
    const st = TW_STOCKS_BASE.find((x) => x.id === ui.selectedStockId) || TW_STOCKS_BASE[0];

    ['intraday', 'kline'].forEach((t) => {
      const btn = $(`tab-chart-${t}`);
      if (!btn) return;
      btn.className =
        ui.chartTab === t
          ? 'px-3 py-1 rounded-lg text-xs font-semibold bg-[var(--primary)] text-[var(--primary-foreground)] transition'
          : 'px-3 py-1 rounded-lg text-xs font-medium bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition';
    });

    if (ui.chartTab === 'intraday') {
      const series =
        (s.currentIntraday && s.currentIntraday.series && s.currentIntraday.series[st.id]) || {
          prices: [s.prices[st.id]],
          volumes: [0],
        };
      drawIntradayChart(canvas, {
        prices: series.prices,
        volumes: series.volumes,
        prevClose: s.prevCloses[st.id],
        currentMinute: s.status === 'premarket' ? 0 : Math.min(series.prices.length - 1, s.minuteIndex),
        hoverIndex: ui.hoverIndex,
        isIndex: false,
      });
    } else {
      const todayCandle =
        s.status === 'trading'
          ? {
              label: '今日',
              open: s.todayOpen[st.id],
              high: s.todayHigh[st.id],
              low: s.todayLow[st.id],
              close: s.prices[st.id],
              volume: s.todayVolume[st.id],
            }
          : null;
      drawKlineChart(canvas, {
        history: s.stockHistory[st.id],
        todayCandle,
        hoverIndex: ui.hoverIndex,
        isIndex: false,
      });
    }
  }

  function renderStockPositionsStrip() {
    const strip = $('stock-positions-strip');
    if (!strip) return;
    const s = engine.state;
    const stId = ui.selectedStockId;
    const price = s.prices[stId];

    const longPos = s.holdings[stId];
    const dayLong = (s.dayLongs || {})[stId];
    const dayShort = s.dayShorts[stId];
    const borrowShort = s.borrowShorts[stId];
    const poolShares = s.borrowedPool[stId] || 0;

    const stripKey = `${stId}|${price}|${s.debt > 0 ? 1 : 0}|${longPos ? `${longPos.shares}:${longPos.avgCost}:${longPos.loanShares}` : 0}|${dayLong ? `${dayLong.shares}:${dayLong.avgPrice}` : 0}|${dayShort ? `${dayShort.shares}:${dayShort.avgPrice}` : 0}|${borrowShort ? `${borrowShort.shares}:${borrowShort.avgPrice}` : 0}|${poolShares}`;
    if (stripKey === lastPositionsStripKey) return;
    lastPositionsStripKey = stripKey;

    let longCard = `<div class="p-3 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs"><div class="text-[var(--muted-foreground)]">現股多頭持股</div><div class="font-semibold mt-0.5 text-[var(--muted-foreground)]">尚無持股</div></div>`;
    if (longPos && longPos.shares > 0) {
      const hv = engine.getHoldingValuation(stId);
      const pnl = hv ? hv.pnl : 0;
      const pnlPct = hv ? hv.pnlPct : 0;
      const netVal = hv ? hv.netProceeds : 0;
      const hasLoanRisk = longPos.loanShares > 0 && s.debt > 0 && longPos.loanAvgCost > 0;
      const liqPrice = hasLoanRisk ? longPos.loanAvgCost * (1 - LOAN_FORCE_LIQUIDATION_DROP) : 0;
      longCard = `
        <div class="p-3 rounded-xl bg-[var(--card)] border ${hasLoanRisk ? 'border-amber-500/50' : 'border-[var(--border)]'} text-xs flex flex-col justify-center gap-0.5">
          <div class="flex items-center justify-between gap-1 text-[var(--muted-foreground)]">
            <span>現股持股・均價 ${formatTwsePrice(longPos.avgCost)}</span>
            <span class="text-[11px] opacity-80">已計賣出稅費</span>
          </div>
          <div class="font-extrabold font-mono">${longPos.shares.toLocaleString()} 股・淨值 ${formatCurrency(netVal)}</div>
          <div class="font-extrabold font-mono ${twColorClass(pnl)}">${pnl >= 0 ? '+' : ''}${formatCurrency(pnl)} (${formatPct(pnlPct)})</div>
          ${
            hasLoanRisk
              ? `<div class="text-[11px] font-semibold tone-warn mt-0.5">⚠️ 借貸部位 ${longPos.loanShares.toLocaleString()} 股・強平價 ${formatTwsePrice(liqPrice)} (-15%)</div>`
              : ''
          }
        </div>`;
    }

    let dayLongCard = `<div class="p-3 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs"><div class="text-[var(--muted-foreground)]">⚡ 當沖多單</div><div class="font-semibold mt-0.5 text-[var(--muted-foreground)]">無未平倉當沖多單</div></div>`;
    if (dayLong && dayLong.shares > 0) {
      const dv = engine.getDayLongValuation(stId);
      const pnl = dv ? dv.pnl : 0;
      const pnlPct = dv ? dv.pnlPct : 0;
      dayLongCard = `
        <div class="p-3 rounded-xl bg-[var(--card)] border border-rose-500/50 text-xs flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="tw-up font-bold">⚡ 當沖多單・均多 ${formatTwsePrice(dayLong.avgPrice)} <span class="text-[11px] font-normal text-[var(--muted-foreground)]">已計平倉稅費</span></div>
            <div class="font-extrabold font-mono mt-0.5">${dayLong.shares.toLocaleString()} 股 <span class="${twColorClass(pnl)}">(${pnl >= 0 ? '+' : ''}${formatCurrency(pnl)}・${formatPct(pnlPct)})</span></div>
          </div>
          <button type="button" data-strip-action="close-day-long" class="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)] shrink-0">全部沖銷</button>
        </div>`;
    }

    let dayShortCard = `<div class="p-3 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs"><div class="text-[var(--muted-foreground)]">⚡ 當沖空單 (免借券)</div><div class="font-semibold mt-0.5 text-[var(--muted-foreground)]">無未平倉當沖空單</div></div>`;
    if (dayShort && dayShort.shares > 0) {
      const sv = engine.getShortValuation(stId, 'day');
      const pnl = sv ? sv.pnl : 0;
      const pnlPct = sv ? sv.pnlPct : 0;
      dayShortCard = `
        <div class="p-3 rounded-xl bg-[var(--card)] border border-amber-500/50 text-xs flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="tone-warn font-bold">⚡ 當沖空單・均空 ${formatTwsePrice(dayShort.avgPrice)} <span class="text-[11px] font-normal text-[var(--muted-foreground)]">已計回補費</span></div>
            <div class="font-extrabold font-mono mt-0.5">${dayShort.shares.toLocaleString()} 股 <span class="${twColorClass(pnl)}">(${pnl >= 0 ? '+' : ''}${formatCurrency(pnl)}・${formatPct(pnlPct)})</span></div>
          </div>
          <button type="button" data-strip-action="cover-day-short" class="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)] shrink-0">全部回補</button>
        </div>`;
    }

    let borrowCard = `
      <div class="p-3 rounded-xl bg-[var(--card)] border border-[var(--border)] text-xs flex items-center justify-between gap-2">
        <div class="min-w-0">
          <div class="text-[var(--muted-foreground)]">🔻 借券留倉空單</div>
          <div class="font-semibold mt-0.5 text-[var(--muted-foreground)]">可空借券：${poolShares.toLocaleString()} 股</div>
        </div>
        <button type="button" data-strip-action="open-broker" class="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--secondary)] shrink-0">去借券</button>
      </div>`;
    if (borrowShort && borrowShort.shares > 0) {
      const bv = engine.getShortValuation(stId, 'borrow');
      const pnl = bv ? bv.pnl : 0;
      const pnlPct = bv ? bv.pnlPct : 0;
      borrowCard = `
        <div class="p-3 rounded-xl bg-[var(--card)] border border-amber-500/50 text-xs flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="tone-warn font-bold">🔻 借券空單・均空 ${formatTwsePrice(borrowShort.avgPrice)} <span class="text-[11px] font-normal text-[var(--muted-foreground)]">已計回補費</span></div>
            <div class="font-extrabold font-mono mt-0.5">${borrowShort.shares.toLocaleString()} 股 <span class="${twColorClass(pnl)}">(${pnl >= 0 ? '+' : ''}${formatCurrency(pnl)}・${formatPct(pnlPct)})</span></div>
          </div>
          <button type="button" data-strip-action="cover-borrow-short" class="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)] shrink-0">買回還券</button>
        </div>`;
    }

    strip.innerHTML = longCard + dayLongCard + dayShortCard + borrowCard;
  }

  function renderOrderBookAndFlash() {
    const s = engine.state;
    const stId = ui.selectedStockId;
    const lockInfo = engine.getLimitLockStatus(stId);
    const lockKey = `${stId}:${s.status}:${lockInfo.lock || ''}:${lockInfo.lots || 0}`;
    const obDirty = lastOrderBookMinute !== s.minuteIndex || lastOrderBookLockKey !== lockKey;
    if (obDirty) {
      cachedOrderBook = buildOrderBook(
        s.prices[stId],
        s.prevCloses[stId],
        s.todayVolume[stId] || 1000,
        lockInfo.lock,
        lockInfo.lots
      );
      lastOrderBookMinute = s.minuteIndex;
      lastOrderBookLockKey = lockKey;

      const obEl = $('orderbook-rows');
      if (obEl) {
        const prev = s.prevCloses[stId];
        const maxLots = Math.max(1, ...cachedOrderBook.bids.map((b) => b.lots), ...cachedOrderBook.asks.map((a) => a.lots));
        let lockHeaderHtml = '';
        if (lockInfo.lock === 'up_locked' && s.status !== 'premarket') {
          lockHeaderHtml = `<div class="mb-1.5 px-2.5 py-1.5 rounded-lg tw-limit-up text-xs font-bold text-center">🔒 漲停鎖死：買盤高掛 ${lockInfo.lots.toLocaleString()} 張・委賣掛零（暫鎖買進與回補）</div>`;
        } else if (lockInfo.lock === 'down_locked' && s.status !== 'premarket') {
          lockHeaderHtml = `<div class="mb-1.5 px-2.5 py-1.5 rounded-lg tw-limit-down text-xs font-bold text-center">🔒 跌停鎖死：賣盤高掛 ${lockInfo.lots.toLocaleString()} 張・委買掛零（暫鎖賣出與放空）</div>`;
        }
        let rowsHtml = '';
        for (let i = 0; i < 5; i++) {
          const b = cachedOrderBook.bids[i];
          const a = cachedOrderBook.asks[i];
          const bw = b ? Math.round((b.lots / maxLots) * 100) : 0;
          const aw = a ? Math.round((a.lots / maxLots) * 100) : 0;
          rowsHtml += `
          <div class="grid grid-cols-4 gap-1 py-0.5 text-xs font-mono tabular-nums items-center">
            <div class="relative text-right pr-1.5">
              <div class="absolute inset-y-0 right-0 tw-up-bar rounded-sm" style="width:${bw}%"></div>
              <span class="relative text-[var(--muted-foreground)]">${b ? b.lots.toLocaleString() : '-'}</span>
            </div>
            <div class="text-right pr-2 font-semibold ${b ? twColorClass(b.price - prev) : ''}">${b ? formatTwsePrice(b.price) : '-'}</div>
            <div class="text-left pl-2 font-semibold ${a ? twColorClass(a.price - prev) : ''}">${a ? formatTwsePrice(a.price) : '-'}</div>
            <div class="relative text-left pl-1.5">
              <div class="absolute inset-y-0 left-0 tw-down-bar rounded-sm" style="width:${aw}%"></div>
              <span class="relative text-[var(--muted-foreground)]">${a ? a.lots.toLocaleString() : '-'}</span>
            </div>
          </div>`;
        }
        obEl.innerHTML = lockHeaderHtml + rowsHtml;
      }
    }

    const flashEl = $('flash-ticker');
    if (flashEl) {
      const fHead = s.intradayFlashLog[0];
      const flashKey = `${s.intradayFlashLog.length}|${fHead ? `${fHead.clock}:${fHead.message}` : 'empty'}`;
      if (flashKey !== lastFlashLogKey) {
        lastFlashLogKey = flashKey;
        if (s.intradayFlashLog.length === 0) {
          flashEl.innerHTML = `<div class="text-xs text-[var(--muted-foreground)] py-1">盤中暫無重大異動快訊。</div>`;
        } else {
          flashEl.innerHTML = s.intradayFlashLog
            .slice(0, 6)
            .map(
              (f) => `
            <div class="text-xs py-1 border-b border-[var(--card-border)] last:border-0 flex gap-2">
              <span class="font-mono text-[var(--muted-foreground)] shrink-0">${escapeHtml(f.clock)}</span>
              <span class="${f.tone === 'up' ? 'tw-up' : f.tone === 'down' ? 'tw-down' : f.tone === 'warn' ? 'tone-warn font-medium' : 'text-[var(--foreground)]'}">${escapeHtml(f.message)}</span>
            </div>`
            )
            .join('');
        }
      }
    }
  }

  function getOrderSharesCount() {
    const raw = Math.max(0, Math.floor(Number(ui.orderQty) || 0));
    return ui.orderUnit === 'lot' ? raw * 1000 : raw;
  }

  function getCondSharesCount() {
    const raw = Math.max(0, Math.floor(Number(ui.condQty) || 0));
    return ui.condUnit === 'lot' ? raw * 1000 : raw;
  }

  function renderOrderTicket() {
    const s = engine.state;
    const stockCondCount = (s.conditionalOrders || []).filter((o) => o.stockId === ui.selectedStockId).length;
    const modeInstBtn = $('btn-ticket-mode-instant');
    const modeCondBtn = $('btn-ticket-mode-cond');
    if (modeInstBtn && modeCondBtn) {
      modeCondBtn.textContent = `🎯 條件單 (${stockCondCount})`;
      modeInstBtn.className =
        ui.ticketMode === 'instant'
          ? 'py-1.5 rounded-lg text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)] transition'
          : 'py-1.5 rounded-lg text-xs font-semibold text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition';
      modeCondBtn.className =
        ui.ticketMode === 'cond'
          ? 'py-1.5 rounded-lg text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)] transition'
          : 'py-1.5 rounded-lg text-xs font-semibold text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition';
    }

    const panelInst = $('ticket-panel-instant');
    const panelCond = $('ticket-panel-cond');
    if (panelInst && panelCond) {
      panelInst.classList.toggle('hidden', ui.ticketMode !== 'instant');
      panelCond.classList.toggle('hidden', ui.ticketMode !== 'cond');
    }

    const inactive = 'py-2 rounded-lg text-xs font-semibold bg-[var(--secondary)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition';
    $('btn-side-buy').className = ui.orderSide === 'buy' ? 'py-2 rounded-lg text-xs font-bold tw-limit-up transition' : inactive;
    $('btn-side-sell').className = ui.orderSide === 'sell' ? 'py-2 rounded-lg text-xs font-bold tw-limit-down transition' : inactive;
    const dayLongBtn = $('btn-side-day-long');
    if (dayLongBtn) {
      dayLongBtn.className = ui.orderSide === 'day_long' ? 'py-2 rounded-lg text-xs font-bold tw-limit-up transition' : inactive;
    }
    $('btn-side-day-short').className = ui.orderSide === 'day_short' ? 'py-2 rounded-lg text-xs font-bold tw-short-accent transition' : inactive;
    $('btn-side-borrow-short').className = ui.orderSide === 'borrow_short' ? 'py-2 rounded-lg text-xs font-bold tw-short-accent transition' : inactive;

    $('btn-unit-lot').className =
      ui.orderUnit === 'lot'
        ? 'px-2.5 py-1 min-h-[34px] sm:min-h-0 rounded-md text-xs font-semibold bg-[var(--primary)] text-[var(--primary-foreground)]'
        : 'px-2.5 py-1 min-h-[34px] sm:min-h-0 rounded-md text-xs font-medium bg-[var(--secondary)] text-[var(--muted-foreground)]';
    $('btn-unit-odd').className =
      ui.orderUnit === 'odd'
        ? 'px-2.5 py-1 min-h-[34px] sm:min-h-0 rounded-md text-xs font-semibold bg-[var(--primary)] text-[var(--primary-foreground)]'
        : 'px-2.5 py-1 min-h-[34px] sm:min-h-0 rounded-md text-xs font-medium bg-[var(--secondary)] text-[var(--muted-foreground)]';

    const qtyInput = $('order-qty-input');
    if (qtyInput && document.activeElement !== qtyInput) qtyInput.value = ui.orderQty;
    $('order-unit-suffix').textContent = ui.orderUnit === 'lot' ? '張 (×1,000股)' : '股 (零股)';

    renderOrderTicketPreviewOnly();
    renderConditionalPanel();
  }

  function renderConditionalPanelLiveOnly() {
    const s = engine.state;
    const stId = ui.selectedStockId;
    const stockCondCount = (s.conditionalOrders || []).filter((o) => o.stockId === stId).length;
    const modeCondBtn = $('btn-ticket-mode-cond');
    if (modeCondBtn) modeCondBtn.textContent = `🎯 條件單 (${stockCondCount})`;
    const hintEl = $('cond-cur-price-hint');
    if (hintEl) hintEl.textContent = `現價 ${formatTwsePrice(s.prices[stId])}`;
    if (ui.ticketMode === 'cond') {
      renderConditionalOrdersListOnly();
    }
  }

  function renderConditionalOrdersListOnly() {
    const s = engine.state;
    const stId = ui.selectedStockId;
    const allOrders = s.conditionalOrders || [];
    const list = allOrders.filter((o) => o.stockId === stId);

    const allCntEl = $('cond-all-count');
    if (allCntEl) allCntEl.textContent = `全市場共 ${allOrders.length} 筆`;

    const listEl = $('stock-cond-orders-list');
    if (!listEl) return;
    const condKey = `${stId}|${allOrders.length}|${list.map((o) => o.id).join(',')}`;
    if (condKey === lastCondListKey) return;
    lastCondListKey = condKey;

    if (list.length === 0) {
      listEl.innerHTML = `<div class="text-xs text-[var(--muted-foreground)] py-2 text-center bg-[var(--background)] rounded-xl border border-[var(--border)]">本標的目前沒有掛單中的條件單</div>`;
      return;
    }

    listEl.innerHTML = list
      .map((o) => {
        const isBuy = o.side === 'buy';
        const condTxt = o.condition === 'lte' ? '≤' : '≥';
        const qtyStr = o.qty >= 1000 && o.qty % 1000 === 0 ? `${o.qty / 1000}張` : `${o.qty.toLocaleString()}股`;
        return `
        <div class="px-2.5 py-2 rounded-xl bg-[var(--background)] border border-[var(--border)] flex items-center justify-between gap-2 text-xs">
          <div class="min-w-0">
            <div class="flex items-center gap-1.5 flex-wrap">
              <span class="px-1.5 py-0.5 rounded font-bold ${isBuy ? 'tw-up-bg' : 'tw-down-bg'}">${isBuy ? '自動買入' : '自動賣出'}</span>
              <span class="font-mono font-bold tabular-nums">${condTxt} ${formatTwsePrice(o.targetPrice)} 元</span>
              <span class="text-[var(--muted-foreground)] font-mono">${qtyStr}</span>
            </div>
          </div>
          <button type="button" data-cancel-cond="${escapeHtml(o.id)}" class="btn-cancel-cond px-2 py-1 rounded-lg bg-[var(--secondary)] text-xs font-semibold hover:text-[var(--error)] shrink-0">取消</button>
        </div>`;
      })
      .join('');
  }

  function renderConditionalPanel() {
    const s = engine.state;
    const stId = ui.selectedStockId;
    const inactive = 'py-2 rounded-lg text-xs font-semibold bg-[var(--secondary)] text-[var(--muted-foreground)] transition';
    const buyBtn = $('btn-cond-buy');
    const sellBtn = $('btn-cond-sell');
    if (buyBtn && sellBtn) {
      buyBtn.className = ui.condSide === 'buy' ? 'py-2 rounded-lg text-xs font-bold tw-limit-up transition' : inactive;
      sellBtn.className = ui.condSide === 'sell' ? 'py-2 rounded-lg text-xs font-bold tw-limit-down transition' : inactive;
    }
    const lteBtn = $('btn-cond-lte');
    const gteBtn = $('btn-cond-gte');
    if (lteBtn && gteBtn) {
      lteBtn.className =
        ui.condCondition === 'lte'
          ? 'py-1.5 rounded-lg text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)] transition'
          : 'py-1.5 rounded-lg text-xs font-medium bg-[var(--secondary)] text-[var(--muted-foreground)] transition';
      gteBtn.className =
        ui.condCondition === 'gte'
          ? 'py-1.5 rounded-lg text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)] transition'
          : 'py-1.5 rounded-lg text-xs font-medium bg-[var(--secondary)] text-[var(--muted-foreground)] transition';
    }
    const lotBtn = $('btn-cond-lot');
    const oddBtn = $('btn-cond-odd');
    if (lotBtn && oddBtn) {
      lotBtn.className =
        ui.condUnit === 'lot'
          ? 'px-2.5 py-1 min-h-[34px] sm:min-h-0 rounded-md text-xs font-semibold bg-[var(--primary)] text-[var(--primary-foreground)]'
          : 'px-2.5 py-1 min-h-[34px] sm:min-h-0 rounded-md text-xs font-medium bg-[var(--secondary)] text-[var(--muted-foreground)]';
      oddBtn.className =
        ui.condUnit === 'odd'
          ? 'px-2.5 py-1 min-h-[34px] sm:min-h-0 rounded-md text-xs font-semibold bg-[var(--primary)] text-[var(--primary-foreground)]'
          : 'px-2.5 py-1 min-h-[34px] sm:min-h-0 rounded-md text-xs font-medium bg-[var(--secondary)] text-[var(--muted-foreground)]';
    }

    const priceIn = $('cond-price-input');
    if (priceIn && document.activeElement !== priceIn) priceIn.value = ui.condPrice;
    const qtyIn = $('cond-qty-input');
    if (qtyIn && document.activeElement !== qtyIn) qtyIn.value = ui.condQty;
    const sufEl = $('cond-unit-suffix');
    if (sufEl) sufEl.textContent = ui.condUnit === 'lot' ? '張 (×1,000股)' : '股 (零股)';
    const hintEl = $('cond-cur-price-hint');
    if (hintEl) hintEl.textContent = `現價 ${formatTwsePrice(s.prices[stId])}`;

    const submitCondBtn = $('btn-submit-cond');
    if (submitCondBtn) {
      const sh = getCondSharesCount();
      const condSym = ui.condCondition === 'lte' ? '≤' : '≥';
      const pTxt = ui.condPrice ? `${ui.condPrice}元` : '--元';
      submitCondBtn.textContent = `🎯 設定條件單：${condSym} ${pTxt} 自動${ui.condSide === 'buy' ? '買入' : '賣出'} ${sh.toLocaleString()} 股`;
    }

    renderConditionalOrdersListOnly();
  }

  function renderOrderTicketPreviewOnly() {
    const s = engine.state;
    const st = TW_STOCKS_BASE.find((x) => x.id === ui.selectedStockId) || TW_STOCKS_BASE[0];
    const shares = getOrderSharesCount();
    const bannerEl = $('order-mode-banner');
    const previewEl = $('order-preview-box');
    const submitBtn = $('btn-submit-order');

    const availPool = s.borrowedPool[st.id] || 0;
    const availMargin = engine.getShortMarginAvailable();
    const availMarginStr = availMargin === Infinity ? '無上限' : formatCurrency(availMargin);
    const fmtTaxLabel = (r) => (r <= 0 ? '免交易稅' : `${(r * 100).toFixed(2).replace(/\.?0+$/, '')}%`);
    const spotTaxTxt = fmtTaxLabel(getAssetSellTaxRate(st, false));
    const dayTaxTxt = fmtTaxLabel(getAssetSellTaxRate(st, true));
    const held = s.holdings[st.id] ? s.holdings[st.id].shares : 0;

    const bannerKey = `${ui.orderSide}|${st.id}|${s.cash}|${s.debt > 0 ? 1 : 0}|${held}|${availPool}|${availMarginStr}`;
    if (bannerKey !== lastOrderBannerKey) {
      lastOrderBannerKey = bannerKey;
      if (ui.orderSide === 'buy') {
        const debtWarn = s.debt > 0 ? '⚠️ 目前有銀行借款，買進後該標的跌 ≥15% 將強制平倉' : `現股買進做多（賣出稅率 ${spotTaxTxt}）`;
        bannerEl.innerHTML = `<span>可用現金：<strong class="font-mono">${formatCurrency(s.cash)}</strong></span><span class="${s.debt > 0 ? 'tone-warn font-semibold' : 'text-[var(--muted-foreground)]'}">${debtWarn}</span>`;
      } else if (ui.orderSide === 'sell') {
        bannerEl.innerHTML = `<span>可賣股數：<strong class="font-mono">${held.toLocaleString()} 股</strong></span><span class="text-[var(--muted-foreground)]">平倉現股多單（交易稅 ${spotTaxTxt}）</span>`;
      } else if (ui.orderSide === 'day_long') {
        bannerEl.innerHTML = `<span>⚡ <strong>現股當沖做多</strong>（交易稅 ${dayTaxTxt}・13:30 前未沖將自動平倉）</span><span class="text-[var(--muted-foreground)] font-mono">當沖額度 ${availMarginStr}</span>`;
      } else if (ui.orderSide === 'day_short') {
        bannerEl.innerHTML = `<span>⚡ <strong>免借券</strong>直接當沖放空（交易稅 ${dayTaxTxt}・13:30 前未補將自動平倉）</span><span class="text-[var(--muted-foreground)] font-mono">可空額度 ${availMarginStr}</span>`;
      } else {
        bannerEl.innerHTML = `<span>🔻 留倉借券庫存：<strong class="font-mono">${availPool.toLocaleString()} 股</strong>（整張借券可跨日留倉）</span><button type="button" data-open-broker="1" class="px-2 py-0.5 rounded bg-[var(--primary)] text-[var(--primary-foreground)] font-bold">前往 NPC 券商借券</button>`;
      }
    }

    if (s.status === 'premarket') {
      previewEl.innerHTML = `<div class="text-xs text-[var(--muted-foreground)]">目前為 08:30 盤前時間，按下開盤即可即時進場交易（亦可先切至「🎯 條件單」預掛買賣單）。</div>`;
      submitBtn.textContent = '🚀 09:00 立即開盤';
      submitBtn.className = 'w-full py-3 rounded-xl text-sm font-bold bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 transition';
      submitBtn.disabled = false;
      return;
    }

    if (s.status !== 'trading') {
      previewEl.innerHTML = `<div class="text-xs text-[var(--muted-foreground)]">目前非盤中交易時段。</div>`;
      submitBtn.textContent = s.status === 'postmarket' ? '查看盤後快報 / 進入明日' : '已結束交易';
      submitBtn.className = 'w-full py-3 rounded-xl text-sm font-bold bg-[var(--secondary)] text-[var(--foreground)]';
      submitBtn.disabled = false;
      return;
    }

    if (ui.orderSide === 'buy') {
      const p = engine.calculateBuyPreview(st.id, shares);
      previewEl.innerHTML =
        p.subtotal !== undefined
          ? `<div class="flex justify-between text-xs"><span class="text-[var(--muted-foreground)]">股數 / 價金</span><span class="font-mono tabular-nums">${shares.toLocaleString()}股 / ${formatCurrency(p.subtotal)}</span></div>
             <div class="flex justify-between text-xs mt-1"><span class="text-[var(--muted-foreground)]">手續費 (0.1425%)</span><span class="font-mono tabular-nums">${formatCurrency(p.fee)}</span></div>
             <div class="flex justify-between text-xs font-bold mt-1.5 pt-1.5 border-t border-[var(--card-border)]"><span>預估實付總額</span><span class="font-mono tabular-nums ${p.valid ? '' : 'text-[var(--error)]'}">${formatCurrency(p.total)}</span></div>
             ${!p.valid ? `<div class="text-xs text-[var(--error)] mt-1">${escapeHtml(p.reason)}</div>` : ''}`
          : `<div class="text-xs ${p.locked ? 'text-[var(--error)] font-bold' : 'text-[var(--muted-foreground)]'}">${escapeHtml(p.reason)}</div>`;
      submitBtn.textContent = p.locked ? '🔒 漲停鎖死・暫停買進' : `買進 ${st.name} ${shares.toLocaleString()} 股`;
      submitBtn.className = p.valid
        ? 'w-full py-3 rounded-xl text-sm font-bold tw-limit-up hover:opacity-90 transition'
        : 'w-full py-3 rounded-xl text-sm font-bold bg-[var(--secondary)] text-[var(--muted-foreground)] cursor-not-allowed';
      submitBtn.disabled = !p.valid;
    } else if (ui.orderSide === 'sell') {
      const p = engine.calculateSellPreview(st.id, shares);
      previewEl.innerHTML = p.valid
        ? `<div class="flex justify-between text-xs"><span class="text-[var(--muted-foreground)]">股數 / 價金</span><span class="font-mono tabular-nums">${shares.toLocaleString()}股 / ${formatCurrency(p.subtotal)}</span></div>
           <div class="flex justify-between text-xs mt-1"><span class="text-[var(--muted-foreground)]">手續費 + 交易稅 (${fmtTaxLabel(p.taxRate)})</span><span class="font-mono tabular-nums">${formatCurrency(p.fee + p.tax)}</span></div>
           <div class="flex justify-between text-xs font-bold mt-1.5 pt-1.5 border-t border-[var(--card-border)]"><span>預估實收 / 預估損益</span><span class="font-mono tabular-nums">${formatCurrency(p.netProceeds)} (<span class="${twColorClass(p.estPnL)}">${p.estPnL >= 0 ? '+' : ''}${formatCurrency(p.estPnL)}</span>)</span></div>`
        : `<div class="text-xs ${p.locked ? 'text-[var(--error)] font-bold' : 'text-[var(--muted-foreground)]'}">${escapeHtml(p.reason)}</div>`;
      submitBtn.textContent = p.locked ? '🔒 跌停鎖死・暫停賣出' : `賣出 ${st.name} ${shares.toLocaleString()} 股`;
      submitBtn.className = p.valid
        ? 'w-full py-3 rounded-xl text-sm font-bold tw-limit-down hover:opacity-90 transition'
        : 'w-full py-3 rounded-xl text-sm font-bold bg-[var(--secondary)] text-[var(--muted-foreground)] cursor-not-allowed';
      submitBtn.disabled = !p.valid;
    } else if (ui.orderSide === 'day_long') {
      const p = engine.calculateDayLongPreview(st.id, shares);
      previewEl.innerHTML =
        p.subtotal !== undefined
          ? `<div class="flex justify-between text-xs"><span class="text-[var(--muted-foreground)]">當沖做多股數 / 名目市值</span><span class="font-mono tabular-nums">${shares.toLocaleString()}股 / ${formatCurrency(p.subtotal)}</span></div>
             <div class="flex justify-between text-xs mt-1"><span class="text-[var(--muted-foreground)]">買費 + 賣費 + 平倉稅 (${fmtTaxLabel(p.taxRate)})</span><span class="font-mono tabular-nums">≈ ${formatCurrency(p.estRoundTripCost)}</span></div>
             <div class="flex justify-between text-xs font-bold mt-1.5 pt-1.5 border-t border-[var(--card-border)]"><span>鎖定當沖多單成本（含買費）</span><span class="font-mono tabular-nums">${formatCurrency(p.costLocked)}</span></div>
             ${!p.valid ? `<div class="text-xs text-[var(--error)] mt-1">${escapeHtml(p.reason)}</div>` : ''}`
          : `<div class="text-xs ${p.locked ? 'text-[var(--error)] font-bold' : 'text-[var(--muted-foreground)]'}">${escapeHtml(p.reason)}</div>`;
      submitBtn.textContent = p.locked ? '🔒 漲停鎖死・暫停買進' : `⚡ 當沖做多 ${st.name} ${shares.toLocaleString()} 股`;
      submitBtn.className = p.valid
        ? 'w-full py-3 rounded-xl text-sm font-bold tw-limit-up hover:opacity-90 transition'
        : 'w-full py-3 rounded-xl text-sm font-bold bg-[var(--secondary)] text-[var(--muted-foreground)] cursor-not-allowed';
      submitBtn.disabled = !p.valid;
    } else {
      const mode = ui.orderSide === 'day_short' ? 'day' : 'borrow';
      const p = engine.calculateShortPreview(st.id, shares, mode);
      previewEl.innerHTML =
        p.subtotal !== undefined
          ? `<div class="flex justify-between text-xs"><span class="text-[var(--muted-foreground)]">放空股數 / 名目市值</span><span class="font-mono tabular-nums">${shares.toLocaleString()}股 / ${formatCurrency(p.subtotal)}</span></div>
             <div class="flex justify-between text-xs mt-1"><span class="text-[var(--muted-foreground)]">賣費 + 交易稅 (${fmtTaxLabel(p.taxRate)}) + 回補費</span><span class="font-mono tabular-nums">≈ ${formatCurrency(p.estRoundTripCost)}</span></div>
             <div class="flex justify-between text-xs font-bold mt-1.5 pt-1.5 border-t border-[var(--card-border)]"><span>圈存空單擔保款（已扣賣費與稅）</span><span class="font-mono tabular-nums">${formatCurrency(p.lockedProceeds)}</span></div>
             ${!p.valid ? `<div class="text-xs text-[var(--error)] mt-1">${escapeHtml(p.reason)}</div>` : ''}`
          : `<div class="text-xs ${p.locked ? 'text-[var(--error)] font-bold' : 'text-[var(--muted-foreground)]'}">${escapeHtml(p.reason)}</div>`;
      submitBtn.textContent = p.locked
        ? '🔒 跌停鎖死・暫停放空'
        : mode === 'day'
        ? `⚡ 當沖放空 ${st.name} ${shares.toLocaleString()} 股`
        : `🔻 借券放空 ${st.name} ${shares.toLocaleString()} 股`;
      submitBtn.className = p.valid
        ? 'w-full py-3 rounded-xl text-sm font-bold tw-short-accent hover:opacity-90 transition'
        : 'w-full py-3 rounded-xl text-sm font-bold bg-[var(--secondary)] text-[var(--muted-foreground)] cursor-not-allowed';
      submitBtn.disabled = !p.valid;
    }
  }

  // ---------------- 各種彈窗內容渲染 ----------------

  let lastRenderedModal = null;

  function renderModals() {
    const backdrop = $('modal-backdrop');
    const content = $('modal-container');
    if (!backdrop || !content) return;

    const wasModalOpen = !backdrop.classList.contains('hidden');
    const sameModal = Boolean(ui.activeModal && ui.activeModal === lastRenderedModal);
    const prevScrollEl = sameModal ? content.querySelector('[data-modal-scroll]') || content.firstElementChild : null;
    const prevScrollTop = prevScrollEl ? prevScrollEl.scrollTop : 0;

    if (ui.activeModal !== 'police') {
      if (ui.policeAnimator) {
        ui.policeAnimator.stop();
        ui.policeAnimator = null;
      }
      if (ui.policeTimer) {
        clearTimeout(ui.policeTimer);
        ui.policeTimer = null;
      }
    }

    if (!ui.activeModal) {
      lastRenderedModal = null;
      backdrop.classList.add('hidden');
      content.innerHTML = '';
      document.body.style.overflow = '';
      if (wasModalOpen) {
        syncLandingBgAnimation();
        if (ui.screen === 'game' && engine.state) {
          redrawActiveCharts();
        }
        syncMainLoop();
      }
      return;
    }

    lastRenderedModal = ui.activeModal;
    backdrop.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    syncLandingBgAnimation();
    syncMainLoop();

    if (ui.activeModal === 'confirm_reset') renderConfirmResetModal(content);
    else if (ui.activeModal === 'landing_menu') renderLandingMenuModal(content);
    else if (ui.activeModal === 'friends') renderFriendsModal(content);
    else if (ui.activeModal === 'guide') renderGuideModal(content);
    else if (ui.activeModal === 'paper') renderMorningPaperModal(content);
    else if (ui.activeModal === 'debrief') renderDebriefModal(content);
    else if (ui.activeModal === 'rumors') {
      engine.markRumorsRead();
      if (ui.screen === 'game' && ui.gameView === 'market') renderTopBar();
      renderRumorsModal(content);
    } else if (ui.activeModal === 'broker') renderBrokerModal(content);
    else if (ui.activeModal === 'bank') renderBankModal(content);
    else if (ui.activeModal === 'realestate') renderRealEstateModal(content);
    else if (ui.activeModal === 'police') renderPoliceModal(content);
    else if (ui.activeModal === 'annual') renderAnnualModal(content);
    else if (ui.activeModal === 'bankrupt') renderBankruptModal(content);
    else if (ui.activeModal === 'share_code') renderShareCodeModal(content);
    else if (ui.activeModal === 'import_friend') renderImportFriendModal(content);

    if (sameModal && prevScrollTop > 0) {
      const nextScrollEl = content.querySelector('[data-modal-scroll]') || content.firstElementChild;
      if (nextScrollEl) nextScrollEl.scrollTop = prevScrollTop;
    }
  }

  // 進遊戲後、第一天開盤前的規則與盤面說明（五大獨立醒目區塊；韭留美模式與一般模式文案一致，僅於借錢／借券額度處標示不再設限）
  function renderGuideModal(container) {
    const isStart = engine.state.totalDaysElapsed === 0 && engine.state.status === 'premarket';
    const isLeek = engine.state.gameMode === 'leek';
    const creditRuleHtml = isLeek
      ? `可向 NPC 銀行融資借款與向 NPC 券商借券放空，<strong>本模式借錢、借券皆不再設限</strong>（銀行季利率常態 3%，並有隨機升降息事件同步反映到市場；<strong>借款買進之標的跌 ≥15% 將強制平倉</strong>）；亦可進行<strong>當沖做多／放空</strong>（免借券、13:30 自動平倉）與<strong>借券放空</strong>留倉過夜。`
      : `可向 NPC 銀行融資借款（<strong>常態額度為總淨資產 5 倍</strong>、季利率 3%），期間將隨機出現<strong>額度放寬至 10 倍／降息</strong>或<strong>收緊至 2 倍／升息</strong>等事件，<strong>利率變動亦會同步反映到股市、美債與房市</strong>；NPC 券商亦會隨機放寬或收緊借券條件。<strong>借款買進之標的跌 ≥15% 將強制平倉</strong>；亦可進行<strong>當沖做多／放空</strong>（免借券、13:30 自動平倉）與<strong>借券放空</strong>留倉過夜。`;

    container.innerHTML = `
      <div data-modal-scroll class="bg-[var(--card)] border border-[var(--border)] rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4">
        <div class="border-b border-[var(--border)] pb-3.5 flex items-center justify-between gap-2">
          <div>
            <div class="text-xs font-semibold text-[var(--muted-foreground)] tracking-wide">開市前必讀指南${isLeek ? '・🥬 韭留美模式' : ''}</div>
            <h2 class="text-xl sm:text-2xl font-black mt-0.5">📋 《少年股神》遊戲介紹</h2>
          </div>
          ${!isStart ? `<button id="btn-guide-close" class="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-[var(--secondary)] hover:opacity-85">關閉</button>` : ''}
        </div>

        <!-- 區塊 1：交易時間 -->
        <section class="p-4 sm:p-5 rounded-2xl bg-[var(--background)] border-2 border-sky-500/45 space-y-2.5">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <h3 class="text-base sm:text-lg font-black tone-info flex items-center gap-2">
              <span class="text-xl">⏱️</span>
              <span>一、交易時間與週期</span>
            </h3>
            <span class="px-2.5 py-1 rounded-full text-xs font-bold border tone-badge-info">可調 1x / 3x / 10x 倍速</span>
          </div>
          <div class="grid grid-cols-3 gap-2 text-center">
            <div class="p-2.5 rounded-xl bg-[var(--card)] border border-[var(--border)]">
              <div class="text-base sm:text-lg font-black font-mono tone-info">5 分鐘</div>
              <div class="text-xs text-[var(--muted-foreground)] mt-0.5 whitespace-nowrap">每日交易</div>
            </div>
            <div class="p-2.5 rounded-xl bg-[var(--card)] border border-[var(--border)]">
              <div class="text-base sm:text-lg font-black font-mono tone-info">20 天</div>
              <div class="text-xs text-[var(--muted-foreground)] mt-0.5 whitespace-nowrap">為一個月</div>
            </div>
            <div class="p-2.5 rounded-xl bg-[var(--card)] border border-[var(--border)]">
              <div class="text-base sm:text-lg font-black font-mono tone-info">3 個月</div>
              <div class="text-xs text-[var(--muted-foreground)] mt-0.5 whitespace-nowrap">為一季</div>
            </div>
          </div>
          <p class="text-xs sm:text-sm text-[var(--muted-foreground)] leading-relaxed">
            每日模擬台股 09:00–13:30，限時 <strong class="text-[var(--foreground)]">5 分鐘</strong>（大盤頁與個股頁皆可隨時暫停或調整時間倍率）；每 <strong class="text-[var(--foreground)]">20 天為一個月</strong>、每 <strong class="text-[var(--foreground)]">3 個月為一季</strong>，滿一年（4 季）結算成績後可繼續挑戰下一年。
          </p>
        </section>

        <!-- 區塊 2：財經早報（獨立介紹） -->
        <section class="p-4 sm:p-5 rounded-2xl bg-[var(--background)] border-2 border-amber-500/45 space-y-2">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <h3 class="text-base sm:text-lg font-black tone-warn flex items-center gap-2">
              <span class="text-xl">📰</span>
              <span>二、財經早報</span>
            </h3>
            <span class="px-2.5 py-1 rounded-full text-xs font-bold border tone-badge-warn">每日 08:30 盤前發行</span>
          </div>
          <p class="text-xs sm:text-sm text-[var(--muted-foreground)] leading-relaxed">
            每天開盤前都會收到當日財經早報。早報所載內容<strong class="text-[var(--foreground)]">本身不會造假</strong>，但可能會<strong class="tone-warn">隱瞞關鍵資訊</strong>（例如隔日沖分點出貨、毛利雜音或暗中低接買盤），因此<strong class="text-[var(--foreground)]">股市並不一定會照著早報明面上的方向走</strong>，請務必搭配籌碼與即時走勢自行判讀。
          </p>
        </section>

        <!-- 區塊 3：小道消息（與早報完全分開獨立介紹） -->
        <section class="p-4 sm:p-5 rounded-2xl bg-[var(--background)] border-2 border-violet-500/45 space-y-2.5">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <h3 class="text-base sm:text-lg font-black tone-purple flex items-center gap-2">
              <span class="text-xl">🤫</span>
              <span>三、小道消息</span>
            </h3>
            <div class="flex items-center gap-1.5">
              <span class="px-2.5 py-1 rounded-full text-xs font-extrabold tw-up-bg">80% 為真</span>
              <span class="px-2.5 py-1 rounded-full text-xs font-extrabold tw-down-bg">20% 為假</span>
            </div>
          </div>
          <p class="text-xs sm:text-sm text-[var(--muted-foreground)] leading-relaxed">
            與每日早報完全分開運作！你在<strong class="text-[var(--foreground)]">每個月與每一季</strong>都會收到針對「下個月」與「下一季」市場脈動的私密線報——其中 <strong class="tw-up">80% 是真的</strong>、<strong class="tw-down">20% 是假的</strong>，善用真偽比例與盤面走勢交叉驗證，才能精準抓到波段行情。
          </p>
        </section>

        <!-- 區塊 4：房地產、黃金、美債與指數 ETF（多元資產配置） -->
        <section class="p-4 sm:p-5 rounded-2xl bg-[var(--background)] border-2 border-rose-500/45 space-y-2.5">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <h3 class="text-base sm:text-lg font-black tone-danger flex items-center gap-2">
              <span class="text-xl">🏠</span>
              <span>四、房地產、黃金、美債與指數 ETF</span>
            </h3>
            <span class="px-2.5 py-1 rounded-full text-xs font-bold border tone-badge-danger">多元避險・跨資產配置</span>
          </div>
          <div class="space-y-2 text-xs sm:text-sm text-[var(--muted-foreground)] leading-relaxed">
            <div class="p-3 rounded-xl bg-[var(--card)] border border-[var(--border)]">
              <strong class="text-[var(--foreground)]">🏠 房地產（獨立 NPC 富邸地產）：</strong>
              提供<strong class="text-[var(--foreground)]">成屋</strong>（每月自動收取租金現金流）與<strong class="text-[var(--foreground)]">預售屋</strong>（20% 自備款即享 5 倍全額追償槓桿，若房價重挫逾 20% 須補繳差額或轉為銀行借款，可於完工前換約轉售或到期交屋結算）；房價走勢除連動利率政策外，亦獨立參考<strong class="text-[var(--foreground)]">全台房價指數與房市事件</strong>（如科技設廠、青年房貸、央行打房信用管制等）。
            </div>
            <div class="p-3 rounded-xl bg-[var(--card)] border border-[var(--border)]">
              <strong class="text-[var(--foreground)]">🥇 黃金、💵 美債 ＆ 📊 指數型 ETF：</strong>
              除了 12 檔產業代表股外，亦可直接交易<strong class="text-[var(--foreground)]">寶島權值 ETF（0058）</strong>、<strong class="text-[var(--foreground)]">國際黃金現貨（AU99）</strong>與<strong class="text-[var(--foreground)]">美國 20 年公債（US20）</strong>。其中指數 ETF 貼近大盤、黃金具股災避險特性、美債對升降息高度敏感；ETF 與黃金交易稅僅 0.1%，美債免交易稅。
            </div>
          </div>
        </section>

        <!-- 區塊 5：核心玩法與生存規則 -->
        <section class="p-4 sm:p-5 rounded-2xl bg-[var(--background)] border-2 border-emerald-500/45 space-y-3">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <h3 class="text-base sm:text-lg font-black tone-success flex items-center gap-2">
              <span class="text-xl">🎮</span>
              <span>五、遊戲玩法與生存規則</span>
            </h3>
            <span class="px-2.5 py-1 rounded-full text-xs font-bold border tone-badge-success">起始資金 $100 萬</span>
          </div>

          <div class="space-y-2 text-xs sm:text-sm text-[var(--muted-foreground)] leading-relaxed">
            <div class="p-3 rounded-xl bg-[var(--card)] border border-[var(--border)]">
              <strong class="text-[var(--foreground)]">📈 現股買賣、±10% 漲跌停鎖單 ＆ 自動條件單：</strong>
              可自由買賣全部上市標的並設定到價自動買賣條件單；每日設 <strong class="text-[var(--foreground)]">±10% 漲跌停限制</strong>，依買賣力道有機會觸發<strong class="text-[var(--foreground)]">漲停鎖死（暫鎖買進）或跌停鎖死（暫鎖賣出）</strong>直到大單敲開。主畫面預設為<strong>折線圖</strong>，想切回列表隨時可切，點進個股頁後往右滑動返回。
            </div>
            <div class="p-3 rounded-xl bg-[var(--card)] border border-[var(--border)]">
              <strong class="text-[var(--foreground)]">⚡ 融資、融券與當沖：</strong>
              ${creditRuleHtml}
              <div class="text-xs tone-info font-medium mt-1">※ 尚未賣出或未達強制平倉前的階段性浮虧不會強制破產；僅於實際平倉、強平或扣息後已實現淨資產歸零或為負數才破產。</div>
            </div>
            <div class="p-3 rounded-xl bg-[var(--card)] border border-amber-500/35">
              <strong class="text-[var(--foreground)]">👮 老實工作賺錢（當警察）：</strong>
              不想在股海衝浪也能去當警察領薪水（月薪 7 萬／日薪 3,500），但<strong class="text-[var(--foreground)]">選擇工作後該天會直接跳過、無法進行交易</strong>。
              <div class="mt-1.5 inline-block px-2.5 py-1 rounded-lg border tone-badge-warn text-xs font-bold">
                💬 備註：老實賺錢很枯燥吧
              </div>
            </div>
          </div>
        </section>

        <button id="btn-guide-ok" class="w-full py-3.5 rounded-xl text-sm sm:text-base font-extrabold bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 transition">
          ${isStart ? '明白了！領取第 1 天盤前財經早報 📰' : '關閉返回遊戲'}
        </button>
      </div>`;

    const closeAction = () => {
      ui.activeModal = isStart ? 'paper' : null;
      renderModals();
    };
    $('btn-guide-ok').addEventListener('click', closeAction);
    const xBtn = $('btn-guide-close');
    if (xBtn) xBtn.addEventListener('click', closeAction);
  }

  // 盤前財經早報（純粹呈現真實早報版面）
  function renderMorningPaperModal(container) {
    const s = engine.state;
    const p = s.morningPaper;
    if (!p || !p.macro || !p.chipDigest) {
      ui.activeModal = null;
      renderModals();
      return;
    }
    const isPre = s.status === 'premarket';

    container.innerHTML = `
      <div data-modal-scroll class="bg-[var(--card)] border border-[var(--border)] rounded-2xl max-w-2xl w-full max-h-[88vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4">
        <div class="border-b-2 border-[var(--foreground)] pb-3 flex items-end justify-between gap-3">
          <div>
            <div class="text-xs font-mono text-[var(--muted-foreground)]">${escapeHtml(p.dateLabel)}・08:30 盤前版</div>
            <h2 class="text-xl sm:text-2xl font-black tracking-tight mt-0.5">📰 ${escapeHtml(p.source)}</h2>
          </div>
          <div class="text-right text-xs shrink-0 whitespace-nowrap">
            <div class="text-[var(--muted-foreground)]">昨日加權收盤</div>
            <div class="font-mono font-bold text-sm tabular-nums">${(Number(p.taiexPrev) || 0).toLocaleString('zh-TW', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</div>
          </div>
        </div>

        <div class="p-4 rounded-xl bg-[var(--background)] border border-[var(--border)] space-y-1.5">
          <span class="inline-block px-2 py-0.5 rounded text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)]">頭版大盤焦點</span>
          <h3 class="text-base font-extrabold leading-snug">${escapeHtml(p.macro.headline)}</h3>
          <p class="text-xs text-[var(--muted-foreground)] leading-relaxed">${escapeHtml(p.macro.body)}</p>
        </div>

        <div class="space-y-2.5">
          <div class="text-xs font-bold text-[var(--muted-foreground)]">焦點個股動態</div>
          ${(p.stockBriefs || [])
            .map(
              (b) => `
            <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
              <div class="flex items-center justify-between gap-2 mb-1">
                <span class="text-xs font-bold">${escapeHtml(b.headline)}</span>
                <span class="text-xs px-2 py-0.5 rounded bg-[var(--secondary)] text-[var(--muted-foreground)] shrink-0">${escapeHtml(b.tag)}</span>
              </div>
              <p class="text-xs text-[var(--muted-foreground)] leading-relaxed">${escapeHtml(b.body)}</p>
            </div>`
            )
            .join('')}
        </div>

        <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs space-y-1.5">
          <div class="font-bold">📊 昨日盤後公開籌碼摘要</div>
          <div class="flex flex-wrap gap-x-4 gap-y-1">
            <span>外資買超居冠：<strong>${escapeHtml(p.chipDigest.topForeignBuy && p.chipDigest.topForeignBuy.name)}</strong> (<span class="tw-up font-mono">+${(Number(p.chipDigest.topForeignBuy && p.chipDigest.topForeignBuy.net) || 0).toLocaleString()}張</span>)</span>
            <span>外資賣超居冠：<strong>${escapeHtml(p.chipDigest.topForeignSell && p.chipDigest.topForeignSell.name)}</strong> (<span class="tw-down font-mono">${(Number(p.chipDigest.topForeignSell && p.chipDigest.topForeignSell.net) || 0).toLocaleString()}張</span>)</span>
          </div>
          ${
            Array.isArray(p.chipDigest.overnightAlerts) && p.chipDigest.overnightAlerts.length > 0
              ? `<div class="tone-warn font-medium">券商分點短線活絡：${escapeHtml(p.chipDigest.overnightAlerts.join('、'))}</div>`
              : `<div class="text-[var(--muted-foreground)]">昨日各權值股分點進出維持常態。</div>`
          }
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
          ${
            isPre
              ? `<div class="flex flex-wrap gap-1.5">
                  <button id="btn-paper-rumors" class="px-2.5 py-2 rounded-xl text-xs font-semibold bg-[var(--secondary)]">🤫 小道消息 ${s.unreadRumors > 0 ? `(${s.unreadRumors})` : ''}</button>
                  <button id="btn-paper-broker" class="px-2.5 py-2 rounded-xl text-xs font-semibold bg-[var(--secondary)]">📊 券商借券</button>
                  <button id="btn-paper-bank" class="px-2.5 py-2 rounded-xl text-xs font-semibold bg-[var(--secondary)]">🏦 銀行</button>
                  <button id="btn-paper-realestate" class="px-2.5 py-2 rounded-xl text-xs font-semibold bg-[var(--secondary)]">🏠 房地產</button>
                  <button id="btn-paper-police" class="px-2.5 py-2 rounded-xl text-xs font-semibold bg-[var(--secondary)]">👮 當警察</button>
                </div>
                <button id="btn-paper-open" class="px-5 py-2.5 rounded-xl text-sm font-bold bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 transition">🚀 09:00 正式開盤！</button>`
              : `<span class="text-xs text-[var(--muted-foreground)]">盤中可隨時回顧今日早報</span>
                 <button id="btn-modal-close" class="px-4 py-2 rounded-xl text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)]">關閉返回看盤</button>`
          }
        </div>
      </div>`;

    if (isPre) {
      $('btn-paper-open').addEventListener('click', handleStartTradingDay);
      $('btn-paper-rumors').addEventListener('click', () => {
        ui.activeModal = 'rumors';
        renderModals();
      });
      $('btn-paper-broker').addEventListener('click', () => {
        ui.activeModal = 'broker';
        renderModals();
      });
      $('btn-paper-bank').addEventListener('click', () => {
        ui.activeModal = 'bank';
        renderModals();
      });
      $('btn-paper-realestate').addEventListener('click', () => {
        ui.activeModal = 'realestate';
        renderModals();
      });
      $('btn-paper-police').addEventListener('click', () => {
        ui.activeModal = 'police';
        renderModals();
      });
    } else {
      $('btn-modal-close').addEventListener('click', () => {
        ui.activeModal = null;
        renderModals();
      });
    }
  }

  // 盤後新聞快報（純粹客觀新聞報導）
  function renderDebriefModal(container) {
    const d = engine.state.lastDayDebrief;
    if (!d) {
      ui.activeModal = null;
      renderModals();
      return;
    }
    const ratePctStr = `${(engine.getCurrentLoanRate() * 100).toFixed(1).replace(/\.0$/, '')}%`;

    container.innerHTML = `
      <div data-modal-scroll class="bg-[var(--card)] border border-[var(--border)] rounded-2xl max-w-2xl w-full max-h-[88vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4">
        <div class="border-b-2 border-[var(--foreground)] pb-3 flex items-end justify-between gap-3">
          <div>
            <div class="text-xs font-mono text-[var(--muted-foreground)]">${escapeHtml(d.dateLabel)}・13:30 盤後版</div>
            <h2 class="text-lg sm:text-xl font-black mt-0.5">📰 ${escapeHtml(d.source || '台灣財經晚報')}・盤後快報</h2>
          </div>
          <div class="text-right">
            <div class="text-xs text-[var(--muted-foreground)]">加權收盤</div>
            <div class="font-mono font-bold text-sm tabular-nums ${twColorClass(d.taiexChangePct)}">${(Number(d.taiexClose) || 0).toLocaleString('zh-TW', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} (${formatPct(d.taiexChangePct)})</div>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">收盤總淨資產</div>
            <div class="text-base font-bold font-mono tabular-nums mt-0.5">${formatCurrency(d.netAssets)}</div>
          </div>
          <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">今日強勢代表</div>
            <div class="font-bold mt-0.5">${escapeHtml(d.topGainer && d.topGainer.stock && d.topGainer.stock.name)} <span class="tw-up font-mono">${formatPct((d.topGainer ? d.topGainer.ret : 0) * 100)}</span></div>
          </div>
          <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">今日弱勢代表</div>
            <div class="font-bold mt-0.5">${escapeHtml(d.topLoser && d.topLoser.stock && d.topLoser.stock.name)} <span class="tw-down font-mono">${formatPct((d.topLoser ? d.topLoser.ret : 0) * 100)}</span></div>
          </div>
        </div>

        ${
          d.policyEvents && d.policyEvents.length > 0
            ? `<div class="p-3 rounded-xl border tone-panel-info text-xs space-y-1 font-semibold">
                <div class="font-extrabold">📢 銀行／券商／房市政策快訊</div>
                ${d.policyEvents.map((txt) => `<div>• ${escapeHtml(txt)}</div>`).join('')}
              </div>`
            : ''
        }

        ${
          d.rentEarned > 0
            ? `<div class="px-3 py-2.5 rounded-xl border tone-panel-success text-xs font-semibold">
                🏠 月底房租入帳：名下成屋本月共收租 <strong>+${formatCurrency(d.rentEarned)}</strong>！
              </div>`
            : ''
        }

        ${
          d.presaleSettled && d.presaleSettled.length > 0
            ? `<div class="p-3 rounded-xl border tone-panel-info text-xs space-y-1">
                <div class="font-bold">🏗️ 預售屋完工交屋結算通知</div>
                ${d.presaleSettled
                  .map(
                    (ps) =>
                      `<div>• ${escapeHtml(ps.name)} ${
                        ps.netValue < 0
                          ? `交屋須補繳差額 <strong class="font-mono text-[var(--error)]">${formatCurrency(Math.abs(ps.netValue))}</strong>`
                          : `交屋實收 <strong class="font-mono">${formatCurrency(ps.netValue)}</strong>`
                      }（損益 <span class="font-mono font-bold ${twColorClass(ps.realized)}">${ps.realized >= 0 ? '+' : ''}${formatCurrency(ps.realized)}</span>）</div>`
                  )
                  .join('')}
              </div>`
            : ''
        }

        ${
          d.forcedLiquidations && d.forcedLiquidations.length > 0
            ? `<div class="p-3 rounded-xl border tone-panel-danger text-xs space-y-1">
                <div class="font-bold">🚨 盤中借款持股強制平倉紀錄（跌幅 ≥ 15%）</div>
                ${d.forcedLiquidations
                  .map(
                    (f) =>
                      `<div>• ${escapeHtml(f.name)} (${escapeHtml(f.code)}) 跌 -${escapeHtml(f.dropPct)}%，強平 ${f.qty.toLocaleString()}股 @ ${formatTwsePrice(f.price)}，優先清償借款 ${formatCurrency(f.repaid)}（實現損益 <span class="font-mono font-bold ${twColorClass(f.realized)}">${f.realized >= 0 ? '+' : ''}${formatCurrency(f.realized)}</span>）</div>`
                  )
                  .join('')}
              </div>`
            : ''
        }

        ${
          d.autoClosedDayLongs && d.autoClosedDayLongs.length > 0
            ? `<div class="p-3 rounded-xl border tone-panel-warn text-xs space-y-1">
                <div class="font-bold">⚡ 13:30 現股當沖多單自動沖銷通知</div>
                ${d.autoClosedDayLongs
                  .map(
                    (c) =>
                      `<div>• ${escapeHtml(c.name)} (${escapeHtml(c.code)}) ${c.qty.toLocaleString()}股 @ ${formatTwsePrice(c.price)}，結算損益 <span class="font-mono font-bold ${twColorClass(c.realized)}">${c.realized >= 0 ? '+' : ''}${formatCurrency(c.realized)}</span>（含收盤平倉費 ${formatCurrency(c.forcePenalty)}）</div>`
                  )
                  .join('')}
              </div>`
            : ''
        }

        ${
          d.autoCoveredDayShorts && d.autoCoveredDayShorts.length > 0
            ? `<div class="p-3 rounded-xl border tone-panel-warn text-xs space-y-1">
                <div class="font-bold">⚡ 13:30 現股當沖空單自動回補通知</div>
                ${d.autoCoveredDayShorts
                  .map(
                    (c) =>
                      `<div>• ${escapeHtml(c.name)} (${escapeHtml(c.code)}) ${c.qty.toLocaleString()}股 @ ${formatTwsePrice(c.price)}，結算損益 <span class="font-mono font-bold ${twColorClass(c.realized)}">${c.realized >= 0 ? '+' : ''}${formatCurrency(c.realized)}</span>（含標借費 ${formatCurrency(c.forcePenalty)}）</div>`
                  )
                  .join('')}
              </div>`
            : ''
        }

        ${
          d.dailyBorrowFeeCharged > 0
            ? `<div class="px-3 py-2 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--muted-foreground)]">
                📊 大發證券盤後扣款：今日留倉借券費 <strong>${formatCurrency(d.dailyBorrowFeeCharged)}</strong>
              </div>`
            : ''
        }

        ${
          d.quarterInterestCharged > 0
            ? `<div class="p-3 rounded-xl border tone-panel-warn text-xs font-semibold">
                🏦 季底結息通知：富貴商銀已扣除本季 ${ratePctStr} 借款利息 <strong>${formatCurrency(d.quarterInterestCharged)}</strong>（目前負債 ${formatCurrency(engine.state.debt)}）
              </div>`
            : ''
        }

        ${
          d.newRumors && d.newRumors.length > 0
            ? `<div class="p-3.5 rounded-xl bg-[var(--background)] border-2 border-[var(--primary)] space-y-2">
                <div class="text-xs font-extrabold">🤫 收到最新月／季小道消息</div>
                ${d.newRumors
                  .map(
                    (r) => `
                  <div class="text-xs leading-relaxed p-2.5 rounded-lg bg-[var(--card)] border border-[var(--border)]">
                    <div class="font-bold mb-0.5">${escapeHtml(r.scopeLabel)}・來源：${escapeHtml(r.source)}</div>
                    <div>${escapeHtml(r.text)}</div>
                  </div>`
                  )
                  .join('')}
              </div>`
            : ''
        }

        <!-- 純客觀盤後新聞報導 -->
        <div class="space-y-2.5">
          <div class="p-3.5 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs space-y-1">
            <div class="font-extrabold">大盤盤後速報</div>
            <p class="text-[var(--muted-foreground)] leading-relaxed">${escapeHtml(d.macroPostNews)}</p>
          </div>

          <div class="text-xs font-bold text-[var(--muted-foreground)]">今日焦點個股盤後動態</div>
          ${(d.stockPostNews || [])
            .map(
              (st) => `
            <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs space-y-1">
              <div class="flex items-center justify-between gap-2">
                <span class="font-bold">${escapeHtml(st.name)} (${escapeHtml(st.code)})・${escapeHtml(st.sector)}</span>
                <span class="font-mono font-bold ${twColorClass(st.actualRetPct)}">收盤 ${formatPct(st.actualRetPct)}</span>
              </div>
              <p class="text-[var(--muted-foreground)] leading-relaxed">${escapeHtml(st.news)}</p>
            </div>`
            )
            .join('')}
        </div>

        <div class="flex flex-wrap justify-between gap-2 pt-2 border-t border-[var(--border)]">
          <button id="btn-debrief-police" class="px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-[var(--secondary)]">👮 明天起去當警察 ($7萬/月)</button>
          <button id="btn-debrief-next" class="px-5 py-2.5 rounded-xl text-sm font-bold bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 transition">➡️ 進入明日盤前（閱覽明日早報）</button>
        </div>
      </div>`;

    $('btn-debrief-next').addEventListener('click', () => {
      engine.advanceToNextDay();
      saveGame();
      ui.activeModal = 'paper';
      renderAll();
    });
    $('btn-debrief-police').addEventListener('click', () => {
      engine.advanceToNextDay();
      saveGame();
      ui.activeModal = 'police';
      renderAll();
    });
  }

  // NPC 券商：大發證券（整張借券與放空中心，不受理零股借券，支援隨機放寬／收緊政策）
  function renderBrokerModal(container) {
    const s = engine.state;
    const isUnlimited = engine.isUnlimitedMode();
    const availMargin = engine.getShortMarginAvailable();
    const availMarginStr = availMargin === Infinity ? '無上限' : formatCurrency(availMargin);
    const capMult = engine.getCurrentBrokerCapMult();
    const feeMult = engine.getCurrentBrokerFeeMult();
    const dailyFee = engine.getEstimatedDailyBorrowFee();
    const totalBorrowedLots = Math.round(Object.values(s.borrowedPool || {}).reduce((a, b) => a + b, 0) / 1000);
    const totalBorrowShorts = Object.values(s.borrowShorts || {}).reduce((a, p) => a + p.shares, 0);
    const totalDayShorts = Object.values(s.dayShorts || {}).reduce((a, p) => a + p.shares, 0);
    const bp = s.brokerPolicy || { code: 'normal' };

    const setupPctStr = (BORROW_SETUP_FEE_RATE * feeMult * 100).toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
    const dailyPctStr = (DAILY_BORROW_FEE_RATE * feeMult * 100).toFixed(3).replace(/0+$/, '').replace(/\.$/, '');

    container.innerHTML = `
      <div data-modal-scroll class="bg-[var(--card)] border border-[var(--border)] rounded-2xl max-w-2xl w-full max-h-[88vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4">
        <div class="flex items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
          <div>
            <h2 class="text-lg font-extrabold">📊 大發證券・NPC 券商放空＆借券部</h2>
            <div class="text-xs text-[var(--muted-foreground)]">借券僅受理<strong>整張（1,000 股倍數）</strong>・目前額度：<strong>${isUnlimited ? '無額度上限' : `淨資產 ${capMult} 倍`}</strong></div>
          </div>
          <button id="btn-modal-close" class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--secondary)] shrink-0 whitespace-nowrap">關閉</button>
        </div>

        ${
          bp.code !== 'normal' && bp.banner
            ? `<div class="px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
                bp.tone === 'up' ? 'tone-panel-info' : 'tone-panel-warn'
              }"><span>${escapeHtml(bp.banner)}</span><span class="font-mono shrink-0">剩 ${bp.daysLeft} 日</span></div>`
            : ''
        }

        <!-- NPC 營業員對話 -->
        <div class="flex items-center gap-3 p-3.5 rounded-xl bg-[var(--background)] border border-[var(--border)]">
          <svg width="52" height="52" viewBox="0 0 64 64" class="shrink-0">
            <circle cx="32" cy="32" r="30" fill="#0f766e"/>
            <circle cx="32" cy="25" r="11" fill="#fed7aa"/>
            <path d="M21 22 Q32 10 43 22 Q45 30 42 34 L22 34 Q19 30 21 22 Z" fill="#1e293b"/>
            <circle cx="32" cy="26" r="9.5" fill="#fed7aa"/>
            <path d="M16 56 C16 42 48 42 48 56" fill="#1e293b"/>
            <path d="M26 42 L32 51 L38 42" fill="#f8fafc"/>
            <circle cx="29" cy="25" r="1.5" fill="#0f172a"/>
            <circle cx="35" cy="25" r="1.5" fill="#0f172a"/>
            <path d="M28 30 Q32 33 36 30" fill="none" stroke="#9a3412" stroke-width="1.8" stroke-linecap="round"/>
          </svg>
          <div class="text-xs leading-relaxed">
            <div class="font-bold mb-0.5">大發證券營業員・林小姐</div>
            <div class="text-[var(--muted-foreground)]">
              「您好！想做<strong>當沖放空</strong>不用來借券，直接點標的頁面就能先賣後買；若想看空波段留倉過夜，請在下方直接設定<strong>要借幾張</strong>（券商借券皆以整張為單位），借入後即可留倉放空！」
            </div>
          </div>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div class="p-2.5 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">剩餘放空額度</div>
            <div class="font-mono font-bold mt-0.5">${availMarginStr}</div>
          </div>
          <div class="p-2.5 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">已借未空 / 券空</div>
            <div class="font-mono font-bold mt-0.5">${totalBorrowedLots}張 / ${totalBorrowShorts.toLocaleString()}股</div>
          </div>
          <div class="p-2.5 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">盤中當沖空單</div>
            <div class="font-mono font-bold mt-0.5">${totalDayShorts.toLocaleString()} 股</div>
          </div>
          <div class="p-2.5 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">預估每日借券費</div>
            <div class="font-mono font-bold mt-0.5 ${dailyFee > 0 ? 'tone-warn' : ''}">${formatCurrency(dailyFee)}/日</div>
          </div>
        </div>

        <div class="text-xs text-[var(--muted-foreground)] px-1">
          目前費率：單次借券手續費 ${setupPctStr}%（最低 $20）＋ 每日借券費 ${dailyPctStr}%；未放空之借券可隨時免費歸還立即停息。
        </div>

        <!-- 全市場標的整張借券清單（直接調整借幾張，無零股借券） -->
        <div class="divide-y divide-[var(--card-border)] border border-[var(--border)] rounded-xl overflow-hidden bg-[var(--background)]">
          ${TW_STOCKS_BASE.map((st) => {
            const p = s.prices[st.id];
            const pool = s.borrowedPool[st.id] || 0;
            const poolLots = Math.round(pool / 1000);
            const bs = s.borrowShorts[st.id];
            const bsSh = bs ? bs.shares : 0;
            const draftLots = Math.max(1, Math.floor(Number(ui.brokerLotsDraft[st.id]) || 1));
            return `
            <div class="p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div class="min-w-0">
                <div class="font-bold">${escapeHtml(st.name)} <span class="font-mono text-[var(--muted-foreground)]">${escapeHtml(st.code)}</span>・<span class="font-mono">${formatTwsePrice(p)}</span></div>
                <div class="text-[var(--muted-foreground)] mt-0.5">
                  可空借券：<strong class="text-[var(--foreground)] font-mono">${poolLots} 張</strong>
                  ${bsSh > 0 ? `｜已留倉空單：<strong class="tone-warn font-mono">${bsSh.toLocaleString()}股</strong>` : ''}
                </div>
              </div>
              <div class="flex items-center gap-1.5 flex-wrap">
                <div class="inline-flex items-center rounded-lg bg-[var(--card)] border border-[var(--border)] overflow-hidden">
                  <button type="button" data-lot-step="-1" data-stock-id="${st.id}" class="btn-broker-lot-step px-2.5 py-1.5 text-xs font-bold hover:bg-[var(--secondary)]" aria-label="減少張數">−</button>
                  <input data-stock-id="${st.id}" type="number" inputmode="numeric" min="1" max="9999" step="1" value="${draftLots}" class="broker-lot-input w-16 sm:w-14 py-1 text-center font-mono font-bold text-xs bg-transparent text-[var(--foreground)] focus:outline-none" aria-label="${escapeHtml(st.name)}借券張數" />
                  <span class="pr-1.5 text-[11px] text-[var(--muted-foreground)]">張</span>
                  <button type="button" data-lot-step="1" data-stock-id="${st.id}" class="btn-broker-lot-step px-2.5 py-1.5 text-xs font-bold hover:bg-[var(--secondary)]" aria-label="增加張數">＋</button>
                </div>
                <button type="button" data-borrow-id="${st.id}" class="btn-broker-borrow-lots px-3 py-1.5 rounded-lg font-bold bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90">借券</button>
                ${
                  pool > 0
                    ? `<button type="button" data-return-id="${st.id}" data-qty="${pool}" class="btn-broker-return px-2.5 py-1.5 rounded-lg font-semibold tw-down-bg">還券</button>`
                    : ''
                }
              </div>
            </div>`;
          }).join('')}
        </div>
      </div>`;

    $('btn-modal-close').addEventListener('click', () => {
      ui.activeModal = engine.state.status === 'premarket' ? 'paper' : null;
      renderAll();
    });

    container.querySelectorAll('.broker-lot-input').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        if (e.target.value === '') return;
        const val = Math.max(1, Math.floor(Number(e.target.value) || 1));
        ui.brokerLotsDraft[inp.dataset.stockId] = val;
      });
      inp.addEventListener('blur', (e) => {
        const val = Math.max(1, Math.floor(Number(e.target.value) || 1));
        ui.brokerLotsDraft[inp.dataset.stockId] = val;
        e.target.value = String(val);
      });
    });

    container.querySelectorAll('.btn-broker-lot-step').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.stockId;
        const delta = Number(btn.dataset.lotStep);
        const cur = Math.max(1, Math.floor(Number(ui.brokerLotsDraft[id]) || 1));
        const next = Math.max(1, cur + delta);
        ui.brokerLotsDraft[id] = next;
        const inp = container.querySelector(`.broker-lot-input[data-stock-id="${id}"]`);
        if (inp) inp.value = String(next);
      });
    });

    container.querySelectorAll('.btn-broker-borrow-lots').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.borrowId;
        const inp = container.querySelector(`.broker-lot-input[data-stock-id="${id}"]`);
        const lots = Math.max(1, Math.floor(Number((inp && inp.value) || ui.brokerLotsDraft[id] || 1)));
        ui.brokerLotsDraft[id] = lots;
        const res = engine.borrowSharesFromBroker(id, lots * 1000);
        showToast(res.message, res.ok ? 'success' : 'error');
        if (engine.state.status === 'bankrupt') {
          recordOutcomeToLeaderboard('bankrupt');
          ui.activeModal = 'bankrupt';
        }
        saveGame();
        renderAll();
      });
    });

    container.querySelectorAll('.btn-broker-return').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = engine.returnUnusedBorrowedShares(btn.dataset.returnId, Number(btn.dataset.qty));
        showToast(res.message, res.ok ? 'success' : 'error');
        saveGame();
        renderAll();
      });
    });
  }

  function renderRumorsModal(container) {
    const rumors = engine.state.rumors;
    const verified = rumors.filter((r) => r.verified);
    const active = rumors.filter((r) => !r.verified);
    const trueHits = verified.filter((r) => r.isTrue).length;

    container.innerHTML = `
      <div data-modal-scroll class="bg-[var(--card)] border border-[var(--border)] rounded-2xl max-w-2xl w-full max-h-[86vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4">
        <div class="flex items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
          <div>
            <h2 class="text-lg font-extrabold">🤫 地下小道消息筆記本</h2>
            <div class="text-xs text-[var(--muted-foreground)] mt-0.5">每月與每季收到下月／下季情報・<strong>80% 為真、20% 為假消息</strong></div>
          </div>
          <button id="btn-modal-close" class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--secondary)] shrink-0 whitespace-nowrap">關閉</button>
        </div>

        ${
          verified.length > 0
            ? `<div class="px-3 py-2 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs flex justify-between">
                <span>已驗證歷史消息數：<strong>${verified.length} 則</strong></span>
                <span>實測真實率：<strong>${Math.round((trueHits / verified.length) * 100)}%</strong>（${trueHits} 真 / ${verified.length - trueHits} 假）</span>
              </div>`
            : ''
        }

        <div class="space-y-2.5">
          <div class="text-xs font-bold text-[var(--muted-foreground)]">🔥 進行中／即將驗證的情報（${active.length}）</div>
          ${
            active.length === 0
              ? `<div class="text-xs text-[var(--muted-foreground)] p-3">目前沒有待驗證消息，每月底與季底都會自動送達新情報！</div>`
              : active
                  .map(
                    (r) => `
                <div class="p-3.5 rounded-xl bg-[var(--background)] border border-[var(--border)] space-y-1.5">
                  <div class="flex items-center justify-between gap-2 flex-wrap">
                    <span class="text-xs font-bold px-2 py-0.5 rounded ${r.scope === 'quarter' ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'bg-[var(--secondary)] text-[var(--foreground)]'}">${escapeHtml(r.scopeLabel)}</span>
                    <span class="text-xs text-[var(--muted-foreground)]">來源：${escapeHtml(r.source)}（${escapeHtml(r.sourceRole)}）</span>
                  </div>
                  <p class="text-xs sm:text-sm leading-relaxed">${escapeHtml(r.text)}</p>
                  <div class="text-xs text-[var(--muted-foreground)]">狀態：⏳ 尚未到期</div>
                </div>`
                  )
                  .join('')
          }
        </div>

        ${
          verified.length > 0
            ? `<div class="space-y-2 pt-2 border-t border-[var(--border)]">
                <div class="text-xs font-bold text-[var(--muted-foreground)]">📜 歷史驗證紀錄</div>
                ${verified
                  .slice(0, 14)
                  .map(
                    (r) => `
                  <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs space-y-1 opacity-85">
                    <div class="flex items-center justify-between gap-2">
                      <span class="font-semibold">${escapeHtml(r.scopeLabel)}・${escapeHtml(r.source)}</span>
                      <span class="px-2 py-0.5 rounded font-bold ${r.isTrue ? 'tw-up-bg' : 'tw-down-bg'}">${r.isTrue ? '✅ 屬實' : '❌ 假消息！'}</span>
                    </div>
                    <p class="text-[var(--muted-foreground)]">${escapeHtml(r.text)}</p>
                    <div class="font-medium">事後結果：${escapeHtml(r.actualSummary)}</div>
                  </div>`
                  )
                  .join('')}
              </div>`
            : ''
        }
      </div>`;

    $('btn-modal-close').addEventListener('click', () => {
      ui.activeModal = engine.state.status === 'premarket' ? 'paper' : null;
      renderModals();
    });
  }

  function renderBankModal(container) {
    const s = engine.state;
    const isUnlimited = engine.isUnlimitedMode();
    const net = engine.getNetAssets();
    const curRate = engine.getCurrentLoanRate();
    const ratePctStr = `${(curRate * 100).toFixed(1).replace(/\.0$/, '')}%`;
    const capMult = engine.getCurrentLoanCapMult();
    const maxTotal = engine.getMaxBorrowableTotal();
    const remLimit = engine.getRemainingBorrowLimit();
    const estInt = engine.getEstimatedQuarterlyInterest();
    const daysLeft = engine.getDaysUntilQuarterInterest();
    const bp = s.bankPolicy || { code: 'normal' };

    let npcSpeech = isUnlimited
      ? `歡迎光臨富貴商銀！本模式提供「無上限」信用借貸，目前季利率 ${ratePctStr}，隨時借、隨時還！`
      : `歡迎光臨富貴商銀！目前授信額度為總淨資產 ${capMult} 倍（最高可貸 ${formatCurrency(maxTotal)}），本季利率 ${ratePctStr}，利率政策變動時也會牽動股市與房市喔！`;
    if (s.debt > 0 && net < estInt * 2) {
      npcSpeech = `呃…這位貴賓，您的淨值快被下季 ${ratePctStr} 利息吃光了！小心資產歸零強制清算喔！`;
    } else if (s.debt >= 10000000) {
      npcSpeech = `哇！超級大戶駕到！千萬級槓桿氣勢驚人，但別忘了每季底要繳 ${ratePctStr} 利息喔！`;
    } else if (s.debt > 0) {
      npcSpeech = `目前您在本行借款 ${formatCurrency(s.debt)}，距離本季結息還有 ${daysLeft} 個交易日，歡迎隨時調度資金。`;
    }

    container.innerHTML = `
      <div data-modal-scroll class="bg-[var(--card)] border border-[var(--border)] rounded-2xl max-w-xl w-full max-h-[88vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4">
        <div class="flex items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
          <div>
            <h2 class="text-lg font-extrabold">🏦 富貴商銀・${isUnlimited ? 'NPC 無上限放款部' : 'NPC 信用放款部'}</h2>
            <div class="text-xs text-[var(--muted-foreground)]">${isUnlimited ? '無額度上限' : `授信上限：總淨資產 <strong>${capMult} 倍</strong>（隨政策浮動）`}・目前季利率 <strong>${ratePctStr}/季</strong></div>
          </div>
          <button id="btn-modal-close" class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--secondary)] shrink-0 whitespace-nowrap">關閉</button>
        </div>

        ${
          bp.code !== 'normal' && bp.banner
            ? `<div class="px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
                bp.tone === 'up' ? 'tone-panel-danger' : 'tone-panel-success'
              }"><span>${escapeHtml(bp.banner)}</span><span class="font-mono shrink-0">剩 ${bp.daysLeft} 日</span></div>`
            : ''
        }

        <div class="px-3.5 py-2.5 rounded-xl border tone-panel-warn text-xs leading-relaxed">
          ⚠️ <strong>借貸風控條款</strong>：凡有銀行借款期間買進之標的，自借貸買入均價下跌達 <strong>15% 以上</strong>將自動強制平倉並優先償還本行借款；清償全數借款後即解除強平監控。
        </div>

        <div class="flex items-center gap-3 p-3.5 rounded-xl bg-[var(--background)] border border-[var(--border)]">
          <svg width="52" height="52" viewBox="0 0 64 64" class="shrink-0">
            <circle cx="32" cy="32" r="30" fill="#1e3a8a"/>
            <circle cx="32" cy="26" r="12" fill="#fed7aa"/>
            <path d="M16 56 C16 42 48 42 48 56" fill="#0f172a"/>
            <polygon points="32,42 28,54 32,58 36,54" fill="#dc2626"/>
            <rect x="24" y="23" width="6" height="4" rx="1" fill="none" stroke="#0f172a" stroke-width="1.8"/>
            <rect x="34" y="23" width="6" height="4" rx="1" fill="none" stroke="#0f172a" stroke-width="1.8"/>
            <line x1="30" y1="25" x2="34" y2="25" stroke="#0f172a" stroke-width="1.5"/>
            <path d="M27 32 Q32 36 37 32" fill="none" stroke="#9a3412" stroke-width="2" stroke-linecap="round"/>
          </svg>
          <div class="text-xs leading-relaxed">
            <div class="font-bold mb-0.5">放款專員・陳經理</div>
            <div class="text-[var(--muted-foreground)]">「${escapeHtml(npcSpeech)}」</div>
          </div>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">目前負債總額</div>
            <div class="text-sm sm:text-base font-bold font-mono tabular-nums mt-0.5">${formatCurrency(s.debt)}</div>
          </div>
          <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">尚餘可借額度</div>
            <div class="text-sm sm:text-base font-bold font-mono tabular-nums mt-0.5 tone-info">${isUnlimited ? '無上限' : formatCurrency(remLimit)}</div>
          </div>
          <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">本季預估利息 (${ratePctStr})</div>
            <div class="text-sm sm:text-base font-bold font-mono tabular-nums mt-0.5 ${estInt > 0 ? 'tone-warn' : ''}">${formatCurrency(estInt)}</div>
          </div>
          <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">可用現金 / 淨值</div>
            <div class="font-mono font-bold tabular-nums mt-0.5">${formatCurrency(s.cash)}</div>
            <div class="text-[var(--muted-foreground)] font-mono tabular-nums text-[11px]">淨值 ${formatCurrency(net)}</div>
          </div>
        </div>

        <div class="p-3.5 rounded-xl bg-[var(--background)] border border-[var(--border)] space-y-2.5">
          <div class="flex items-center justify-between text-xs">
            <span class="font-bold">💰 申請借款（${isUnlimited ? '無上限' : `目前上限 ${capMult}x`}）</span>
            <span class="text-[var(--muted-foreground)]">距季底扣息尚餘 ${daysLeft} 交易日</span>
          </div>
          <div class="flex flex-wrap gap-1.5">
            ${[100000, 500000, 1000000, 5000000, 10000000]
              .map(
                (amt) =>
                  `<button data-borrow="${amt}" class="btn-quick-borrow px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--secondary)] hover:bg-[var(--primary)] hover:text-[var(--primary-foreground)] transition">+${(amt / 10000).toLocaleString()}萬</button>`
              )
              .join('')}
            ${
              !isUnlimited && remLimit > 0
                ? `<button id="btn-borrow-max" class="px-2.5 py-1.5 rounded-lg text-xs font-bold tw-up-bg hover:opacity-85 transition">借滿額度</button>`
                : ''
            }
          </div>
          <div class="flex gap-2">
            <input id="bank-borrow-input" type="number" min="10000" step="10000" value="${isUnlimited ? 1000000 : Math.min(1000000, Math.max(10000, remLimit))}" class="flex-1 px-3 py-2 rounded-lg text-xs font-mono bg-[var(--card)] border border-[var(--border)] text-[var(--foreground)]" />
            <button id="btn-do-borrow" class="px-4 py-2 rounded-lg text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)]">立即借入</button>
          </div>
        </div>

        <div class="p-3.5 rounded-xl bg-[var(--background)] border border-[var(--border)] space-y-2.5">
          <div class="font-bold text-xs">💳 償還貸款</div>
          <div class="flex flex-wrap gap-1.5">
            ${[100000, 500000, 1000000]
              .map(
                (amt) =>
                  `<button data-repay="${amt}" class="btn-quick-repay px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[var(--secondary)] hover:opacity-80 transition">還 ${(amt / 10000).toLocaleString()}萬</button>`
              )
              .join('')}
            <button id="btn-repay-all" class="px-2.5 py-1.5 rounded-lg text-xs font-bold tw-down-bg hover:opacity-85 transition">現金最大/全額還清</button>
          </div>
          <div class="flex gap-2">
            <input id="bank-repay-input" type="number" min="1" step="10000" value="${Math.min(s.debt, s.cash)}" class="flex-1 px-3 py-2 rounded-lg text-xs font-mono bg-[var(--card)] border border-[var(--border)] text-[var(--foreground)]" />
            <button id="btn-do-repay" class="px-4 py-2 rounded-lg text-xs font-bold bg-[var(--secondary)] text-[var(--foreground)] border border-[var(--border)]">確認還款</button>
          </div>
        </div>
      </div>`;

    $('btn-modal-close').addEventListener('click', () => {
      ui.activeModal = engine.state.status === 'premarket' ? 'paper' : null;
      renderAll();
    });

    container.querySelectorAll('.btn-quick-borrow').forEach((b) => {
      b.addEventListener('click', () => {
        const res = engine.borrowFromBank(Number(b.dataset.borrow));
        showToast(res.message, res.ok ? 'success' : 'error');
        saveGame();
        renderAll();
      });
    });

    const borrowMaxBtn = $('btn-borrow-max');
    if (borrowMaxBtn) {
      borrowMaxBtn.addEventListener('click', () => {
        const res = engine.borrowFromBank(engine.getRemainingBorrowLimit());
        showToast(res.message, res.ok ? 'success' : 'error');
        saveGame();
        renderAll();
      });
    }

    $('btn-do-borrow').addEventListener('click', () => {
      const res = engine.borrowFromBank(Number($('bank-borrow-input').value));
      showToast(res.message, res.ok ? 'success' : 'error');
      saveGame();
      renderAll();
    });

    container.querySelectorAll('.btn-quick-repay').forEach((b) => {
      b.addEventListener('click', () => {
        const res = engine.repayBank(Number(b.dataset.repay));
        showToast(res.message, res.ok ? 'success' : 'error');
        saveGame();
        renderAll();
      });
    });

    $('btn-repay-all').addEventListener('click', () => {
      const res = engine.repayBank(Math.min(engine.state.debt, engine.state.cash));
      showToast(res.message, res.ok ? 'success' : 'error');
      saveGame();
      renderAll();
    });

    $('btn-do-repay').addEventListener('click', () => {
      const res = engine.repayBank(Number($('bank-repay-input').value));
      showToast(res.message, res.ok ? 'success' : 'error');
      saveGame();
      renderAll();
    });
  }

  // 獨立 NPC「房地產（富邸地產）」：成屋收租 ＆ 預售屋 20% 自備款 5x 全額追償槓桿交易（同標的堆疊合併 + 自選戶數／一鍵滿倉）
  function renderRealEstateModal(container) {
    const s = engine.state;
    const hpi = s.housePriceIndex || 100.0;
    const hpiPct = hpi - 100.0;
    const groups = engine.getGroupedRealEstateOwned();
    const totalUnits = engine.getTotalRealEstateUnits();
    const reNetVal = engine.getTotalRealEstateNetValue();
    const he = s.housingEvent || null;
    const catalog = REAL_ESTATE_CATALOG || [];

    let npcSpeech =
      '歡迎來到富邸地產！成屋能每月穩定收租，預售屋 20% 自備款即享 5 倍全額追償槓桿（跌破 20% 須補繳差額）；房市有漲也有跌，遇打房、升息或建商風暴務必做好停損與資金控管！';
    if (he && he.tone === 'up') {
      npcSpeech = `最近「${he.title.replace(/^[^\u4e00-\u9fffA-Za-z0-9]+/, '')}」讓看屋人潮擠爆接待中心，預售屋漲勢特別有感！`;
    } else if (he && he.tone === 'down') {
      npcSpeech = `最近「${he.title.replace(/^[^\u4e00-\u9fffA-Za-z0-9]+/, '')}」重擊房市買氣，5 倍槓桿預售屋若跌破 20% 還須補繳差額，務必注意風險！`;
    } else if (totalUnits > 0) {
      npcSpeech = `貴賓名下共有 ${totalUnits} 戶不動產（${groups.length} 檔標的），總淨值 ${formatCurrency(reNetVal)}，同標的已自動為您合併管理！`;
    }

    container.innerHTML = `
      <div data-modal-scroll class="bg-[var(--card)] border border-[var(--border)] rounded-2xl max-w-3xl w-full max-h-[88vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4">
        <div class="flex items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
          <div>
            <h2 class="text-lg font-extrabold">🏠 富邸地產・獨立房地產投資顧問</h2>
            <div class="text-xs text-[var(--muted-foreground)]">成屋每月收租・預售屋 20% 自備款（5x 全額追償槓桿，跌破 20% 須補繳）・獨立參考房價指數與多空房市事件</div>
          </div>
          <button id="btn-modal-close" class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--secondary)] shrink-0 whitespace-nowrap">關閉</button>
        </div>

        ${
          he
            ? `<div class="px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 flex-wrap ${
                he.tone === 'up' ? 'tone-panel-danger' : 'tone-panel-warn'
              }"><span>${escapeHtml(he.title)} — ${escapeHtml(he.desc)}</span><span class="font-mono shrink-0">剩 ${he.daysLeft} 日</span></div>`
            : ''
        }

        <!-- NPC 房產顧問對話 -->
        <div class="flex items-center gap-3 p-3.5 rounded-xl bg-[var(--background)] border border-[var(--border)]">
          <svg width="52" height="52" viewBox="0 0 64 64" class="shrink-0">
            <circle cx="32" cy="32" r="30" fill="#065f46"/>
            <circle cx="32" cy="25" r="11" fill="#fed7aa"/>
            <path d="M21 20 Q32 11 43 20 Q43 25 32 23 Q21 25 21 20 Z" fill="#1e293b"/>
            <path d="M16 56 C16 42 48 42 48 56" fill="#0f172a"/>
            <polygon points="32,42 29,52 32,57 35,52" fill="#f59e0b"/>
            <circle cx="28" cy="25" r="1.5" fill="#0f172a"/>
            <circle cx="36" cy="25" r="1.5" fill="#0f172a"/>
            <path d="M27 31 Q32 35 37 31" fill="none" stroke="#9a3412" stroke-width="1.8" stroke-linecap="round"/>
          </svg>
          <div class="text-xs leading-relaxed">
            <div class="font-bold mb-0.5">富邸地產首席顧問・林總監</div>
            <div class="text-[var(--muted-foreground)]">「${escapeHtml(npcSpeech)}」</div>
          </div>
        </div>

        <!-- 房市總覽 4 格 -->
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">全台房價指數 (HPI)</div>
            <div class="text-base font-black font-mono tabular-nums mt-0.5 ${twColorClass(hpiPct)}">${hpi.toFixed(2)}</div>
            <div class="text-[11px] font-mono ${twColorClass(hpiPct)}">${hpiPct >= 0 ? '+' : ''}${hpiPct.toFixed(2)}% (基期100)</div>
          </div>
          <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">名下房產淨值</div>
            <div class="text-base font-bold font-mono tabular-nums mt-0.5 ${reNetVal < 0 ? 'text-[var(--error)]' : ''}">${formatCurrency(reNetVal)}</div>
            <div class="text-[11px] text-[var(--muted-foreground)]">共 ${totalUnits} 戶（${groups.length} 檔）</div>
          </div>
          <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">累計房租收入</div>
            <div class="text-base font-bold font-mono tabular-nums mt-0.5 tw-up">${formatCurrency(s.totalRentIncome || 0)}</div>
            <div class="text-[11px] text-[var(--muted-foreground)]">成屋每月底發放</div>
          </div>
          <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">目前可用現金</div>
            <div class="text-base font-bold font-mono tabular-nums mt-0.5">${formatCurrency(s.cash)}</div>
            <div class="text-[11px] text-[var(--muted-foreground)]">可融資或售屋變現</div>
          </div>
        </div>

        <!-- 已持有房地產（同標的自動重疊彙總，不重複堆疊） -->
        <div class="space-y-2">
          <div class="text-xs font-extrabold">🔑 名下持有物件（共 ${totalUnits} 戶${groups.length > 0 ? `・已依標的合併為 ${groups.length} 項` : ''}）</div>
          ${
            groups.length === 0
              ? `<div class="p-4 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs text-[var(--muted-foreground)] text-center">目前尚未持有任何房地產物件，可由下方精選建案選戶數或一鍵滿倉進場！</div>`
              : `<div class="space-y-2">${groups
                  .map((g) => {
                    const isPre = g.type === 'presale';
                    const draftSell = Math.min(g.totalQty, Math.max(1, Math.floor(Number(ui.reSellQtyDraft[g.catalogId]) || 1)));
                    ui.reSellQtyDraft[g.catalogId] = draftSell;
                    const deliveryLabel =
                      g.minDeliveryDaysLeft === g.maxDeliveryDaysLeft
                        ? `剩 ${g.minDeliveryDaysLeft} 交易日完工交屋`
                        : `${g.minDeliveryDaysLeft}～${g.maxDeliveryDaysLeft} 日分批完工交屋（優先出清最快到期）`;
                    const netSettlementHtml =
                      g.totalNetValue < 0
                        ? `<span>全部處分須補繳：<strong class="font-mono text-[var(--error)]">${formatCurrency(Math.abs(g.totalNetValue))}</strong></span>`
                        : `<span>全部處分實收：<strong class="font-mono text-[var(--foreground)]">${formatCurrency(g.totalNetValue)}</strong></span>`;
                    return `
                    <div class="p-3.5 rounded-xl bg-[var(--background)] border ${isPre ? 'border-amber-500/45' : 'border-emerald-500/40'} flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <div class="space-y-1 min-w-0 flex-1">
                        <div class="flex items-center gap-1.5 flex-wrap">
                          <span class="px-2 py-0.5 rounded font-bold whitespace-nowrap ${isPre ? 'tw-short-soft' : 'tone-badge-success'}">${isPre ? '🏗️ 預售屋・5x槓桿' : '🏠 成屋收租'}</span>
                          <span class="font-extrabold text-sm">${escapeHtml(g.name)}</span>
                          <span class="px-2 py-0.5 rounded-full font-mono font-extrabold whitespace-nowrap border tone-badge-info">× ${g.totalQty.toLocaleString()} 戶</span>
                          <span class="text-[var(--muted-foreground)]">${escapeHtml(g.area)}</span>
                        </div>
                        <div class="font-mono text-[var(--muted-foreground)]">
                          平均買價 ${formatCurrency(g.avgPurchasePrice)} ➔ 現價 <strong class="text-[var(--foreground)]">${formatCurrency(g.currentPrice)}</strong>
                        </div>
                        <div class="flex flex-wrap gap-x-3 gap-y-0.5">
                          ${netSettlementHtml}
                          <span>總淨損益：<strong class="font-mono ${twColorClass(g.totalPnl)}">${g.totalPnl >= 0 ? '+' : ''}${formatCurrency(g.totalPnl)} (${formatPct(g.totalPnlPct)})</strong></span>
                          ${
                            isPre
                              ? `<span class="tone-warn font-semibold">⏳ ${deliveryLabel}</span>`
                              : `<span class="tone-success font-semibold">💰 合計月租 ≈ ${formatCurrency(g.estMonthlyRent)}（已收 ${formatCurrency(g.totalRentCollected)}）</span>`
                          }
                        </div>
                      </div>
                      <div class="flex items-center justify-end sm:justify-start gap-1.5 flex-wrap shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-[var(--card-border)]">
                        ${
                          g.totalQty > 1
                            ? `<div class="inline-flex items-center rounded-lg bg-[var(--card)] border border-[var(--border)] overflow-hidden">
                                <button type="button" data-re-sell-step="-1" data-catalog-id="${g.catalogId}" data-max="${g.totalQty}" class="btn-re-sell-step px-2.5 py-1.5 text-xs font-bold hover:bg-[var(--secondary)]" aria-label="減少賣出戶數">−</button>
                                <input data-catalog-id="${g.catalogId}" data-max="${g.totalQty}" type="number" inputmode="numeric" min="1" max="${g.totalQty}" step="1" value="${draftSell}" class="re-sell-qty-input w-16 sm:w-14 py-1 text-center font-mono font-bold text-xs bg-transparent text-[var(--foreground)] focus:outline-none" aria-label="${escapeHtml(g.name)}賣出戶數" />
                                <span class="pr-1.5 text-[11px] text-[var(--muted-foreground)]">戶</span>
                                <button type="button" data-re-sell-step="1" data-catalog-id="${g.catalogId}" data-max="${g.totalQty}" class="btn-re-sell-step px-2.5 py-1.5 text-xs font-bold hover:bg-[var(--secondary)]" aria-label="增加賣出戶數">＋</button>
                              </div>
                              <button type="button" data-sell-catalog="${g.catalogId}" class="btn-sell-re px-3 py-1.5 rounded-xl text-xs font-bold tw-down-bg hover:opacity-85 whitespace-nowrap">${isPre ? '換約' : '售出'}</button>
                              <button type="button" data-sell-catalog="${g.catalogId}" data-sell-all="1" class="btn-sell-re-all px-3 py-1.5 rounded-xl text-xs font-bold bg-[var(--secondary)] hover:opacity-85 whitespace-nowrap">全部出清</button>`
                            : `<button type="button" data-sell-catalog="${g.catalogId}" data-sell-all="1" class="btn-sell-re px-3.5 py-2 rounded-xl text-xs font-bold tw-down-bg hover:opacity-85 shrink-0">${isPre ? '換約轉售' : '售出成屋'}</button>`
                        }
                      </div>
                    </div>`;
                  })
                  .join('')}</div>`
          }
        </div>

        <!-- 市場精選物件（3 成屋 + 2 預售屋，支援直接選戶數或一鍵滿倉） -->
        <div class="space-y-2">
          <div class="text-xs font-extrabold">🏗️ 精選掛牌物件（支援自選購買戶數 ＆ 一鍵滿倉）</div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            ${catalog
              .map((item) => {
                const curP = (s.realEstatePrices || {})[item.id] || item.basePrice;
                const diffPct = ((curP - item.basePrice) / item.basePrice) * 100;
                const isPre = item.type === 'presale';
                const unitCashNeeded = isPre
                  ? Math.round(curP * item.downPaymentRatio)
                  : curP + Math.round(curP * RE_BUY_FEE_RATE);
                const maxUnits = engine.getMaxAffordableRealEstateUnits(item.id);
                const rawDraft = Math.max(1, Math.floor(Number(ui.reBuyQtyDraft[item.id]) || 1));
                const draftQty = maxUnits > 0 ? Math.min(rawDraft, maxUnits) : 1;
                ui.reBuyQtyDraft[item.id] = draftQty;
                const totalNeeded = unitCashNeeded * draftQty;
                const canAfford = maxUnits > 0 && draftQty <= maxUnits;
                const estRent = isPre ? 0 : Math.round(curP * item.monthlyRentRate);

                return `
                <div class="p-3.5 rounded-xl bg-[var(--background)] border border-[var(--border)] flex flex-col justify-between gap-2.5 text-xs">
                  <div class="space-y-1.5">
                    <div class="flex items-center justify-between gap-1.5">
                      <span class="px-2 py-0.5 rounded font-bold ${isPre ? 'tw-short-soft' : 'tone-badge-success'}">${isPre ? '🏗️ 預售屋（20%自備）' : '🏠 成屋（每月收租）'}</span>
                      <span class="font-mono font-bold ${twColorClass(diffPct)}">${formatPct(diffPct)}</span>
                    </div>
                    <div class="font-extrabold text-sm">${escapeHtml(item.name)}</div>
                    <div class="text-[11px] text-[var(--muted-foreground)]">${escapeHtml(item.area)}・${escapeHtml(item.desc)}</div>
                  </div>
                  <div class="pt-2 border-t border-[var(--card-border)] space-y-2">
                    <div class="flex items-center justify-between font-mono">
                      <span class="text-[var(--muted-foreground)]">單戶總價</span>
                      <strong class="text-sm">${formatCurrency(curP)}</strong>
                    </div>
                    <div class="flex items-center justify-between font-mono">
                      <span class="text-[var(--muted-foreground)]">${isPre ? '單戶自備款 (20%)' : '單戶含 1.5% 規費'}</span>
                      <strong class="${maxUnits > 0 ? 'text-[var(--foreground)]' : 'text-[var(--error)]'}">${formatCurrency(unitCashNeeded)}</strong>
                    </div>
                    <div class="text-[11px] text-[var(--muted-foreground)]">
                      ${
                        isPre
                          ? `完工期 ${item.deliveryDays} 交易日・換約費 1.5%・最多可買 <strong class="font-mono text-[var(--foreground)]">${maxUnits.toLocaleString()}</strong> 戶`
                          : `預估月租 ${formatCurrency(estRent)}/戶・仲介費 2%・最多可買 <strong class="font-mono text-[var(--foreground)]">${maxUnits.toLocaleString()}</strong> 戶`
                      }
                    </div>

                    <!-- 購買戶數調整列 + 即時總價小計 -->
                    <div class="flex items-center justify-between gap-2 pt-0.5">
                      <div class="inline-flex items-center rounded-lg bg-[var(--card)] border border-[var(--border)] overflow-hidden shrink-0">
                        <button type="button" data-re-buy-step="-1" data-catalog-id="${item.id}" data-max="${Math.max(1, maxUnits)}" data-unit-cash="${unitCashNeeded}" class="btn-re-buy-step px-2.5 py-1.5 text-xs font-bold hover:bg-[var(--secondary)]" aria-label="減少買進戶數">−</button>
                        <input data-catalog-id="${item.id}" data-max="${Math.max(1, maxUnits)}" data-unit-cash="${unitCashNeeded}" type="number" inputmode="numeric" min="1" max="${Math.max(1, maxUnits)}" step="1" value="${draftQty}" class="re-buy-qty-input w-16 sm:w-14 py-1 text-center font-mono font-bold text-xs bg-transparent text-[var(--foreground)] focus:outline-none" aria-label="${escapeHtml(item.name)}購買戶數" />
                        <span class="pr-1.5 text-[11px] text-[var(--muted-foreground)]">戶</span>
                        <button type="button" data-re-buy-step="1" data-catalog-id="${item.id}" data-max="${Math.max(1, maxUnits)}" data-unit-cash="${unitCashNeeded}" class="btn-re-buy-step px-2.5 py-1.5 text-xs font-bold hover:bg-[var(--secondary)]" aria-label="增加買進戶數">＋</button>
                      </div>
                      <div class="text-right font-mono text-[11px] truncate">
                        <span class="text-[var(--muted-foreground)]">需 </span>
                        <strong data-subtotal-for="${item.id}" class="${canAfford ? 'text-[var(--foreground)]' : 'text-[var(--error)]'}">${formatCurrency(totalNeeded)}</strong>
                      </div>
                    </div>

                    <!-- 買進指定戶數 / 一鍵直接滿倉 -->
                    <div class="grid grid-cols-2 gap-1.5">
                      <button type="button" data-buy-re="${item.id}" data-is-presale="${isPre ? '1' : '0'}" class="btn-buy-re py-2 px-2 rounded-xl text-[11px] sm:text-xs font-bold whitespace-nowrap truncate ${
                        canAfford
                          ? 'bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90'
                          : 'bg-[var(--secondary)] text-[var(--muted-foreground)] cursor-not-allowed'
                      }" ${canAfford ? '' : 'disabled'}>
                        ${canAfford ? (isPre ? `🏗️ 簽約 ${draftQty.toLocaleString()} 戶` : `🏠 買進 ${draftQty.toLocaleString()} 戶`) : '現金不足'}
                      </button>
                      <button type="button" data-buy-re-max="${item.id}" data-max="${maxUnits}" class="btn-buy-re-max py-2 px-2 rounded-xl text-[11px] sm:text-xs font-bold whitespace-nowrap truncate ${
                        maxUnits > 0
                          ? 'tw-up-bg border border-rose-500/40 hover:opacity-90'
                          : 'bg-[var(--secondary)] text-[var(--muted-foreground)] cursor-not-allowed'
                      }" ${maxUnits > 0 ? '' : 'disabled'}>
                        ${maxUnits > 0 ? `🔥 直接滿倉 (${maxUnits.toLocaleString()}戶)` : '無法滿倉'}
                      </button>
                    </div>
                  </div>
                </div>`;
              })
              .join('')}
          </div>
        </div>
      </div>`;

    $('btn-modal-close').addEventListener('click', () => {
      ui.activeModal = engine.state.status === 'premarket' ? 'paper' : null;
      renderAll();
    });

    const syncBuyCardPreview = (catalogId, qtyVal) => {
      const inp = container.querySelector(`.re-buy-qty-input[data-catalog-id="${catalogId}"]`);
      if (!inp) return;
      const maxU = engine.getMaxAffordableRealEstateUnits(catalogId);
      const unitCash = Number(inp.dataset.unitCash) || 0;
      const cleanQty = Math.max(1, Math.min(Math.max(1, maxU), Math.floor(Number(qtyVal) || 1)));
      ui.reBuyQtyDraft[catalogId] = cleanQty;
      inp.value = String(cleanQty);
      const subEl = container.querySelector(`[data-subtotal-for="${catalogId}"]`);
      if (subEl) subEl.textContent = formatCurrency(unitCash * cleanQty);
      const buyBtn = container.querySelector(`.btn-buy-re[data-buy-re="${catalogId}"]`);
      if (buyBtn && maxU > 0) {
        const isPre = buyBtn.dataset.isPresale === '1';
        buyBtn.textContent = isPre ? `🏗️ 簽約 ${cleanQty.toLocaleString()} 戶` : `🏠 買進 ${cleanQty.toLocaleString()} 戶`;
      }
    };

    container.querySelectorAll('.re-buy-qty-input').forEach((inp) => {
      inp.addEventListener('input', () => {
        if (inp.value === '') return;
        const id = inp.dataset.catalogId;
        const maxU = engine.getMaxAffordableRealEstateUnits(id);
        const raw = Math.floor(Number(inp.value) || 0);
        if (raw <= 0) return;
        const clamped = maxU > 0 ? Math.min(raw, maxU) : raw;
        ui.reBuyQtyDraft[id] = clamped;
        const unitCash = Number(inp.dataset.unitCash) || 0;
        const subEl = container.querySelector(`[data-subtotal-for="${id}"]`);
        if (subEl) subEl.textContent = formatCurrency(unitCash * clamped);
        const buyBtn = container.querySelector(`.btn-buy-re[data-buy-re="${id}"]`);
        if (buyBtn && maxU > 0) {
          const isPre = buyBtn.dataset.isPresale === '1';
          buyBtn.textContent = isPre ? `🏗️ 簽約 ${clamped.toLocaleString()} 戶` : `🏠 買進 ${clamped.toLocaleString()} 戶`;
        }
      });
      inp.addEventListener('blur', () => {
        syncBuyCardPreview(inp.dataset.catalogId, inp.value);
      });
    });

    container.querySelectorAll('.btn-re-buy-step').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.catalogId;
        const delta = Number(btn.dataset.reBuyStep) || 0;
        const cur = Math.max(1, Math.floor(Number(ui.reBuyQtyDraft[id]) || 1));
        syncBuyCardPreview(id, cur + delta);
      });
    });

    const handleBuyResult = (res) => {
      showToast(res.message, res.ok ? 'success' : 'error');
      if (engine.state.status === 'bankrupt') {
        recordOutcomeToLeaderboard('bankrupt');
        ui.activeModal = 'bankrupt';
      }
      saveGame();
      renderAll();
    };

    container.querySelectorAll('.btn-buy-re').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.buyRe;
        const qty = Math.max(1, Math.floor(Number(ui.reBuyQtyDraft[id]) || 1));
        handleBuyResult(engine.buyRealEstate(id, qty));
      });
    });

    container.querySelectorAll('.btn-buy-re-max').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.buyReMax;
        const maxU = engine.getMaxAffordableRealEstateUnits(id);
        if (maxU <= 0) {
          showToast('目前可用現金不足，無法買進（可先至銀行融資）', 'error');
          return;
        }
        handleBuyResult(engine.buyRealEstate(id, maxU));
      });
    });

    container.querySelectorAll('.re-sell-qty-input').forEach((inp) => {
      inp.addEventListener('input', () => {
        if (inp.value === '') return;
        const id = inp.dataset.catalogId;
        const maxQ = Math.max(1, Number(inp.dataset.max) || 1);
        const v = Math.max(1, Math.min(maxQ, Math.floor(Number(inp.value) || 1)));
        ui.reSellQtyDraft[id] = v;
      });
      inp.addEventListener('blur', () => {
        const id = inp.dataset.catalogId;
        const maxQ = Math.max(1, Number(inp.dataset.max) || 1);
        const v = Math.max(1, Math.min(maxQ, Math.floor(Number(inp.value) || 1)));
        ui.reSellQtyDraft[id] = v;
        inp.value = String(v);
      });
    });

    container.querySelectorAll('.btn-re-sell-step').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.catalogId;
        const maxQ = Math.max(1, Number(btn.dataset.max) || 1);
        const delta = Number(btn.dataset.reSellStep) || 0;
        const cur = Math.max(1, Math.floor(Number(ui.reSellQtyDraft[id]) || 1));
        const next = Math.max(1, Math.min(maxQ, cur + delta));
        ui.reSellQtyDraft[id] = next;
        const inp = container.querySelector(`.re-sell-qty-input[data-catalog-id="${id}"]`);
        if (inp) inp.value = String(next);
      });
    });

    const handleSellResult = (res) => {
      showToast(res.message, res.ok ? 'success' : 'error');
      if (engine.state.status === 'bankrupt') {
        recordOutcomeToLeaderboard('bankrupt');
        ui.activeModal = 'bankrupt';
      }
      saveGame();
      renderAll();
    };

    container.querySelectorAll('.btn-sell-re').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.sellCatalog;
        const isAll = btn.dataset.sellAll === '1';
        const qty = isAll ? 999999 : Math.max(1, Math.floor(Number(ui.reSellQtyDraft[id]) || 1));
        handleSellResult(engine.sellRealEstateByCatalog(id, qty));
      });
    });

    container.querySelectorAll('.btn-sell-re-all').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.sellCatalog;
        handleSellResult(engine.sellRealEstateByCatalog(id, 999999));
      });
    });
  }

  function renderPoliceModal(container) {
    const s = engine.state;
    const sum = ui.policeSummary;

    if (ui.policeAnimator) {
      ui.policeAnimator.stop();
      ui.policeAnimator = null;
    }

    container.innerHTML = `
      <div data-modal-scroll class="bg-[var(--card)] border border-[var(--border)] rounded-2xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4">
        <div class="flex items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
          <div>
            <h2 class="text-lg font-extrabold">👮 台灣波麗士・執勤賺薪中心</h2>
            <div class="text-xs text-[var(--muted-foreground)]">選擇當警察工作・<strong>一個月（20交易日）穩定領薪 NT$ 70,000</strong>（日薪 $3,500）</div>
          </div>
          ${
            !ui.policeWorking
              ? `<button id="btn-police-close" class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[var(--secondary)]">關閉</button>`
              : `<span class="px-2.5 py-1 rounded-full text-xs font-bold tw-up-bg animate-pulse">執勤中...</span>`
          }
        </div>

        <div class="rounded-xl overflow-hidden border border-[var(--border)] bg-[#0b132b]">
          <canvas id="police-scene-canvas" class="w-full h-[200px] sm:h-[220px] block"></canvas>
        </div>

        <div id="police-panel-body" class="space-y-3">
          ${
            ui.policeWorking
              ? `
              <div class="p-3.5 rounded-xl bg-[var(--background)] border border-[var(--border)] space-y-2">
                <div class="flex justify-between text-xs font-bold">
                  <span id="police-prog-label">巡邏執勤進度：第 0 / 20 日</span>
                  <span id="police-earned-label" class="tw-up font-mono tabular-nums">+$0</span>
                </div>
                <div class="w-full h-2.5 rounded-full bg-[var(--secondary)] overflow-hidden">
                  <div id="police-prog-bar" class="h-full bg-[var(--primary)] transition-all duration-150" style="width:0%"></div>
                </div>
                <div class="flex justify-between items-center text-xs text-[var(--muted-foreground)]">
                  <span id="police-live-market">執勤期間股市照常波動...</span>
                  <button id="btn-police-skip" class="px-2.5 py-1 rounded-md bg-[var(--secondary)] text-[var(--foreground)] font-semibold">⏩ 快速完成</button>
                </div>
              </div>`
              : sum
              ? `
              <div class="p-4 rounded-xl bg-[var(--background)] border-2 border-[var(--primary)] space-y-2 text-xs">
                <div class="flex items-center justify-between">
                  <span class="font-extrabold text-sm">📄 警政署薪資入帳通知</span>
                  <span class="font-mono font-extrabold text-base tw-up">+${formatCurrency(sum.salaryTotal)}</span>
                </div>
                <div class="text-[var(--muted-foreground)]">本次完成 <strong>${sum.daysWorked} 個交易日</strong>執勤！現金已自動匯入帳戶（目前淨資產 ${formatCurrency(engine.getNetAssets())}）。</div>
                ${
                  sum.highlights.length > 0
                    ? `<div class="pt-2 border-t border-[var(--border)] space-y-1">
                        <div class="font-bold">執勤期間市場重大通知：</div>
                        ${sum.highlights.map((h) => `<div>• ${escapeHtml(h)}</div>`).join('')}
                      </div>`
                    : ''
                }
                <div class="pt-2 flex flex-wrap gap-2">
                  <button id="btn-police-done" class="flex-1 py-2.5 rounded-xl text-sm font-bold bg-[var(--primary)] text-[var(--primary-foreground)]">收下薪水・返回股市</button>
                  <button id="btn-police-again" class="px-4 py-2.5 rounded-xl text-xs font-semibold bg-[var(--secondary)]">繼續輪班</button>
                </div>
              </div>`
              : `
              <div class="text-xs text-[var(--muted-foreground)] leading-relaxed p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
                執勤期間將專心維護治安（暫停手動看盤），您的多空留倉與房產仍隨市場波動，月底小道消息、房租收益與季底利息也會準時結算。累計已領警薪：<strong>${formatCurrency(s.totalPoliceIncome)}</strong>（共 ${s.policeDaysWorked} 日）。
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button id="btn-work-month" class="p-3.5 rounded-xl bg-[var(--primary)] text-[var(--primary-foreground)] text-left hover:opacity-90 transition">
                  <div class="text-sm font-extrabold">🚓 執勤一整個月 (20日)</div>
                  <div class="text-xs opacity-90 mt-0.5">實領月薪 <strong>+$70,000</strong>・完整巡邏動畫</div>
                </button>
                <button id="btn-work-day" class="p-3.5 rounded-xl bg-[var(--secondary)] text-[var(--foreground)] border border-[var(--border)] text-left hover:opacity-85 transition">
                  <div class="text-sm font-extrabold">👮 今日值班一天 (1日)</div>
                  <div class="text-xs text-[var(--muted-foreground)] mt-0.5">實領日薪 <strong>+$3,500</strong>・跳過今日看盤</div>
                </button>
              </div>`
          }
        </div>
      </div>`;

    const canvas = $('police-scene-canvas');
    if (canvas) {
      ui.policeAnimator = new PoliceSceneAnimator(canvas);
      if (sum) {
        ui.policeAnimator.setSpeech(`辛苦了！本次勤務完成，薪水 ${formatCurrency(sum.salaryTotal)} 已入帳！`);
      }
      ui.policeAnimator.start();
    }

    const closeBtn = $('btn-police-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        ui.policeSummary = null;
        ui.activeModal = engine.state.status === 'premarket' ? 'paper' : engine.state.status === 'postmarket' ? 'debrief' : null;
        renderAll();
      });
    }

    const workMonthBtn = $('btn-work-month');
    if (workMonthBtn) workMonthBtn.addEventListener('click', () => runPoliceShift(TRADING_DAYS_PER_MONTH));

    const workDayBtn = $('btn-work-day');
    if (workDayBtn) workDayBtn.addEventListener('click', () => runPoliceShift(1));

    const doneBtn = $('btn-police-done');
    if (doneBtn) {
      doneBtn.addEventListener('click', () => {
        ui.policeSummary = null;
        if (engine.state.status === 'postmarket') {
          engine.advanceToNextDay();
          saveGame();
          ui.activeModal = 'paper';
        } else if (engine.state.status === 'annual_settlement') {
          ui.activeModal = 'annual';
        } else if (engine.state.status === 'bankrupt') {
          ui.activeModal = 'bankrupt';
        } else {
          ui.activeModal = null;
        }
        renderAll();
      });
    }

    const againBtn = $('btn-police-again');
    if (againBtn) {
      againBtn.addEventListener('click', () => {
        ui.policeSummary = null;
        renderModals();
      });
    }
  }

  function runPoliceShift(targetDays) {
    if (ui.policeWorking) return;
    if (ui.policeTimer) {
      clearTimeout(ui.policeTimer);
      ui.policeTimer = null;
    }
    ui.policeWorking = true;
    ui.policeSkipRequested = false;
    ui.policeSummary = null;
    renderModals();

    const skipBtn = $('btn-police-skip');
    if (skipBtn) {
      skipBtn.addEventListener('click', () => {
        ui.policeSkipRequested = true;
      });
    }

    let done = 0;
    let salaryTotal = 0;
    const highlights = [];
    const stepDelayMs = targetDays === 1 ? 1400 : 210;

    const executeOne = () => {
      ui.policeTimer = null;
      if (!ui.policeWorking) return;

      const res = engine.workPoliceSingleDay();
      if (res.ok) {
        done += 1;
        salaryTotal += res.salaryEarned;
        res.events.forEach((ev) => {
          if (
            [
              'rumor',
              'interest',
              'month_end',
              'day_short_force_cover',
              'day_long_force_close',
              'rent',
              'realestate_delivery',
              'bank_policy',
              'broker_policy',
              'housing_event',
            ].includes(ev.type)
          ) {
            highlights.push(ev.text);
          }
        });

        if (ui.policeAnimator) {
          ui.policeAnimator.spawnCoin(`+$${res.salaryEarned.toLocaleString()}`);
          if (done === 1 || done % 3 === 0 || targetDays === 1) {
            ui.policeAnimator.setSpeech(pickRandom(POLICE_VIGNETTES));
          }
        }

        const progLabel = $('police-prog-label');
        const earnedLabel = $('police-earned-label');
        const progBar = $('police-prog-bar');
        const liveMkt = $('police-live-market');
        if (progLabel) progLabel.textContent = `巡邏執勤進度：第 ${done} / ${targetDays} 日 (${res.dateLabel})`;
        if (earnedLabel) earnedLabel.textContent = `+${formatCurrency(salaryTotal)}`;
        if (progBar) progBar.style.width = `${Math.round((done / targetDays) * 100)}%`;
        if (liveMkt) liveMkt.textContent = `大盤 ${res.taiex.toFixed(1)}・目前淨資產 ${formatCurrency(res.netAssets)}`;
        if (ui.gameView === 'market') {
          renderTopBar();
          renderPortfolioRibbon();
        }
      }

      const mustStop = res.stopped || done >= targetDays;
      if (mustStop) {
        ui.policeWorking = false;
        ui.policeTimer = null;
        saveGame();

        if (engine.state.status === 'bankrupt') {
          recordOutcomeToLeaderboard('bankrupt');
          ui.activeModal = 'bankrupt';
          renderAll();
          return;
        }
        if (engine.state.status === 'annual_settlement') {
          recordOutcomeToLeaderboard('settled');
          showToast(`執勤 ${done} 日實領 ${formatCurrency(salaryTotal)}，已達年度結算！`, 'success');
          ui.activeModal = 'annual';
          renderAll();
          return;
        }

        ui.policeSummary = { daysWorked: done, salaryTotal, highlights };
        renderModals();
        if (ui.policeAnimator) {
          ui.policeAnimator.setSpeech(`辛苦了！本次勤務完成，薪水 ${formatCurrency(salaryTotal)} 已入帳！`);
        }
        return;
      }

      ui.policeTimer = setTimeout(executeOne, ui.policeSkipRequested ? 12 : stepDelayMs);
    };

    if (ui.policeAnimator) ui.policeAnimator.setSpeech(pickRandom(POLICE_VIGNETTES));
    ui.policeTimer = setTimeout(executeOne, targetDays === 1 ? 850 : 260);
  }

  function renderAnnualModal(container) {
    const r = engine.state.annualReport;
    if (!r) return;
    recordOutcomeToLeaderboard('settled');

    container.innerHTML = `
      <div data-modal-scroll class="bg-[var(--card)] border border-[var(--border)] rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
          <div>
            <div class="text-xs text-[var(--muted-foreground)]">第 ${r.year} 年度（240 個交易日）正式結算・已登錄排行榜</div>
            <h2 class="text-xl sm:text-2xl font-black mt-0.5">🏆 年度成績單 ＆ 盲盒年份大揭曉！</h2>
          </div>
          <div class="flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <span class="text-2xl font-black ${twColorClass(r.returnPct)}">${escapeHtml(r.rank.grade)}</span>
            <div class="text-xs">
              <div class="font-extrabold">${escapeHtml(r.rank.title)}</div>
              <div class="text-[var(--muted-foreground)]">年度評級</div>
            </div>
          </div>
        </div>

        <p class="text-xs text-[var(--muted-foreground)]">${escapeHtml(r.rank.desc)}</p>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">期末總淨資產</div>
            <div class="text-base font-extrabold font-mono tabular-nums mt-0.5">${formatCurrency(r.endNetAssets)}</div>
            <div class="font-mono tabular-nums ${twColorClass(r.profitAmount)}">${r.profitAmount >= 0 ? '+' : ''}${formatCurrency(r.profitAmount)}</div>
          </div>
          <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">年度總報酬率</div>
            <div class="text-base font-extrabold font-mono tabular-nums mt-0.5 ${twColorClass(r.returnPct)}">${formatPct(r.returnPct)}</div>
            <div class="text-[var(--muted-foreground)]">大盤 ${formatPct(r.taiexReturnPct)}</div>
          </div>
          <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">超額報酬 (Alpha)</div>
            <div class="text-base font-extrabold font-mono tabular-nums mt-0.5 ${twColorClass(r.alphaPct)}">${formatPct(r.alphaPct)}</div>
            <div class="text-[var(--muted-foreground)]">${r.winRate !== null ? `平倉勝率 ${r.winRate.toFixed(0)}%` : '無平倉紀錄'}</div>
          </div>
          <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">租金＋警薪 / 息券費</div>
            <div class="font-mono font-bold mt-0.5 tw-up">+${formatCurrency(r.policeIncome + (r.rentIncome || 0))}</div>
            <div class="font-mono tone-warn">費 -${formatCurrency(r.interestPaid + (r.brokerFeePaid || 0))}</div>
          </div>
        </div>

        <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
          <canvas id="annual-equity-canvas" class="w-full h-[170px] block"></canvas>
        </div>

        <div class="space-y-2">
          <div class="flex flex-wrap items-baseline justify-between gap-1">
            <div class="text-xs font-extrabold">🎁 本年度 4 季真實台股歷史年份大揭曉！</div>
            <div class="text-[11px] text-[var(--muted-foreground)]">皆以前一季／前一年收盤點數為基準，僅複製該季漲跌比例</div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            ${(r.revealedQuarters || [])
              .map(
                (q) => `
              <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs space-y-1">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-extrabold">第 ${q.quarter} 季 ➔ <span class="text-[var(--link)]">${escapeHtml(q.quarterLabel)}</span></span>
                  <span class="font-mono font-bold px-1.5 py-0.5 rounded ${twBgBadgeClass(q.taiexRetPct)}">${formatPct(q.taiexRetPct)}</span>
                </div>
                <div class="font-bold">${escapeHtml(q.eraTitle)}</div>
                <p class="text-[var(--muted-foreground)] leading-relaxed">${escapeHtml(q.summary)}</p>
              </div>`
              )
              .join('')}
          </div>
        </div>

        <div class="flex flex-wrap gap-2 pt-2 border-t border-[var(--border)]">
          <button id="btn-annual-continue" class="flex-1 min-w-[200px] py-3 px-4 rounded-xl text-sm font-extrabold bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90">🔥 保留資產・挑戰第 ${r.year + 1} 年</button>
          <button id="btn-annual-leaderboard" class="py-3 px-4 rounded-xl text-xs font-bold bg-[var(--secondary)]">🏆 好友排行＆分享</button>
          <button id="btn-annual-restart" class="py-3 px-3 rounded-xl text-xs font-semibold bg-[var(--secondary)] text-[var(--muted-foreground)]">重開 (100萬)</button>
        </div>
      </div>`;

    const eqCanvas = $('annual-equity-canvas');
    if (eqCanvas) setTimeout(() => drawAnnualEquityChart(eqCanvas, r.equityCurve), 30);

    $('btn-annual-continue').addEventListener('click', () => {
      engine.continueToNextYear();
      resetDynamicRenderCaches();
      saveGame();
      ui.gameView = 'market';
      ui.activeModal = 'paper';
      showToast(`歡迎來到第 ${engine.state.year} 年！已重新打亂 4 個歷史季度！`, 'success');
      renderAll();
    });
    $('btn-annual-leaderboard').addEventListener('click', () => {
      ui.screen = 'landing';
      ui.lbTab = 'settled';
      ui.activeModal = 'friends';
      renderAll();
    });
    $('btn-annual-restart').addEventListener('click', () => {
      const mode = engine.state.gameMode || ui.selectedMode || 'normal';
      clearSavedGame(mode);
      engine.createNewGame({ mode });
      resetDynamicRenderCaches();
      saveGame(true);
      ui.gameView = 'market';
      ui.activeModal = 'paper';
      renderAll();
    });
  }

  function renderBankruptModal(container) {
    const s = engine.state;
    const net = engine.getNetAssets();
    const qObj =
      s.yearSchedule &&
      Array.isArray(s.yearSchedule.quarters) &&
      s.yearSchedule.quarters[s.quarter - 1] &&
      s.yearSchedule.quarters[s.quarter - 1].historicalQuarter;
    const curQ = qObj || { quarterLabel: '歷史季度', eraTitle: '市場劇烈波動', summary: '本次行情波動劇烈，請重新調整槓桿與風控策略。' };
    recordOutcomeToLeaderboard('bankrupt');

    container.innerHTML = `
      <div data-modal-scroll class="bg-[var(--card)] border-2 border-[var(--error)] rounded-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4">
        <div class="text-center space-y-1.5">
          <div class="text-4xl">💀</div>
          <h2 class="text-2xl font-black text-[var(--error)]">資產歸零・破產清算！</h2>
          <p class="text-xs sm:text-sm text-[var(--muted-foreground)]">${escapeHtml(s.bankruptReason || '已實現淨資產歸零，帳戶遭到強制清算。')}</p>
        </div>

        <div class="grid grid-cols-2 gap-2.5 text-xs">
          <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">清算時淨資產</div>
            <div class="text-base font-extrabold font-mono text-[var(--error)] mt-0.5">${formatCurrency(net)}</div>
          </div>
          <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)]">
            <div class="text-[var(--muted-foreground)]">存活交易日數</div>
            <div class="text-base font-extrabold font-mono mt-0.5">第 ${s.year} 年 Q${s.quarter}（共 ${s.totalDaysElapsed} 日）</div>
          </div>
        </div>

        <div class="p-3.5 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs space-y-1">
          <div class="font-bold">本季隱藏歷史年份揭曉：</div>
          <div>第 ${s.year} 年 Q${s.quarter} 對應 <strong>${escapeHtml(curQ.quarterLabel)} — ${escapeHtml(curQ.eraTitle)}</strong></div>
          <p class="text-[var(--muted-foreground)]">${escapeHtml(curQ.summary)}</p>
        </div>

        <div class="flex flex-col sm:flex-row gap-2">
          <button id="btn-bankrupt-restart" class="flex-1 py-3 rounded-xl text-sm font-extrabold bg-[var(--primary)] text-[var(--primary-foreground)]">🔄 領取 100 萬重新開市</button>
          <button id="btn-bankrupt-home" class="py-3 px-4 rounded-xl text-xs font-bold bg-[var(--secondary)]">🏆 查看好友積分</button>
        </div>
      </div>`;

    $('btn-bankrupt-restart').addEventListener('click', () => {
      const mode = engine.state.gameMode || ui.selectedMode || 'normal';
      clearSavedGame(mode);
      engine.createNewGame({ mode });
      resetDynamicRenderCaches();
      saveGame(true);
      ui.gameView = 'market';
      ui.activeModal = 'paper';
      renderAll();
    });
    $('btn-bankrupt-home').addEventListener('click', () => {
      const mode = engine.state.gameMode || ui.selectedMode || 'normal';
      clearSavedGame(mode);
      ui.screen = 'landing';
      ui.lbTab = 'bankrupt';
      ui.activeModal = 'friends';
      renderAll();
    });
  }

  // 右上角三橫線選單：Google 帳號跨裝置雲端存檔 ＋ 榜單設定 ＋ 存檔管理
  function renderLandingMenuModal(container) {
    const profile = getCurrentProfile();
    const hasSave = hasSavedGame();
    const hasNormalSave = hasSavedGame('normal');
    const hasLeekSave = hasSavedGame('leek');
    const settings = loadLeaderboardSettings();
    const totalRecs = loadLeaderboard().length;
    const cs = cloudSync
      ? cloudSync.getStatus()
      : { configured: false, configuredVia: 'none', clientId: '', isOriginSupported: false, state: 'disconnected', isConnected: false, email: '', name: '', picture: '', lastSyncedAt: 0, lastError: '' };

    const isGoogleAccount = Boolean(profile && (profile.authType === 'google' || cs.isConnected || cs.state === 'token_expired'));
    const isBusy = cs.state === 'signing_in' || cs.state === 'syncing';
    const isHttpOrigin = typeof window !== 'undefined' && window.location && /^https?:$/.test(window.location.protocol);
    const currentOrigin = isHttpOrigin ? window.location.origin : 'https://tw-stock-game.vercel.app';
    const privacyHref = isHttpOrigin ? '/privacy' : './privacy.html';
    const termsHref = isHttpOrigin ? '/terms' : './terms.html';

    const googleGIconSvg = `<svg width="16" height="16" viewBox="0 0 24 24" class="shrink-0" aria-hidden="true"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/></svg>`;

    let statusBadgeHtml = `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--secondary)] text-[var(--muted-foreground)]">未登入</span>`;
    if (cs.state === 'signing_in') {
      statusBadgeHtml = `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold border tone-badge-info">⏳ Google 驗證中…</span>`;
    } else if (cs.state === 'syncing') {
      statusBadgeHtml = `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold border tone-badge-info">🔄 雲端同步中…</span>`;
    } else if (cs.isConnected) {
      const syncClock = cs.lastSyncedAt ? ` ${formatSyncClock(cs.lastSyncedAt)}` : '';
      statusBadgeHtml = `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold border tone-badge-success">🟢 已同步${syncClock}</span>`;
    } else if (cs.state === 'token_expired') {
      statusBadgeHtml = `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold border tone-badge-warn">🟡 授權逾時・需續連</span>`;
    } else if (cs.state === 'error') {
      statusBadgeHtml = `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold border tone-badge-danger">🟠 同步異常</span>`;
    } else if (profile) {
      statusBadgeHtml = `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold border tone-badge-warn">僅本機</span>`;
    }

    const safeAvatarUrl = profile && isSafeHttpsUrl(profile.picture) ? profile.picture : '';
    const avatarHtml = safeAvatarUrl
      ? `<img src="${escapeHtml(safeAvatarUrl)}" alt="" referrerpolicy="no-referrer" class="w-9 h-9 rounded-full border border-[var(--border)] object-cover shrink-0" />`
      : `<div class="w-9 h-9 rounded-full bg-[var(--primary)]/20 border border-[var(--primary)]/40 text-[var(--primary)] font-black text-sm flex items-center justify-center shrink-0">${escapeHtml(((profile && profile.name) || 'G').slice(0, 1).toUpperCase())}</div>`;

    const setupBlockHtml = !cs.configured
      ? `<div class="p-3 rounded-xl bg-[var(--card)] border border-amber-500/35 space-y-2">
          <div class="font-bold tone-warn">⚙️ 首次啟用 Google 雲端存檔設定（只需設一次）</div>
          <ol class="list-decimal list-inside space-y-1 text-[11px] text-[var(--muted-foreground)] leading-relaxed">
            <li>前往 Google Cloud Console 啟用 <strong class="text-[var(--foreground)]">Google Drive API</strong>。</li>
            <li>建立 <strong class="text-[var(--foreground)]">OAuth 2.0 用戶端 ID（網頁應用程式）</strong>，於「已授權的 JavaScript 來源」填入：<code class="px-1 py-0.5 rounded bg-[var(--background)] tone-info select-all">${escapeHtml(currentOrigin)}</code></li>
            <li>將 <strong class="text-[var(--foreground)]">Client ID</strong> 設於 Vercel 環境變數 <code class="px-1 py-0.5 rounded bg-[var(--background)] tone-success">GOOGLE_CLIENT_ID</code>（全體玩家自動啟用），或直接貼於下方立即測試：</li>
          </ol>
          <div class="flex gap-1.5 pt-0.5">
            <input id="input-google-client-id" type="text" autocapitalize="none" autocorrect="off" spellcheck="false" value="${escapeHtml(cs.clientId)}" placeholder="貼上 xxxx.apps.googleusercontent.com" class="flex-1 min-w-0 px-2.5 py-2 rounded-lg bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)] font-mono text-[11px]" />
            <button id="btn-save-google-cid" type="button" class="px-3 py-2 rounded-lg font-bold bg-[var(--primary)] text-[var(--primary-foreground)] shrink-0 whitespace-nowrap">儲存</button>
          </div>
        </div>`
      : `<details class="pt-1">
          <summary class="text-[11px] text-[var(--muted-foreground)] cursor-pointer hover:text-[var(--foreground)] select-none">
            ✅ Google 雲端 API 已就緒（${cs.configuredVia === 'env' ? 'Vercel 環境變數' : cs.configuredVia === 'code' ? '內建設定' : '自訂 Client ID'}）
          </summary>
          <div class="mt-2 p-2.5 rounded-lg bg-[var(--card)] border border-[var(--border)] space-y-2 text-[11px]">
            <div class="text-[var(--muted-foreground)] break-all font-mono">Client ID: ${escapeHtml(cs.clientId.slice(0, 14))}…${escapeHtml(cs.clientId.slice(-28))}</div>
            ${
              cs.configuredVia === 'custom'
                ? `<div class="flex gap-1.5">
                    <input id="input-google-client-id" type="text" autocapitalize="none" autocorrect="off" spellcheck="false" value="${escapeHtml(cs.clientId)}" class="flex-1 min-w-0 px-2 py-1.5 rounded-lg bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)] font-mono text-[11px]" />
                    <button id="btn-save-google-cid" type="button" class="px-2.5 py-1.5 rounded-lg font-bold bg-[var(--secondary)] shrink-0">更新</button>
                    <button id="btn-clear-google-cid" type="button" class="px-2.5 py-1.5 rounded-lg text-[var(--error)] border border-[var(--error)]/40 shrink-0">清除</button>
                  </div>`
                : `<div class="text-[var(--muted-foreground)]">已授權來源須包含：<code class="select-all tone-info">${escapeHtml(currentOrigin)}</code></div>`
            }
          </div>
        </details>`;

    container.innerHTML = `
      <div data-modal-scroll class="modal-sheet-enter bg-[var(--card)] border border-[var(--border)] rounded-2xl max-w-lg w-full max-h-[88dvh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-5">
        <div class="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
          <div>
            <h2 class="text-lg font-black tracking-wide">選單 ＆ 雲端同步設定</h2>
            <div class="text-xs text-[var(--muted-foreground)]">Google 帳號跨裝置雲端存檔、好友榜單與開局管理</div>
          </div>
          <button id="btn-modal-close" class="px-3.5 py-1.5 rounded-full border border-[var(--border)] text-xs font-semibold hover:border-[var(--foreground)] shrink-0 whitespace-nowrap">關閉</button>
        </div>

        <!-- 1. Google 帳號一鍵登入與跨裝置雲端存檔（Google Drive appDataFolder） -->
        <div class="p-3.5 rounded-xl bg-[var(--background)] border border-[var(--border)] space-y-3 text-xs">
          <div class="flex items-center justify-between gap-2 flex-wrap">
            <div class="font-extrabold">☁️ Google 帳號跨裝置雲端存檔</div>
            ${statusBadgeHtml}
          </div>

          ${
            profile && isGoogleAccount
              ? `<div class="space-y-2.5">
                  <div class="flex items-center justify-between gap-2.5">
                    <div class="flex items-center gap-2.5 min-w-0">
                      ${avatarHtml}
                      <div class="min-w-0">
                        <div class="font-bold text-sm truncate">${escapeHtml(profile.name)}</div>
                        <div class="font-mono text-[11px] text-[var(--muted-foreground)] truncate">${escapeHtml(profile.email)}</div>
                      </div>
                    </div>
                    <button id="btn-menu-gmail-logout" type="button" class="px-2.5 py-1 rounded-lg text-[var(--muted-foreground)] hover:text-[var(--foreground)] bg-[var(--secondary)]/60 shrink-0">登出</button>
                  </div>

                  ${
                    ui.gmailEditing
                      ? `<div class="flex gap-2 pt-0.5">
                          <input id="input-nickname" type="text" maxlength="16" enterkeyhint="done" value="${escapeHtml(profile.name)}" placeholder="輸入新的顯示暱稱" class="flex-1 px-3 py-2 rounded-xl bg-[var(--card)] border border-[var(--border)] text-[var(--foreground)]" />
                          <button id="btn-save-nickname" type="button" class="px-3.5 py-2 rounded-xl font-bold bg-[var(--primary)] text-[var(--primary-foreground)] shrink-0">儲存</button>
                          <button id="btn-cancel-nickname" type="button" class="px-3 py-2 rounded-xl bg-[var(--secondary)] shrink-0">取消</button>
                        </div>`
                      : ''
                  }

                  ${
                    cs.isConnected
                      ? `<div class="flex flex-wrap gap-1.5">
                          <button id="btn-cloud-sync-now" type="button" ${isBusy ? 'disabled' : ''} class="flex-1 min-w-[115px] py-2 px-3 rounded-xl font-bold bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 disabled:opacity-50">
                            ${cs.state === 'syncing' ? '🔄 同步中…' : '☁️ 立即雙向同步'}
                          </button>
                          <button id="btn-menu-gmail-edit" type="button" class="py-2 px-3 rounded-xl font-semibold bg-[var(--secondary)] hover:opacity-85">改暱稱</button>
                          <button id="btn-google-switch" type="button" ${isBusy ? 'disabled' : ''} class="py-2 px-3 rounded-xl font-semibold bg-[var(--secondary)] hover:opacity-85">切換帳號</button>
                        </div>`
                      : `<div class="flex flex-wrap gap-1.5">
                          <button id="btn-google-reconnect" type="button" ${isBusy ? 'disabled' : ''} class="google-signin-btn flex-1 py-2.5 px-3 rounded-xl font-bold bg-white text-slate-900 hover:bg-slate-100 flex items-center justify-center gap-2 shadow-sm disabled:opacity-60">
                            ${googleGIconSvg}
                            <span>${cs.state === 'signing_in' ? '驗證中…' : '重新連線 Google 雲端同步'}</span>
                          </button>
                          <button id="btn-google-switch" type="button" ${isBusy ? 'disabled' : ''} class="py-2.5 px-3 rounded-xl font-semibold bg-[var(--secondary)] hover:opacity-85">切換帳號</button>
                        </div>`
                  }

                  <div class="grid grid-cols-2 gap-1.5 text-[11px]">
                    <div class="px-2.5 py-1.5 rounded-lg bg-[var(--card)] border border-[var(--card-border)] flex items-center justify-between">
                      <span class="text-[var(--muted-foreground)]">一般模式</span>
                      <span class="font-semibold ${hasNormalSave ? 'tone-success' : 'text-[var(--muted-foreground)]'}">${hasNormalSave ? '已建立進度' : '尚未開局'}</span>
                    </div>
                    <div class="px-2.5 py-1.5 rounded-lg bg-[var(--card)] border border-[var(--card-border)] flex items-center justify-between">
                      <span class="text-[var(--muted-foreground)]">🥬 韭留美模式</span>
                      <span class="font-semibold ${hasLeekSave ? 'tone-success' : 'text-[var(--muted-foreground)]'}">${hasLeekSave ? '已建立進度' : '尚未開局'}</span>
                    </div>
                  </div>
                </div>`
              : `<div class="space-y-2.5">
                  ${
                    profile
                      ? `<div class="p-2.5 rounded-lg border tone-panel-warn flex items-center justify-between gap-2">
                          <div class="min-w-0">
                            <div class="font-bold truncate">${escapeHtml(profile.name)} (${escapeHtml(profile.email)})</div>
                            <div class="text-[11px] opacity-85">此為舊版僅本機標記，點擊下方 Google 登入即可升級跨裝置雲端同步</div>
                          </div>
                          <button id="btn-menu-gmail-logout" type="button" class="px-2.5 py-1 rounded-lg bg-[var(--secondary)] text-[var(--foreground)] shrink-0">切回訪客</button>
                        </div>`
                      : ''
                  }
                  <button id="btn-google-signin" type="button" ${isBusy ? 'disabled' : ''} class="google-signin-btn w-full py-2.5 px-4 rounded-xl font-bold bg-white text-slate-900 hover:bg-slate-100 active:scale-[0.99] transition flex items-center justify-center gap-2.5 shadow-sm cursor-pointer disabled:opacity-60">
                    ${googleGIconSvg}
                    <span>${cs.state === 'signing_in' ? '正在連線 Google 帳號…' : '使用 Google 帳號登入並雲端同步'}</span>
                  </button>
                  <div class="text-[11px] text-[var(--muted-foreground)] leading-relaxed">
                    登入後自動將「一般模式、韭留美模式與好友榜單」存於您個人 Google 雲端硬碟專屬隱藏區（<code class="text-[var(--foreground)]">appDataFolder</code>），手機與電腦無縫接續，本遊戲無法存取您雲端中的其他檔案。
                  </div>
                </div>`
          }

          ${
            cs.lastError
              ? `<div class="px-2.5 py-2 rounded-lg border tone-panel-danger text-[11px] leading-relaxed">⚠️ ${escapeHtml(cs.lastError)}</div>`
              : ''
          }
          ${
            !cs.isOriginSupported
              ? `<div class="px-2.5 py-2 rounded-lg border tone-panel-info text-[11px] leading-relaxed">💡 目前以本機離線檔案開啟，Google OAuth 將於正式網站（HTTPS）自動啟用，本機存檔照常運作。</div>`
              : ''
          }

          ${setupBlockHtml}
        </div>

        <!-- 2. 榜單設定 -->
        <div class="p-3.5 rounded-xl bg-[var(--background)] border border-[var(--border)] space-y-3 text-xs">
          <div class="flex items-center justify-between">
            <span class="font-extrabold">🏆 榜單設定</span>
            <span class="text-[var(--muted-foreground)]">目前已收錄 ${totalRecs} 筆積分</span>
          </div>

          <div class="space-y-1.5">
            <label class="block text-[var(--muted-foreground)]">好友積分排序依據</label>
            <div class="grid grid-cols-3 gap-1.5">
              ${[
                { k: 'netAssets', lbl: '最終淨資產' },
                { k: 'returnPct', lbl: '總報酬率 %' },
                { k: 'days', lbl: '存活交易日' },
              ]
                .map(
                  (o) =>
                    `<button data-sort="${o.k}" class="btn-lb-sort py-1.5 rounded-lg font-semibold border ${
                      settings.sortBy === o.k
                        ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)]'
                        : 'bg-[var(--card)] border-[var(--border)] text-[var(--muted-foreground)]'
                    }">${o.lbl}</button>`
                )
                .join('')}
            </div>
          </div>

          <div class="space-y-1.5">
            <label class="block text-[var(--muted-foreground)]">好友頁預設顯示分類</label>
            <div class="grid grid-cols-3 gap-1.5">
              ${[
                { k: 'all', lbl: '全部紀錄' },
                { k: 'settled', lbl: '僅年度結算' },
                { k: 'bankrupt', lbl: '僅破產紀錄' },
              ]
                .map(
                  (o) =>
                    `<button data-deftab="${o.k}" class="btn-lb-deftab py-1.5 rounded-lg font-semibold border ${
                      settings.defaultTab === o.k
                        ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)]'
                        : 'bg-[var(--card)] border-[var(--border)] text-[var(--muted-foreground)]'
                    }">${o.lbl}</button>`
                )
                .join('')}
            </div>
          </div>

          <label class="flex items-center justify-between gap-3 pt-1 cursor-pointer">
            <span>破產清算時自動登錄至榜單</span>
            <input id="chk-include-bankrupt" type="checkbox" ${settings.includeBankrupt ? 'checked' : ''} class="w-4 h-4 accent-[var(--primary)]" />
          </label>

          <div class="grid grid-cols-2 gap-2 pt-2 border-t border-[var(--card-border)]">
            <button id="btn-menu-share" class="py-2 rounded-xl font-semibold bg-[var(--secondary)] hover:opacity-85">📤 分享我的戰績碼</button>
            <button id="btn-menu-import" class="py-2 rounded-xl font-semibold bg-[var(--secondary)] hover:opacity-85">📥 新增／匯入好友</button>
          </div>

          ${
            totalRecs > 0
              ? `<button id="btn-menu-clear-lb" class="w-full py-2 rounded-xl text-xs font-semibold border border-[var(--error)]/50 text-[var(--error)] hover:bg-[var(--error)]/10">清除全部榜單紀錄 (${totalRecs})</button>`
              : ''
          }
        </div>

        <!-- 3. 存檔與開局管理 -->
        <div class="p-3.5 rounded-xl bg-[var(--background)] border border-[var(--border)] space-y-2 text-xs">
          <div class="font-extrabold">🎮 遊戲存檔管理</div>
          <div class="text-[var(--muted-foreground)]">
            目前模式（${ui.selectedMode === 'leek' ? '🥬 韭留美模式' : '一般模式'}）狀態：${hasSave ? '✅ 有進行中的交易存檔（按「開市」將自動續玩）' : '尚未開局（按「開市」即領取 100 萬展開第 1 年）'}
          </div>
          ${
            hasSave
              ? `<button id="btn-menu-reset-save" class="w-full py-2 rounded-xl font-bold bg-[var(--secondary)] hover:opacity-85">放棄目前模式存檔・重新開新局 (100萬)</button>`
              : ''
          }
        </div>

        <div class="pt-1 flex items-center justify-center gap-3 text-[11px] text-[var(--muted-foreground)]">
          <a href="${privacyHref}" target="_blank" rel="noopener noreferrer" class="hover:text-[var(--foreground)] underline-offset-2 hover:underline">隱私權政策</a>
          <span>・</span>
          <a href="${termsHref}" target="_blank" rel="noopener noreferrer" class="hover:text-[var(--foreground)] underline-offset-2 hover:underline">服務條款</a>
        </div>
      </div>`;

    $('btn-modal-close').addEventListener('click', () => {
      ui.gmailEditing = false;
      ui.activeModal = ui.screen === 'game' && engine.state && engine.state.status === 'premarket' ? 'paper' : null;
      renderModals();
    });

    const handleGoogleAuthFlow = async (mode) => {
      if (!cloudSync) {
        showToast('雲端同步模組未載入', 'error');
        return;
      }
      const st = cloudSync.getStatus();
      if (!st.configured) {
        const cidInput = $('input-google-client-id');
        if (cidInput) {
          cidInput.focus();
          showToast('請先於下方填入 Google OAuth Client ID 並點「儲存」', 'warn');
        } else {
          showToast('尚未設定 Google OAuth Client ID', 'error');
        }
        return;
      }
      const res = mode === 'reconnect'
        ? await cloudSync.reconnect(profile ? profile.email : '')
        : await cloudSync.signIn({ prompt: 'select_account' });
      if (res.ok) {
        // 若正在進行中的訪客局剛綁定全新空白雲端帳號，順手把目前盤中進度立即備份上雲
        if (ui.sessionActive && engine.state) {
          const activeMode = engine.state.gameMode || ui.selectedMode || 'normal';
          const alreadyHasSlot = Boolean(safeGetLS(getSaveKeyForCurrentUser(activeMode)));
          if (!alreadyHasSlot) {
            saveGame(true);
          }
        }
        syncLandingResetButton();
        if (ui.screen === 'game') renderAll();
        else renderModals();
        showToast(res.message, 'success');
      } else {
        showToast(res.message || 'Google 登入失敗', 'error');
        renderModals();
      }
    };

    const signInBtn = $('btn-google-signin');
    if (signInBtn) signInBtn.addEventListener('click', () => handleGoogleAuthFlow('signin'));

    const switchBtn = $('btn-google-switch');
    if (switchBtn) switchBtn.addEventListener('click', () => handleGoogleAuthFlow('signin'));

    const reconnectBtn = $('btn-google-reconnect');
    if (reconnectBtn) reconnectBtn.addEventListener('click', () => handleGoogleAuthFlow('reconnect'));

    const syncNowBtn = $('btn-cloud-sync-now');
    if (syncNowBtn && cloudSync) {
      syncNowBtn.addEventListener('click', async () => {
        if (ui.sessionActive && engine.state) saveGame(true);
        const res = await cloudSync.syncNow();
        showToast(res.message, res.ok ? 'success' : 'error');
        syncLandingResetButton();
        if (ui.screen === 'game') renderAll();
        else renderModals();
      });
    }

    const saveCidBtn = $('btn-save-google-cid');
    if (saveCidBtn && cloudSync) {
      saveCidBtn.addEventListener('click', () => {
        const val = ($('input-google-client-id').value || '').trim();
        const res = cloudSync.setCustomClientId(val);
        showToast(res.message, res.ok ? 'success' : 'error');
        if (res.ok) renderModals();
      });
    }

    const clearCidBtn = $('btn-clear-google-cid');
    if (clearCidBtn && cloudSync) {
      clearCidBtn.addEventListener('click', () => {
        cloudSync.clearCustomClientId();
        showToast('已清除自訂 Google Client ID', 'info');
        renderModals();
      });
    }

    const editBtn = $('btn-menu-gmail-edit');
    if (editBtn) {
      editBtn.addEventListener('click', () => {
        ui.gmailEditing = true;
        renderModals();
        const inp = $('input-nickname');
        if (inp) inp.focus();
      });
    }

    const cancelNameBtn = $('btn-cancel-nickname');
    if (cancelNameBtn) {
      cancelNameBtn.addEventListener('click', () => {
        ui.gmailEditing = false;
        renderModals();
      });
    }

    const saveNameBtn = $('btn-save-nickname');
    const nickInput = $('input-nickname');
    if (saveNameBtn && profile) {
      const doSaveNick = () => {
        const rawName = ($('input-nickname').value || '').trim().slice(0, 16);
        if (!rawName) {
          showToast('請輸入有效的顯示暱稱', 'error');
          return;
        }
        const profiles = loadProfiles();
        profiles[profile.email] = {
          ...profile,
          name: rawName,
          customName: true,
          updatedAt: Date.now(),
        };
        saveProfiles(profiles);
        ui.gmailEditing = false;
        const connected = Boolean(cloudSync && cloudSync.getStatus().isConnected);
        if (cloudSync) cloudSync.scheduleUpload(true);
        showToast(connected ? `✅ 暱稱已更新為「${rawName}」並同步至雲端` : `✅ 暱稱已更新為「${rawName}」（已儲存於本機）`, 'success');
        if (ui.screen === 'game') renderTopBar();
        renderModals();
      };
      saveNameBtn.addEventListener('click', doSaveNick);
      if (nickInput) {
        nickInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            doSaveNick();
          }
        });
      }
    }

    const logoutBtn = $('btn-menu-gmail-logout');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', () => {
        if (cloudSync) cloudSync.signOut();
        setActiveEmail('');
        ui.gmailEditing = false;
        syncLandingResetButton();
        showToast('已登出並切換為訪客模式（本機進度已保留）', 'info');
        if (ui.screen === 'game') renderTopBar();
        renderModals();
      });
    }

    container.querySelectorAll('.btn-lb-sort').forEach((b) => {
      b.addEventListener('click', () => {
        const next = { ...loadLeaderboardSettings(), sortBy: b.dataset.sort };
        saveLeaderboardSettings(next);
        renderModals();
      });
    });

    container.querySelectorAll('.btn-lb-deftab').forEach((b) => {
      b.addEventListener('click', () => {
        const next = { ...loadLeaderboardSettings(), defaultTab: b.dataset.deftab };
        saveLeaderboardSettings(next);
        ui.lbTab = next.defaultTab;
        renderModals();
      });
    });

    $('chk-include-bankrupt').addEventListener('change', (e) => {
      const next = { ...loadLeaderboardSettings(), includeBankrupt: Boolean(e.target.checked) };
      saveLeaderboardSettings(next);
      showToast(next.includeBankrupt ? '已開啟：破產紀錄自動登錄榜單' : '已關閉：破產紀錄不登錄榜單', 'info');
    });

    $('btn-menu-share').addEventListener('click', () => {
      ui.activeModal = 'share_code';
      renderModals();
    });
    $('btn-menu-import').addEventListener('click', () => {
      ui.activeModal = 'import_friend';
      renderModals();
    });

    const clearLbBtn = $('btn-menu-clear-lb');
    if (clearLbBtn) {
      clearLbBtn.addEventListener('click', () => {
        if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
          if (!window.confirm(`確定要清除全部 ${totalRecs} 筆榜單紀錄嗎？（若已登入雲端，其他裝置亦會同步清除）`)) return;
        }
        saveLeaderboardClearedAt(Date.now());
        saveLeaderboardDeletedIds([]);
        saveLeaderboard([]);
        showToast('已清除全部榜單紀錄', 'info');
        renderModals();
      });
    }

    const resetSaveBtn = $('btn-menu-reset-save');
    if (resetSaveBtn) {
      resetSaveBtn.addEventListener('click', () => {
        const modeLabel = ui.selectedMode === 'leek' ? '韭留美模式' : '一般模式';
        if (typeof window !== 'undefined' && typeof window.confirm === 'function') {
          if (!window.confirm(`確定要放棄目前「${modeLabel}」存檔，重新以 $1,000,000 開始第 1 年嗎？`)) return;
        }
        clearSavedGame();
        ui.activeModal = null;
        enterGameFromLanding(true);
      });
    }
  }

  // 「好友」按鈕彈窗：檢視好友積分排行榜
  function renderFriendsModal(container) {
    const settings = loadLeaderboardSettings();
    const curEmail = getActiveEmail();
    let records = loadLeaderboard();

    if (ui.lbTab === 'settled') records = records.filter((r) => r.status === 'settled');
    else if (ui.lbTab === 'bankrupt') records = records.filter((r) => r.status === 'bankrupt');

    records.sort((a, b) => {
      if (settings.sortBy === 'returnPct') return b.returnPct - a.returnPct;
      if (settings.sortBy === 'days') return (b.days || 0) - (a.days || 0);
      if (a.status !== b.status) return a.status === 'settled' ? -1 : 1;
      return b.netAssets - a.netAssets;
    });

    const sortLabel =
      settings.sortBy === 'returnPct' ? '總報酬率' : settings.sortBy === 'days' ? '存活天數' : '最終淨資產積分';

    container.innerHTML = `
      <div data-modal-scroll class="modal-sheet-enter bg-[var(--card)] border border-[var(--border)] rounded-2xl max-w-xl w-full max-h-[88dvh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4">
        <div class="flex items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
          <div>
            <h2 class="text-lg font-black tracking-wide">好友積分榜</h2>
            <div class="text-xs text-[var(--muted-foreground)]">目前依「${sortLabel}」排序（可由右上角 ☰ 選單調整榜單設定）</div>
          </div>
          <button id="btn-modal-close" class="px-3.5 py-1.5 rounded-full border border-[var(--border)] text-xs font-semibold hover:border-[var(--foreground)]">關閉</button>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex gap-1.5">
            ${[
              { k: 'all', lbl: '全部' },
              { k: 'settled', lbl: '🏆 年度結算' },
              { k: 'bankrupt', lbl: '💀 破產紀錄' },
            ]
              .map(
                (t) =>
                  `<button data-tab="${t.k}" class="btn-friends-tab px-3 py-1.5 rounded-full text-xs font-semibold border ${
                    ui.lbTab === t.k
                      ? 'bg-[var(--primary)] text-[var(--primary-foreground)] border-[var(--primary)]'
                      : 'bg-[var(--background)] border-[var(--border)] text-[var(--muted-foreground)]'
                  }">${t.lbl}</button>`
              )
              .join('')}
          </div>

          <div class="flex gap-1.5">
            <button id="btn-friends-share" class="px-3 py-1.5 rounded-full text-xs font-semibold bg-[var(--secondary)]">📤 分享戰績</button>
            <button id="btn-friends-import" class="px-3 py-1.5 rounded-full text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)]">📥 新增好友</button>
          </div>
        </div>

        ${
          records.length === 0
            ? `<div class="p-8 rounded-xl text-center bg-[var(--background)] border border-[var(--border)] space-y-2">
                <div class="text-sm font-bold">目前尚無好友積分紀錄</div>
                <div class="text-xs text-[var(--muted-foreground)] leading-relaxed">
                  完成年度結算（或破產清算）後會自動登錄你的積分；<br/>亦可點右上「📥 新增好友」貼上好友的戰績碼一起比積分！
                </div>
              </div>`
            : `<div class="space-y-2">
                ${records
                  .map((r, idx) => {
                    const isMe = Boolean(r.isSelf || (curEmail && r.email === curEmail));
                    const isBankrupt = r.status === 'bankrupt';
                    const rankBadge = idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`;
                    return `
                    <div class="p-3 rounded-xl bg-[var(--background)] border ${isMe ? 'border-[var(--primary)]' : 'border-[var(--border)]'} flex items-center justify-between gap-2.5 text-xs">
                      <div class="flex items-center gap-2.5 min-w-0">
                        <span class="w-7 text-center font-black text-sm shrink-0">${rankBadge}</span>
                        <div class="min-w-0">
                          <div class="flex items-center gap-1.5 flex-wrap">
                            <span class="font-extrabold truncate">${escapeHtml(r.name)}</span>
                            ${isMe ? '<span class="px-1.5 py-0.5 rounded-full bg-[var(--primary)] text-[var(--primary-foreground)] font-bold">我</span>' : ''}
                            <span class="px-1.5 py-0.5 rounded-full font-semibold ${isBankrupt ? 'tw-down-bg' : 'tw-up-bg'}">${isBankrupt ? `💀 第${r.days}日破產` : `🏆 第${r.year}年・${escapeHtml(r.grade)}`}</span>
                          </div>
                          <div class="text-[var(--muted-foreground)] mt-0.5 truncate font-mono">${escapeHtml(r.email)}・${escapeHtml(r.title)}</div>
                        </div>
                      </div>
                      <div class="flex items-center gap-2 shrink-0">
                        <div class="text-right font-mono tabular-nums">
                          <div class="font-black text-sm ${isBankrupt ? 'text-[var(--error)]' : ''}">${formatCurrency(r.netAssets)}</div>
                          <div class="font-semibold ${twColorClass(r.returnPct)}">${formatPct(r.returnPct)}</div>
                        </div>
                        <button type="button" data-del-id="${escapeHtml(r.id)}" title="刪除此筆紀錄" aria-label="刪除此筆紀錄" class="btn-del-friend w-7 h-7 rounded-full flex items-center justify-center text-[var(--muted-foreground)] hover:text-[var(--error)]">×</button>
                      </div>
                    </div>`;
                  })
                  .join('')}
              </div>`
        }
      </div>`;

    $('btn-modal-close').addEventListener('click', () => {
      ui.activeModal = null;
      renderModals();
    });
    container.querySelectorAll('.btn-friends-tab').forEach((b) => {
      b.addEventListener('click', () => {
        ui.lbTab = b.dataset.tab;
        renderModals();
      });
    });
    $('btn-friends-share').addEventListener('click', () => {
      ui.activeModal = 'share_code';
      renderModals();
    });
    $('btn-friends-import').addEventListener('click', () => {
      ui.activeModal = 'import_friend';
      renderModals();
    });
    container.querySelectorAll('.btn-del-friend').forEach((b) => {
      b.addEventListener('click', () => {
        const delId = b.dataset.delId;
        if (delId) {
          const deleted = loadLeaderboardDeletedIds();
          deleted.push(delId);
          saveLeaderboardDeletedIds(deleted);
        }
        const next = loadLeaderboard().filter((x) => x.id !== delId);
        saveLeaderboard(next);
        renderModals();
      });
    });
  }

  // 分享我的戰績碼彈窗
  function renderShareCodeModal(container) {
    const profile = getCurrentProfile();
    const email = profile ? profile.email : 'guest@local';
    const myRecs = loadLeaderboard()
      .filter((r) => r.isSelf || (profile && r.email === profile.email))
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'settled' ? -1 : 1;
        return (Number(b.netAssets) || 0) - (Number(a.netAssets) || 0);
      });
    const bestRec = myRecs[0] || {
      name: profile ? profile.name : '訪客投資人',
      email,
      status: engine.state && engine.state.status === 'bankrupt' ? 'bankrupt' : 'settled',
      year: engine.state ? engine.state.year : 1,
      days: engine.state ? engine.state.totalDaysElapsed : 0,
      netAssets: engine.state ? engine.getNetAssets() : INITIAL_CASH,
      returnPct: engine.state ? ((engine.getNetAssets() - INITIAL_CASH) / INITIAL_CASH) * 100 : 0,
      grade: '進行中',
      title: '即時資產快照',
    };
    const code = encodeShareCode(bestRec);

    container.innerHTML = `
      <div data-modal-scroll class="bg-[var(--card)] border border-[var(--border)] rounded-2xl max-w-lg w-full p-5 shadow-2xl space-y-3.5">
        <div class="flex items-center justify-between">
          <h2 class="text-base font-extrabold">📤 分享我的戰績碼給好友</h2>
          <button id="btn-modal-close" class="px-2.5 py-1 rounded-lg text-xs bg-[var(--secondary)]">關閉</button>
        </div>
        <div class="text-xs text-[var(--muted-foreground)]">
          複製下方專屬戰績碼傳給好友，好友在首頁點「新增／匯入好友」貼上即可與你比較最終結算或破產紀錄！
        </div>
        <div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs space-y-1">
          <div class="font-bold">${escapeHtml(bestRec.name)} (${escapeHtml(bestRec.email)})</div>
          <div class="font-mono">資產 ${formatCurrency(bestRec.netAssets)} (${formatPct(bestRec.returnPct)})・${bestRec.status === 'bankrupt' ? '💀 破產' : `🏆 ${escapeHtml(bestRec.title)}`}</div>
        </div>
        <textarea id="share-code-text" readonly rows="3" class="w-full p-2.5 rounded-xl text-xs font-mono bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)]">${escapeHtml(code)}</textarea>
        <button id="btn-copy-code" class="w-full py-2.5 rounded-xl text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)]">📋 一鍵複製戰績碼</button>
      </div>`;

    $('btn-modal-close').addEventListener('click', () => {
      ui.activeModal = null;
      renderModals();
    });
    $('btn-copy-code').addEventListener('click', () => {
      const ta = $('share-code-text');
      if (!ta) return;
      ta.select();
      const legacyCopy = () => {
        try {
          const ok = document.execCommand('copy');
          showToast(ok ? '✅ 已複製戰績碼，快傳給好友 PK！' : '請手動選取上方文字複製', ok ? 'success' : 'warn');
        } catch {
          showToast('請手動選取上方文字複製', 'warn');
        }
      };
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard
          .writeText(ta.value)
          .then(() => showToast('✅ 已複製戰績碼，快傳給好友 PK！', 'success'))
          .catch(legacyCopy);
      } else {
        legacyCopy();
      }
    });
  }

  // 匯入好友戰績碼或手動新增好友 PK 彈窗
  function renderImportFriendModal(container) {
    container.innerHTML = `
      <div data-modal-scroll class="bg-[var(--card)] border border-[var(--border)] rounded-2xl max-w-lg w-full p-5 shadow-2xl space-y-4">
        <div class="flex items-center justify-between">
          <h2 class="text-base font-extrabold">📥 新增／匯入好友成績 PK</h2>
          <button id="btn-modal-close" class="px-2.5 py-1 rounded-lg text-xs bg-[var(--secondary)]">關閉</button>
        </div>

        <div class="space-y-2">
          <div class="text-xs font-bold">方式一：貼上好友的戰績分享碼（TWSTK:...）</div>
          <textarea id="import-code-input" rows="3" placeholder="在此貼上 TWSTK: 開頭的好友戰績碼..." class="w-full p-2.5 rounded-xl text-xs font-mono bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)]"></textarea>
          <button id="btn-do-import-code" class="w-full py-2 rounded-xl text-xs font-bold bg-[var(--primary)] text-[var(--primary-foreground)]">匯入戰績碼至排行榜</button>
        </div>

        <div class="pt-3 border-t border-[var(--border)] space-y-2">
          <div class="text-xs font-bold">方式二：手動登錄好友 Gmail 與成績</div>
          <div class="grid grid-cols-2 gap-2 text-xs">
            <input id="manual-f-name" type="text" maxlength="20" placeholder="好友暱稱" class="px-2.5 py-2 rounded-lg bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)]" />
            <input id="manual-f-email" type="email" maxlength="40" placeholder="friend@gmail.com" class="px-2.5 py-2 rounded-lg bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)]" />
            <input id="manual-f-net" type="number" placeholder="最終淨資產 (例 1500000)" class="px-2.5 py-2 rounded-lg bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)]" />
            <select id="manual-f-status" class="px-2.5 py-2 rounded-lg bg-[var(--background)] border border-[var(--border)] text-[var(--foreground)]">
              <option value="settled">🏆 年度結算</option>
              <option value="bankrupt">💀 破產紀錄</option>
            </select>
          </div>
          <button id="btn-do-manual-friend" class="w-full py-2 rounded-xl text-xs font-semibold bg-[var(--secondary)]">新增好友至排行榜</button>
        </div>
      </div>`;

    $('btn-modal-close').addEventListener('click', () => {
      ui.activeModal = null;
      renderModals();
    });

    $('btn-do-import-code').addEventListener('click', () => {
      const rec = decodeShareCode($('import-code-input').value);
      if (!rec) {
        showToast('戰績碼格式無效，請確認以 TWSTK: 開頭並完整複製', 'error');
        return;
      }
      const list = loadLeaderboard();
      list.unshift(rec);
      saveLeaderboard(list);
      ui.activeModal = 'friends';
      showToast(`✅ 已匯入好友「${rec.name}」的積分！`, 'success');
      renderAll();
    });

    $('btn-do-manual-friend').addEventListener('click', () => {
      const name = ($('manual-f-name').value || '').trim().slice(0, 20);
      const email = ($('manual-f-email').value || '').trim().slice(0, 40);
      const net = Number($('manual-f-net').value);
      const status = $('manual-f-status').value === 'bankrupt' ? 'bankrupt' : 'settled';
      if (!name || !Number.isFinite(net) || Math.abs(net) > 1e15) {
        showToast('請輸入好友暱稱與有效淨資產數字', 'error');
        return;
      }
      const retPct = ((net - INITIAL_CASH) / INITIAL_CASH) * 100;
      const list = loadLeaderboard();
      const nowTs = Date.now();
      list.unshift({
        id: `man_${nowTs}_${Math.random().toString(36).slice(2, 6)}`,
        name,
        email: email || `${name}@gmail.com`.slice(0, 40),
        status,
        year: 1,
        days: status === 'bankrupt' ? 80 : 240,
        netAssets: Math.round(net),
        returnPct: Number(retPct.toFixed(2)),
        grade: status === 'bankrupt' ? '💀' : getInvestorRank(retPct, retPct, 0, 10).grade,
        title: status === 'bankrupt' ? '破產清算' : getInvestorRank(retPct, retPct, 0, 10).title,
        updatedAt: '手動登錄',
        updatedAtMs: nowTs,
        savedAt: nowTs,
      });
      saveLeaderboard(list);
      ui.activeModal = 'friends';
      showToast(`✅ 已將好友「${name}」加入積分榜！`, 'success');
      renderAll();
    });
  }

  // ---------------- 獨立個股頁「往右滑動返回」手勢偵測 ----------------

  function bindSwipeBackGesture() {
    const stockView = $('view-stock');
    const indicator = $('swipe-back-indicator');
    if (!stockView) return;

    let startX = 0;
    let startY = 0;
    let dragging = false;
    let currentDx = 0;

    stockView.addEventListener(
      'touchstart',
      (e) => {
        if (ui.screen !== 'game' || ui.gameView !== 'stock' || ui.activeModal) return;
        const tag = (e.target.tagName || '').toLowerCase();
        if (tag === 'canvas' || tag === 'input' || tag === 'textarea' || tag === 'select') return;
        if (e.touches.length !== 1) return;
        // 避開 iOS Safari 左邊緣系統返回手勢區（clientX < 24px）
        if (e.touches[0].clientX < 24) return;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        dragging = true;
        currentDx = 0;
      },
      { passive: true }
    );

    stockView.addEventListener(
      'touchmove',
      (e) => {
        if (!dragging || e.touches.length !== 1) return;
        const dx = e.touches[0].clientX - startX;
        const dy = e.touches[0].clientY - startY;
        if (dx > 12 && Math.abs(dx) > Math.abs(dy) * 1.35) {
          currentDx = Math.min(160, dx);
          stockView.style.transform = `translateX(${currentDx * 0.45}px)`;
          if (indicator) indicator.classList.toggle('hidden', currentDx < 45);
        } else if (Math.abs(dy) > 20 && currentDx === 0) {
          dragging = false;
        }
      },
      { passive: true }
    );

    const finishSwipe = () => {
      if (!dragging) return;
      dragging = false;
      stockView.style.transform = '';
      if (indicator) indicator.classList.add('hidden');
      if (currentDx >= 70) {
        backToMarketPage();
      }
      currentDx = 0;
    };

    stockView.addEventListener('touchend', finishSwipe, { passive: true });
    stockView.addEventListener('touchcancel', finishSwipe, { passive: true });
  }

  function renderConfirmResetModal(container) {
    const modeLabel = ui.selectedMode === 'leek' ? '🥬 韭留美模式' : '一般模式';
    const info = peekSavedGameSummary(ui.selectedMode);
    container.innerHTML = `
      <div data-modal-scroll class="modal-sheet-enter bg-[var(--card)] border border-[var(--border)] rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4">
        <div class="space-y-1">
          <h2 class="text-lg font-black">🔄 重製遊戲進度（${modeLabel}）</h2>
          <div class="text-xs text-[var(--muted-foreground)] leading-relaxed">
            確定要放棄目前「${modeLabel}」存檔，重新以 <strong>$1,000,000</strong> 展開全新第 1 年嗎？
          </div>
        </div>
        ${
          info
            ? `<div class="p-3 rounded-xl bg-[var(--background)] border border-[var(--border)] text-xs space-y-1">
                <div class="text-[var(--muted-foreground)]">目前保存進度</div>
                <div class="font-bold">${escapeHtml(info.dateLabel)}・${escapeHtml(info.clock)}</div>
                <div class="font-mono text-[var(--muted-foreground)]">現金 ${formatCurrency(info.cash)}${info.debt > 0 ? ` ｜ 負債 ${formatCurrency(info.debt)}` : ''}</div>
              </div>`
            : ''
        }
        <div class="flex gap-2 pt-1">
          <button id="btn-reset-cancel" class="flex-1 py-2.5 rounded-xl text-xs font-semibold bg-[var(--secondary)] text-[var(--foreground)]">取消（保留進度）</button>
          <button id="btn-reset-confirm" class="flex-1 py-2.5 rounded-xl text-xs font-bold tw-limit-up">確定重製遊戲</button>
        </div>
      </div>`;

    $('btn-reset-cancel').addEventListener('click', () => {
      ui.activeModal = null;
      renderModals();
    });
    $('btn-reset-confirm').addEventListener('click', () => {
      clearSavedGame(ui.selectedMode);
      ui.sessionActive = false;
      ui.activeModal = null;
      syncLandingResetButton();
      showToast(`已重製「${modeLabel}」進度，重新以 100 萬展開第 1 年！`, 'info');
      enterGameFromLanding(true);
    });
  }

  // ---------------- 全域事件綁定 ----------------

  function bindEvents() {
    // 初始首頁按鈕：開市（單點繼續遊戲）、旁附返回重製鈕（重製遊戲）、模式切換（一般 ⇄ 韭留美）、好友積分、右上角三橫線選單
    $('btn-landing-open-market').addEventListener('click', () => enterGameFromLanding(false));
    const resetBtn = $('btn-landing-reset');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        if (!hasSavedGame(ui.selectedMode)) return;
        ui.activeModal = 'confirm_reset';
        renderModals();
      });
    }
    const modeNormalBtn = $('btn-mode-normal');
    const modeLeekBtn = $('btn-mode-leek');
    if (modeNormalBtn) {
      modeNormalBtn.addEventListener('click', () => {
        ui.selectedMode = 'normal';
        syncLandingResetButton();
      });
    }
    if (modeLeekBtn) {
      modeLeekBtn.addEventListener('click', () => {
        ui.selectedMode = 'leek';
        syncLandingResetButton();
      });
    }
    $('btn-landing-friends').addEventListener('click', () => {
      ui.lbTab = loadLeaderboardSettings().defaultTab;
      ui.activeModal = 'friends';
      renderModals();
    });
    $('btn-landing-menu').addEventListener('click', () => {
      ui.gmailEditing = false;
      ui.activeModal = 'landing_menu';
      renderModals();
    });

    // 主遊戲頂部按鈕與 6 大 NPC 入口
    $('btn-go-home').addEventListener('click', goToLandingScreen);
    $('btn-open-paper').addEventListener('click', () => {
      ui.activeModal = 'paper';
      renderModals();
    });
    $('btn-open-rumors').addEventListener('click', () => {
      ui.activeModal = 'rumors';
      renderModals();
    });
    $('btn-open-broker').addEventListener('click', () => {
      ui.activeModal = 'broker';
      renderModals();
    });
    $('btn-open-bank').addEventListener('click', () => {
      ui.activeModal = 'bank';
      renderModals();
    });
    const reBtn = $('btn-open-realestate');
    if (reBtn) {
      reBtn.addEventListener('click', () => {
        ui.activeModal = 'realestate';
        renderModals();
      });
    }
    $('btn-open-police').addEventListener('click', () => {
      ui.policeSummary = null;
      ui.activeModal = 'police';
      renderModals();
    });
    const topAccountPill = $('top-account-pill');
    if (topAccountPill) {
      topAccountPill.addEventListener('click', () => {
        ui.gmailEditing = false;
        ui.activeModal = 'landing_menu';
        renderModals();
      });
    }
    $('btn-open-guide').addEventListener('click', () => {
      ui.activeModal = 'guide';
      renderModals();
    });

    // 時鐘與倍速控制（僅更新頂欄與主迴圈，不觸發全頁重建）
    const togglePause = () => {
      ui.paused = !ui.paused;
      saveGame();
      renderTopBar();
      renderStockTopClock();
      syncMainLoop();
    };
    $('btn-pause').addEventListener('click', togglePause);
    $('btn-stock-pause').addEventListener('click', togglePause);

    const setSpeed = (spd) => {
      ui.speed = spd;
      ui.paused = false;
      renderTopBar();
      renderStockTopClock();
      syncMainLoop();
    };
    [1, 3, 10].forEach((spd) => {
      $(`btn-speed-${spd}`).addEventListener('click', () => setSpeed(spd));
      const stockSpdBtn = $(`btn-stock-speed-${spd}`);
      if (stockSpdBtn) stockSpdBtn.addEventListener('click', () => setSpeed(spd));
    });

    $('btn-skip-close').addEventListener('click', () => {
      if (ui.policeWorking) return;
      if (engine.state.status === 'premarket') {
        engine.startTradingDay();
        flushEngineTickAlerts();
        if (engine.state.status === 'bankrupt') {
          recordOutcomeToLeaderboard('bankrupt');
          ui.activeModal = 'bankrupt';
          saveGame();
          renderAll();
          return;
        }
      }
      if (engine.state.status === 'trading') {
        const res = engine.skipToMarketClose();
        flushEngineTickAlerts();
        saveGame();
        if (res && res.bankrupt) {
          recordOutcomeToLeaderboard('bankrupt');
          ui.activeModal = 'bankrupt';
        } else if (engine.state.status === 'annual_settlement') {
          recordOutcomeToLeaderboard('settled');
          ui.activeModal = 'annual';
        } else {
          ui.activeModal = 'debrief';
        }
        renderAll();
      } else if (engine.state.status === 'postmarket') {
        ui.activeModal = 'debrief';
        renderModals();
      }
    });

    // 大盤卡片模式與開盤鈕
    $('btn-home-taiex-intraday').addEventListener('click', () => {
      ui.homeTaiexMode = 'intraday';
      renderHomeTaiexCard();
    });
    $('btn-home-taiex-kline').addEventListener('click', () => {
      ui.homeTaiexMode = 'kline';
      renderHomeTaiexCard();
    });
    $('btn-home-start-day').addEventListener('click', handleStartTradingDay);

    // 15 檔分頁與「列表／折線圖」切換鈕＋卡片事件委派
    ['all', 'stocks', 'macro', 'holdings', 'log'].forEach((t) => {
      const el = $(`tab-left-${t}`);
      if (el) {
        el.addEventListener('click', () => {
          ui.leftTab = t;
          renderMarketStocksPanel();
        });
      }
    });
    $('btn-view-list').addEventListener('click', () => {
      ui.marketViewMode = 'list';
      renderMarketStocksPanel();
    });
    $('btn-view-chart').addEventListener('click', () => {
      ui.marketViewMode = 'chart';
      renderMarketStocksPanel();
    });

    const marketStocksContainer = $('market-stocks-container');
    if (marketStocksContainer) {
      marketStocksContainer.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-stock-id]');
        if (!btn) return;
        openStockPage(btn.dataset.stockId);
      });
    }

    // 獨立個股頁導覽按鈕（桌機與行動端共用事件，移除 inline onclick）
    $('btn-stock-back').addEventListener('click', backToMarketPage);
    const openBrokerModal = () => {
      ui.activeModal = 'broker';
      renderModals();
    };
    const openBankModal = () => {
      ui.activeModal = 'bank';
      renderModals();
    };
    $('btn-stock-broker').addEventListener('click', openBrokerModal);
    $('btn-stock-bank').addEventListener('click', openBankModal);
    const stockBrokerM = $('btn-stock-broker-m');
    if (stockBrokerM) stockBrokerM.addEventListener('click', openBrokerModal);
    const stockBankM = $('btn-stock-bank-m');
    if (stockBankM) stockBankM.addEventListener('click', openBankModal);

    // 個股持倉條、條件單清單、借券橫幅事件委派（避免高頻重繪重複綁定）
    const stripEl = $('stock-positions-strip');
    if (stripEl) {
      stripEl.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-strip-action]');
        if (!btn || !engine.state) return;
        const action = btn.dataset.stripAction;
        if (action === 'open-broker') {
          openBrokerModal();
          return;
        }
        const stId = ui.selectedStockId;
        const s = engine.state;
        let res = null;
        if (action === 'close-day-long') {
          const pos = (s.dayLongs || {})[stId];
          if (!pos || pos.shares <= 0) return;
          res = engine.dayTradeLongSell(stId, pos.shares);
        } else if (action === 'cover-day-short') {
          const pos = (s.dayShorts || {})[stId];
          if (!pos || pos.shares <= 0) return;
          res = engine.dayTradeCover(stId, pos.shares);
        } else if (action === 'cover-borrow-short') {
          const pos = (s.borrowShorts || {})[stId];
          if (!pos || pos.shares <= 0) return;
          res = engine.borrowShortCover(stId, pos.shares);
        }
        if (!res) return;
        showToast(res.message, res.ok ? 'success' : 'error');
        if (engine.state.status === 'bankrupt') {
          recordOutcomeToLeaderboard('bankrupt');
          ui.activeModal = 'bankrupt';
        }
        saveGame();
        renderAll();
      });
    }

    const condListEl = $('stock-cond-orders-list');
    if (condListEl) {
      condListEl.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-cancel-cond]');
        if (!btn) return;
        const res = engine.cancelConditionalOrder(btn.dataset.cancelCond);
        showToast(res.message, res.ok ? 'info' : 'error');
        if (res.ok) {
          saveGame();
          renderOrderTicket();
        }
      });
    }

    const orderBannerEl = $('order-mode-banner');
    if (orderBannerEl) {
      orderBannerEl.addEventListener('click', (e) => {
        if (e.target.closest('[data-open-broker]')) {
          openBrokerModal();
        }
      });
    }

    // 個股走勢圖切換與十字查價（支援觸控結束自動清除十字線）
    ['intraday', 'kline'].forEach((t) => {
      $(`tab-chart-${t}`).addEventListener('click', () => {
        ui.chartTab = t;
        ui.hoverIndex = null;
        renderStockChart();
      });
    });

    const chartCanvas = $('main-chart-canvas');
    const handlePointer = (clientX) => {
      if (!engine.state) return;
      const rect = chartCanvas.getBoundingClientRect();
      const padL = 10;
      const padR = 64;
      const cw = Math.max(10, rect.width - padL - padR);
      const frac = clamp((clientX - rect.left - padL) / cw, 0, 1);
      if (ui.chartTab === 'kline') {
        const hist = engine.state.stockHistory[ui.selectedStockId] || [];
        const total = Math.min(55, hist.length + (engine.state.status === 'trading' ? 1 : 0));
        if (total <= 0) {
          ui.hoverIndex = null;
          return;
        }
        ui.hoverIndex = Math.max(0, Math.min(total - 1, Math.floor(frac * Math.max(12, total))));
      } else {
        ui.hoverIndex = Math.max(0, Math.min(engine.state.minuteIndex, Math.round(frac * 270)));
      }
      renderStockChart();
    };
    const clearPointer = () => {
      if (ui.hoverIndex !== null) {
        ui.hoverIndex = null;
        renderStockChart();
      }
    };
    chartCanvas.addEventListener('mousemove', (e) => handlePointer(e.clientX));
    chartCanvas.addEventListener('mouseleave', clearPointer);
    chartCanvas.addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length === 1) handlePointer(e.touches[0].clientX);
      },
      { passive: true }
    );
    chartCanvas.addEventListener(
      'touchmove',
      (e) => {
        if (e.touches.length === 1) handlePointer(e.touches[0].clientX);
      },
      { passive: true }
    );
    chartCanvas.addEventListener('touchend', clearPointer, { passive: true });
    chartCanvas.addEventListener('touchcancel', clearPointer, { passive: true });

    // 即時下單 ⇄ 自動條件單 模式切換
    $('btn-ticket-mode-instant').addEventListener('click', () => {
      ui.ticketMode = 'instant';
      renderOrderTicket();
    });
    $('btn-ticket-mode-cond').addEventListener('click', () => {
      ui.ticketMode = 'cond';
      renderOrderTicket();
    });

    // 5 模式即時下單機（現股買進／賣出、⚡當沖做多、⚡當沖放空、🔻借券放空）
    $('btn-side-buy').addEventListener('click', () => {
      ui.orderSide = 'buy';
      renderOrderTicket();
    });
    $('btn-side-sell').addEventListener('click', () => {
      ui.orderSide = 'sell';
      renderOrderTicket();
    });
    $('btn-side-day-long').addEventListener('click', () => {
      ui.orderSide = 'day_long';
      renderOrderTicket();
    });
    $('btn-side-day-short').addEventListener('click', () => {
      ui.orderSide = 'day_short';
      renderOrderTicket();
    });
    $('btn-side-borrow-short').addEventListener('click', () => {
      ui.orderSide = 'borrow_short';
      renderOrderTicket();
    });

    $('btn-unit-lot').addEventListener('click', () => {
      ui.orderUnit = 'lot';
      ui.orderQty = 1;
      renderOrderTicket();
    });
    $('btn-unit-odd').addEventListener('click', () => {
      ui.orderUnit = 'odd';
      ui.orderQty = 100;
      renderOrderTicket();
    });
    $('order-qty-input').addEventListener('input', (e) => {
      ui.orderQty = Math.max(0, Math.floor(Number(e.target.value) || 0));
      renderOrderTicketPreviewOnly();
    });

    document.querySelectorAll('.btn-preset-qty').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.preset;
        const s = engine.state;
        const stId = ui.selectedStockId;
        const price = s.prices[stId];
        const safePrice = Number.isFinite(price) && price > 0 ? price : 1;
        const unitSize = ui.orderUnit === 'lot' ? 1000 : 1;

        if (mode === 'half' || mode === 'max') {
          const factor = mode === 'half' ? 0.5 : 1;
          let targetShares = 0;

          if (ui.orderSide === 'buy') {
            if (s.status === 'trading' && engine.getLimitLockStatus(stId).lock === 'up_locked') {
              showToast('漲停鎖死中，暫無法買進', 'warn');
              return;
            }
            const safeMaxCap = typeof MAX_SAFE_DEBT === 'number' ? MAX_SAFE_DEBT : 1e13;
            const budget = Math.max(0, Math.floor(s.cash * factor));
            const estByMinFee = Math.floor(Math.max(0, budget - MIN_FEE) / safePrice);
            const estByRate = Math.floor(budget / (safePrice * (1 + FEE_RATE)));
            const estByCap = Math.floor(safeMaxCap / safePrice);
            let est = Math.min(estByMinFee, estByRate + 2, estByCap);
            let guard = 0;
            while (est > 0 && guard < 10) {
              const sub = Math.round(safePrice * est);
              const fee = Math.max(MIN_FEE, Math.round(sub * FEE_RATE));
              if (sub + fee <= budget) break;
              est -= 1;
              guard += 1;
            }
            targetShares = Math.max(0, est);
          } else if (ui.orderSide === 'sell') {
            const held = s.holdings[stId] ? s.holdings[stId].shares : 0;
            targetShares = Math.floor(held * factor);
          } else if (ui.orderSide === 'day_long' || ui.orderSide === 'day_short') {
            const rawAvail = engine.getShortMarginAvailable();
            const safeAvail = Number.isFinite(rawAvail) ? rawAvail : Math.max(5000000, engine.getNetAssets() * 10);
            targetShares = Math.floor((safeAvail * factor) / safePrice);
          } else {
            const pool = s.borrowedPool[stId] || 0;
            const rawAvail = engine.getShortMarginAvailable();
            const byMargin = Number.isFinite(rawAvail) ? Math.floor(rawAvail / safePrice) : pool;
            targetShares = Math.floor(Math.min(pool, byMargin) * factor);
          }

          if (
            ui.orderUnit === 'lot' &&
            targetShares > 0 &&
            (targetShares < 1000 || (ui.orderSide === 'sell' && mode === 'max' && targetShares % 1000 !== 0))
          ) {
            ui.orderUnit = 'odd';
            ui.orderQty = targetShares;
          } else {
            ui.orderQty = Math.max(1, Math.floor(targetShares / unitSize));
          }
        } else {
          ui.orderQty = Number(mode);
        }
        renderOrderTicket();
      });
    });

    $('btn-submit-order').addEventListener('click', () => {
      const s = engine.state;
      if (s.status === 'premarket') {
        handleStartTradingDay();
        return;
      }
      if (s.status === 'postmarket') {
        ui.activeModal = 'debrief';
        renderModals();
        return;
      }
      if (s.status !== 'trading') return;

      const shares = getOrderSharesCount();
      let res;
      if (ui.orderSide === 'buy') res = engine.buyStock(ui.selectedStockId, shares);
      else if (ui.orderSide === 'sell') res = engine.sellStock(ui.selectedStockId, shares);
      else if (ui.orderSide === 'day_long') res = engine.dayTradeLongBuy(ui.selectedStockId, shares);
      else if (ui.orderSide === 'day_short') res = engine.dayTradeShortSell(ui.selectedStockId, shares);
      else res = engine.borrowShortSell(ui.selectedStockId, shares);

      showToast(res.message, res.ok ? 'success' : 'error');
      if (engine.state.status === 'bankrupt') {
        recordOutcomeToLeaderboard('bankrupt');
        ui.activeModal = 'bankrupt';
      }
      saveGame();
      renderAll();
    });

    // 自動條件單面板事件綁定
    $('btn-cond-buy').addEventListener('click', () => {
      ui.condSide = 'buy';
      renderConditionalPanel();
    });
    $('btn-cond-sell').addEventListener('click', () => {
      ui.condSide = 'sell';
      renderConditionalPanel();
    });
    $('btn-cond-lte').addEventListener('click', () => {
      ui.condCondition = 'lte';
      renderConditionalPanel();
    });
    $('btn-cond-gte').addEventListener('click', () => {
      ui.condCondition = 'gte';
      renderConditionalPanel();
    });
    $('btn-cond-lot').addEventListener('click', () => {
      ui.condUnit = 'lot';
      ui.condQty = 1;
      renderConditionalPanel();
    });
    $('btn-cond-odd').addEventListener('click', () => {
      ui.condUnit = 'odd';
      ui.condQty = 100;
      renderConditionalPanel();
    });
    $('cond-price-input').addEventListener('input', (e) => {
      ui.condPrice = e.target.value;
      const num = Number(ui.condPrice);
      const cur = engine.state.prices[ui.selectedStockId];
      if (Number.isFinite(num) && num > 0 && Number.isFinite(cur)) {
        if (num < cur) ui.condCondition = 'lte';
        else if (num > cur) ui.condCondition = 'gte';
      }
      renderConditionalPanel();
    });
    $('cond-qty-input').addEventListener('input', (e) => {
      ui.condQty = Math.max(0, Math.floor(Number(e.target.value) || 0));
      renderConditionalPanel();
    });
    document.querySelectorAll('.btn-cond-pct').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pct = Number(btn.dataset.pct);
        const cur = engine.state.prices[ui.selectedStockId];
        ui.condPrice = String(roundTwseTick(cur * (1 + pct / 100)));
        ui.condCondition = pct < 0 ? 'lte' : 'gte';
        renderConditionalPanel();
      });
    });
    document.querySelectorAll('.btn-cond-qty').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.condQty = Number(btn.dataset.cqty);
        renderConditionalPanel();
      });
    });
    $('btn-submit-cond').addEventListener('click', () => {
      const targetPrice = Number($('cond-price-input').value || ui.condPrice);
      const shares = getCondSharesCount();
      const res = engine.addConditionalOrder(ui.selectedStockId, ui.condSide, ui.condCondition, targetPrice, shares);
      showToast(res.message, res.ok ? 'success' : 'error');
      if (res.ok) {
        saveGame();
        renderOrderTicket();
      }
    });

    // 彈窗背景點擊與鍵盤 Escape 共用關閉邏輯
    const closeActiveDismissableModal = () => {
      if (ui.policeWorking || !ui.activeModal) return false;
      const dismissable = [
        'confirm_reset',
        'landing_menu',
        'friends',
        'rumors',
        'broker',
        'bank',
        'realestate',
        'police',
        'share_code',
        'import_friend',
      ];
      if (dismissable.includes(ui.activeModal)) {
        ui.policeSummary = null;
        ui.gmailEditing = false;
        if (ui.screen === 'game' && engine.state) {
          if (engine.state.status === 'premarket') ui.activeModal = 'paper';
          else if (engine.state.status === 'postmarket') ui.activeModal = 'debrief';
          else ui.activeModal = null;
        } else {
          ui.activeModal = null;
        }
        renderAll();
        return true;
      }
      if (ui.activeModal === 'paper' && engine.state && engine.state.status === 'trading') {
        ui.activeModal = null;
        renderModals();
        return true;
      }
      if (
        ui.activeModal === 'guide' &&
        engine.state &&
        !(engine.state.totalDaysElapsed === 0 && engine.state.status === 'premarket')
      ) {
        ui.activeModal = null;
        renderModals();
        return true;
      }
      return false;
    };

    const modalBackdrop = $('modal-backdrop');
    const modalContainer = $('modal-container');
    if (modalBackdrop && modalContainer) {
      let backdropDownOnOverlay = false;
      modalBackdrop.addEventListener('pointerdown', (e) => {
        backdropDownOnOverlay = e.target === modalBackdrop || e.target === modalContainer;
      });
      modalBackdrop.addEventListener('click', (e) => {
        if (backdropDownOnOverlay && (e.target === modalBackdrop || e.target === modalContainer)) {
          closeActiveDismissableModal();
        }
        backdropDownOnOverlay = false;
      });
    }

    // 鍵盤快速鍵（Escape 關閉彈窗或返回大盤）
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (ui.policeWorking) return;
        if (ui.activeModal) {
          closeActiveDismissableModal();
        } else if (ui.screen === 'game' && ui.gameView === 'stock') {
          backToMarketPage();
        }
      }
    });

    // 玩家臨時切出 App、關閉分頁或重新整理時立即自動保存（1 秒內去重避免 pagehide + beforeunload 重複上傳）
    const persistIfActive = () => {
      const now = Date.now();
      if (now - lastPersistTs < 1000) return;
      lastPersistTs = now;
      if (ui.sessionActive && engine.state) {
        saveGame(true);
      }
      if (cloudSync && cloudSync.getStatus().isConnected) {
        cloudSync.flushUploadNow();
      }
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        persistIfActive();
      } else {
        syncLandingBgAnimation();
        syncMainLoop();
      }
    });
    window.addEventListener('pagehide', persistIfActive);
    window.addEventListener('beforeunload', persistIfActive);
    window.addEventListener('online', () => {
      if (cloudSync && cloudSync.getStatus().isConnected) {
        cloudSync.scheduleUpload(true);
      }
    });

    bindSwipeBackGesture();

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        resizeTimer = null;
        redrawActiveCharts();
      }, 150);
    });

    window.addEventListener('themechange', () => {
      if (typeof invalidateThemeCache === 'function') invalidateThemeCache();
      syncMetaThemeColor();
      redrawActiveCharts();
    });
  }

  // ---------------- 啟動：還原 Google 雲端會話（若有效）並停在初始頁 ----------------

  function initGoogleCloudSessionOnBoot() {
    if (!cloudSync) return;
    const profile = getCurrentProfile();
    if (!profile || profile.authType !== 'google') return;
    const restored = cloudSync.restoreSessionIfValid(profile.email);
    if (restored) {
      // 同分頁重新整理且權杖仍有效：靜默拉取最新雲端存檔，無需再次彈窗
      cloudSync.syncNow().then(() => {
        if (ui.screen === 'landing') syncLandingResetButton();
        else if (ui.screen === 'game') renderTopBar();
      });
    } else {
      cloudSync.markStoredGoogleAccount(profile);
    }
  }

  engine.createNewGame();
  ui.sessionActive = false;
  initGoogleCloudSessionOnBoot();
  bindEvents();
  renderAll();
  syncMainLoop();
})();
