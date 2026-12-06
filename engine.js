// ============================================================================
// 《少年股神》核心模擬引擎（純邏輯、零 DOM 依賴，可獨立測試）
// ============================================================================

const TRADING_DAYS_PER_MONTH = 20;
const MONTHS_PER_QUARTER = 3;
const QUARTERS_PER_YEAR = 4;
const DAYS_PER_QUARTER = TRADING_DAYS_PER_MONTH * MONTHS_PER_QUARTER; // 60
const DAYS_PER_YEAR = DAYS_PER_QUARTER * QUARTERS_PER_YEAR; // 240
const MINUTES_PER_DAY = 270; // 09:00 ~ 13:30
const REAL_SECONDS_PER_DAY = 300; // 5 分鐘 = 300 秒

const INITIAL_CASH = 1000000; // 100 萬元
const QUARTERLY_LOAN_RATE = 0.03; // 預設季利率 0.03 (3%)
const DEFAULT_BANK_LOAN_CAP_MULT = 5.0; // 預設銀行融資額度 = 總淨資產 × 5
const MONTHLY_POLICE_SALARY = 70000; // 警察月薪 7 萬元
const DAILY_POLICE_SALARY = MONTHLY_POLICE_SALARY / TRADING_DAYS_PER_MONTH; // 3,500 元/日
const FEE_RATE = 0.001425; // 手續費 0.1425%
const MIN_FEE = 20;
const SELL_TAX_RATE = 0.003; // 一般現股賣出證交稅 0.3%
const DAY_TRADE_TAX_RATE = 0.0015; // 現股當沖（做多／放空）證交稅減半 0.15%
const BORROW_SETUP_FEE_RATE = 0.0005; // 券商借券一次手續費 0.05%
const DAILY_BORROW_FEE_RATE = 0.0002; // 借券日息 0.02%/日
const SHORT_LEVERAGE_CAP = 3.0; // 預設當沖／放空總名目市值上限 = 淨資產 × 3
const LOAN_FORCE_LIQUIDATION_DROP = 0.15; // 借款買進個股下跌達 15% 以上強制平倉
const RUMOR_TRUE_PROB = 0.80; // 小道消息 80% 真 / 20% 假
const RE_BUY_FEE_RATE = 0.015; // 成屋買進契稅與代書規費 1.5%
const RE_SELL_FEE_RATE = 0.02; // 成屋售出仲介費 2%
const RE_PRESALE_TRANSFER_FEE = 0.015; // 預售屋換約轉售手續費 1.5%
const MAX_SAFE_DEBT = 1e13; // 防止無限模式極端連續借貸溢位至 Infinity 造成 NaN
const MAX_RUMORS_HISTORY = 40; // 限制歷史小道消息陣列大小避免存檔無限膨脹

const COMPACT_PATTERNS = [
  'gap_up_dump',
  'gap_down_rally',
  'midday_spike',
  'late_rally',
  'late_dump',
  'steady_bull',
  'steady_bear',
  'choppy',
];
const COMPACT_EVENTS = [null, 'positive', 'negative'];
const COMPACT_CHIP_TAGS = [
  '籌碼中性',
  '隔日沖警戒',
  '土洋合買',
  '外資買超',
  '外資提款',
  '投信認養',
  '融資偏熱',
  '大戶低接',
];

function getAssetSellTaxRate(stock, isDayTrade = false) {
  if (stock && typeof stock.sellTaxRate === 'number') {
    if (isDayTrade && typeof stock.dayTradeTaxRate === 'number') return stock.dayTradeTaxRate;
    return stock.sellTaxRate;
  }
  return isDayTrade ? DAY_TRADE_TAX_RATE : SELL_TAX_RATE;
}

function isEquityStock(stock) {
  return !stock || !stock.assetType || stock.assetType === 'stock';
}

// ---------------- 台股升降單位與漲跌停計算 ----------------

function getTwseTick(price) {
  if (price < 10) return 0.01;
  if (price < 50) return 0.05;
  if (price < 100) return 0.1;
  if (price < 500) return 0.5;
  if (price < 1000) return 1;
  return 5;
}

function roundTwseTick(price) {
  if (!Number.isFinite(price)) return 1.0;
  const safe = Math.max(1.0, price);
  const tick = getTwseTick(safe);
  const rounded = Math.round(safe / tick) * tick;
  return Math.round(rounded * 100) / 100;
}

function floorTwseTick(price) {
  if (!Number.isFinite(price)) return 1.0;
  const safe = Math.max(1.0, price);
  const tick = getTwseTick(safe);
  const floored = Math.floor((safe + 1e-9) / tick) * tick;
  return Math.round(floored * 100) / 100;
}

function ceilTwseTick(price) {
  if (!Number.isFinite(price)) return 1.0;
  const safe = Math.max(1.0, price);
  const tick = getTwseTick(safe);
  const ceiled = Math.ceil((safe - 1e-9) / tick) * tick;
  return Math.round(ceiled * 100) / 100;
}

function getDailyLimits(prevClose) {
  const safePrev = Number.isFinite(prevClose) && prevClose > 0 ? prevClose : 1.0;
  const up = floorTwseTick(safePrev * 1.10);
  const down = Math.max(1.0, ceilTwseTick(safePrev * 0.90));
  return { up, down };
}

function formatTwsePrice(price) {
  if (price >= 500) return Math.round(price).toString();
  if (price >= 50) return Number(price).toFixed(1);
  return Number(price).toFixed(2);
}

function formatCurrency(val) {
  const sign = val < 0 ? '-' : '';
  return sign + '$' + Math.abs(Math.round(val)).toLocaleString('zh-TW');
}

function formatMinuteToClock(minuteIndex) {
  const totalMins = 9 * 60 + Math.min(MINUTES_PER_DAY, Math.max(0, Math.floor(minuteIndex)));
  const hh = String(Math.floor(totalMins / 60)).padStart(2, '0');
  const mm = String(totalMins % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

// ---------------- 亂數工具 ----------------

function gaussianRandom() {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function shuffleArray(arr) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

// ---------------- 預先生成年度四個打亂歷史季走勢 ----------------

function selectShuffledYearQuarters(dataLib, excludeIds = [], gameMode = 'normal', yearNum = 1) {
  const all = dataLib.HISTORICAL_QUARTERS;
  const freshPool = all.filter((q) => !excludeIds.includes(q.id));
  const pool = freshPool.length >= 8 ? freshPool : all;

  const isCrash = (q) => q.regime === 'crash';
  const isBearOrChoppy = (q) => q.regime === 'bear' || q.regime === 'choppy';
  const isBull = (q) => !isCrash(q) && !isBearOrChoppy(q);

  const bullPool = shuffleArray(pool.filter(isBull));
  const bearPool = shuffleArray(pool.filter(isBearOrChoppy));
  const crashPool = shuffleArray(pool.filter(isCrash));
  const fallbackPool = shuffleArray(all);

  // 確保每年四季隨機打亂不同歷史年份，但不會把多場跨年代股災硬堆在同一年度導致大盤異常腰斬
  const picked = [];
  const usedIds = new Set();
  const usedYears = new Set();

  const takeOne = (primaryList, secondaryList = fallbackPool) => {
    let found = primaryList.find((q) => !usedIds.has(q.id) && !usedYears.has(q.year));
    if (!found) found = primaryList.find((q) => !usedIds.has(q.id));
    if (!found) found = secondaryList.find((q) => !usedIds.has(q.id) && !usedYears.has(q.year));
    if (!found) found = secondaryList.find((q) => !usedIds.has(q.id));
    if (found) {
      picked.push(found);
      usedIds.add(found.id);
      usedYears.add(found.year);
    }
  };

  // 隱藏模式（韭留美模式）第 1 年：前兩季先安排多頭行情養肥信心，後半段進入收割期
  if (gameMode === 'leek' && yearNum === 1) {
    const strongBulls = shuffleArray(pool.filter((q) => q.regime === 'strong_bull' || q.regime === 'bull'));
    takeOne(strongBulls, bullPool);
    takeOne(strongBulls, bullPool);
    takeOne(crashPool, bearPool);
    takeOne(bearPool, crashPool);
    while (picked.length < QUARTERS_PER_YEAR) takeOne(fallbackPool);
    return picked;
  }

  const roll = Math.random();
  if (roll < 0.34) {
    // 偏多行情年：3 季多頭 + 1 季修正／震盪（偶爾含 1 季急殺）
    takeOne(bullPool);
    takeOne(bullPool);
    takeOne(bullPool);
    takeOne(Math.random() < 0.28 ? crashPool : bearPool, bearPool);
  } else if (roll < 0.78) {
    // 平衡多空年：2 季多頭 + 2 季修正／震盪（不含雙股災）
    takeOne(bullPool);
    takeOne(bullPool);
    takeOne(bearPool);
    takeOne(bearPool, bullPool);
  } else {
    // 空頭震盪年：2 季多頭 + 1 季急殺股災 + 1 季空頭修正
    takeOne(bullPool);
    takeOne(bullPool);
    takeOne(crashPool, bearPool);
    takeOne(bearPool);
  }

  while (picked.length < QUARTERS_PER_YEAR) {
    takeOne(fallbackPool);
  }

  // 最後徹底打亂四季順序，玩家完全無法預判 Q1~Q4 哪一季偏多或偏空
  return shuffleArray(picked);
}

function buildQuarterSchedule(dataLib, historicalQuarter, startPrices, startTaiex = 14800.0) {
  const stocks = dataLib.TW_STOCKS_BASE;
  const weights = stocks.map((s) => s.weight || 0);
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const normWeights = weights.map((w) => w / weightSum);

  // 標準化 beta 與對數 alpha（僅針對 weight > 0 之 12 檔權值股，確保 TAIEX 精準貼合歷史季漲跌比例）
  const weightedBeta = stocks.reduce((acc, s, i) => acc + normWeights[i] * s.beta, 0);
  const rawAlphas = stocks.map((s) => clamp(historicalQuarter.stockAlpha[s.id] || 0, -0.55, 1.40));
  const weightedFactor = rawAlphas.reduce((acc, a, i) => acc + normWeights[i] * (1 + a), 0);
  const logShift = Math.log(Math.max(0.25, weightedFactor));

  const effBetas = stocks.map((s) => (isEquityStock(s) ? s.beta / weightedBeta : s.beta));
  const quarterAlphaLogs = rawAlphas.map((a, i) => (isEquityStock(stocks[i]) ? Math.log(1 + a) - logShift : 0));
  const effAlphas = quarterAlphaLogs.map((lg) => Math.exp(lg) - 1);

  // 1) 生成每日大盤目標對數報酬（每 20 日嚴格對齊真實歷史月份漲跌比例）
  const dailyMarketLog = [];
  for (let m = 0; m < MONTHS_PER_QUARTER; m++) {
    const targetMonthRet = historicalQuarter.monthlyMarket[m];
    const targetMonthLog = Math.log(1 + targetMonthRet);
    const dailyVol = 0.0085 * historicalQuarter.volatility;

    const raw = [];
    for (let d = 0; d < TRADING_DAYS_PER_MONTH; d++) {
      raw.push(gaussianRandom() * dailyVol);
    }
    const rawMean = raw.reduce((a, b) => a + b, 0) / TRADING_DAYS_PER_MONTH;
    const targetMean = targetMonthLog / TRADING_DAYS_PER_MONTH;
    for (let d = 0; d < TRADING_DAYS_PER_MONTH; d++) {
      dailyMarketLog.push(clamp(raw[d] - rawMean + targetMean, -0.065, 0.065));
    }
    const sliceStart = m * TRADING_DAYS_PER_MONTH;
    const actualSum = dailyMarketLog
      .slice(sliceStart, sliceStart + TRADING_DAYS_PER_MONTH)
      .reduce((a, b) => a + b, 0);
    const residualPerDay = (targetMonthLog - actualSum) / TRADING_DAYS_PER_MONTH;
    for (let d = 0; d < TRADING_DAYS_PER_MONTH; d++) {
      dailyMarketLog[sliceStart + d] = clamp(
        dailyMarketLog[sliceStart + d] + residualPerDay,
        -0.072,
        0.072
      );
    }
  }

  // 2) 生成每檔標的 60 天的每日對數報酬、事件與籌碼（區分個股 / 指數ETF / 黃金 / 美債）
  const stockDailyLogs = {};
  const stockDayMeta = {};
  const isRateHikeYear = historicalQuarter.id === '2022_Q2' || historicalQuarter.id === '2022_Q3';
  const isCrashRegime = historicalQuarter.regime === 'crash';
  const isBearRegime = historicalQuarter.regime === 'bear';

  stocks.forEach((s, idx) => {
    stockDailyLogs[s.id] = new Array(DAYS_PER_QUARTER).fill(0);
    stockDayMeta[s.id] = new Array(DAYS_PER_QUARTER).fill(null);

    if (s.assetType === 'etf') {
      // 指數型 ETF：緊密追蹤台股大盤，僅保留極低追蹤誤差
      for (let d = 0; d < DAYS_PER_QUARTER; d++) {
        const trackNoise = gaussianRandom() * 0.0014;
        stockDailyLogs[s.id][d] = clamp(dailyMarketLog[d] + trackNoise, -0.095, 0.095);
        stockDayMeta[s.id][d] = { companyEvent: null, overnightTrap: false, pattern: 'choppy' };
      }
      return;
    }

    if (s.assetType === 'gold' || s.assetType === 'bond') {
      // 黃金：股災／動盪期避險上攻、平常抗通膨溫和震盪
      // 美債：股災避險大漲、暴力升息期大跌（且盤中還會即時反映央行升／降息隨機事件！）
      let targetQRet = 0.014;
      if (s.assetType === 'gold') {
        targetQRet = isCrashRegime ? 0.085 : isBearRegime ? 0.042 : historicalQuarter.regime === 'choppy' ? 0.028 : 0.012;
      } else {
        targetQRet = isRateHikeYear ? -0.095 : isCrashRegime ? 0.082 : isBearRegime ? 0.032 : 0.008;
      }
      const dailyTarget = Math.log(1 + targetQRet) / DAYS_PER_QUARTER;
      const noiseVol = s.baseVol * (s.assetType === 'gold' ? 0.70 : 0.60);
      for (let d = 0; d < DAYS_PER_QUARTER; d++) {
        const mktLink = s.assetType === 'gold' ? -0.18 * dailyMarketLog[d] : (isRateHikeYear ? 0.22 : -0.24) * dailyMarketLog[d];
        stockDailyLogs[s.id][d] = clamp(dailyTarget + mktLink + gaussianRandom() * noiseVol, -0.085, 0.085);
        stockDayMeta[s.id][d] = { companyEvent: null, overnightTrap: false, pattern: 'choppy' };
      }
      return;
    }

    const quarterAlphaLog = quarterAlphaLogs[idx];
    const monthlyAlphaLog = quarterAlphaLog / MONTHS_PER_QUARTER;

    for (let m = 0; m < MONTHS_PER_QUARTER; m++) {
      const startD = m * TRADING_DAYS_PER_MONTH;
      const idio = [];
      const idioVol = s.baseVol * 0.72 * Math.sqrt(historicalQuarter.volatility);
      for (let d = 0; d < TRADING_DAYS_PER_MONTH; d++) {
        idio.push(gaussianRandom() * idioVol);
      }

      // 注入 1~2 個月內個股突發事件（會回補殘差以維持季度結構）
      const eventDay = Math.floor(Math.random() * TRADING_DAYS_PER_MONTH);
      const eventDir = Math.random() < 0.5 ? 1 : -1;
      const eventMag = (0.025 + Math.random() * 0.04) * eventDir;
      idio[eventDay] += eventMag;

      const meanIdio = idio.reduce((a, b) => a + b, 0) / TRADING_DAYS_PER_MONTH;
      const targetIdioMean = monthlyAlphaLog / TRADING_DAYS_PER_MONTH;

      for (let d = 0; d < TRADING_DAYS_PER_MONTH; d++) {
        const dayIdx = startD + d;
        const mLog = dailyMarketLog[dayIdx];
        const totalLog = effBetas[idx] * mLog + (idio[d] - meanIdio + targetIdioMean);
        stockDailyLogs[s.id][dayIdx] = clamp(totalLog, -0.098, 0.098);
        stockDayMeta[s.id][dayIdx] = {
          companyEvent: d === eventDay ? (eventDir > 0 ? 'positive' : 'negative') : null,
          overnightTrap: false,
          pattern: 'choppy',
        };
      }
    }
  });

  // 3) 逐日以前一日收盤價與收盤點數為基準，依漲跌比例推演收盤價，並做月內零漂移校準
  const days = [];
  const runningPrices = { ...startPrices };
  let runningTaiex = startTaiex;
  const monthTaiexStart = [startTaiex, startTaiex, startTaiex];
  const monthTaiexEnd = [startTaiex, startTaiex, startTaiex];
  const prevReturns = {};
  stocks.forEach((s) => {
    prevReturns[s.id] = 0;
  });

  const cumTargetMarketLog = new Array(DAYS_PER_QUARTER).fill(0);
  for (let d = 0; d < DAYS_PER_QUARTER; d++) {
    cumTargetMarketLog[d] = (d > 0 ? cumTargetMarketLog[d - 1] : 0) + dailyMarketLog[d];
  }

  for (let d = 0; d < DAYS_PER_QUARTER; d++) {
    const monthIdx = Math.floor(d / TRADING_DAYS_PER_MONTH);
    const monthInQuarter = monthIdx + 1;
    const dayInMonth = (d % TRADING_DAYS_PER_MONTH) + 1;
    if (dayInMonth === 1) {
      monthTaiexStart[monthIdx] = runningTaiex;
    }

    const dayStocks = {};
    let weightedDayRet = 0;

    // 溫和回補前期累計對數誤差，確保整體漲跌比例緊貼真實歷史季度（零負向漂移）
    let driftCorrection = 0;
    if (d > 0) {
      const actualCumLog = Math.log(Math.max(1e-6, runningTaiex / startTaiex));
      const targetPrevLog = cumTargetMarketLog[d - 1];
      const remInMonth = TRADING_DAYS_PER_MONTH - dayInMonth + 1;
      driftCorrection = clamp((targetPrevLog - actualCumLog) / Math.max(2, remInMonth), -0.012, 0.012);
    }

    stocks.forEach((s, idx) => {
      const prevClose = runningPrices[s.id];
      const limits = getDailyLimits(prevClose);
      const applyDrift = isEquityStock(s) || s.assetType === 'etf' ? driftCorrection : 0;
      let plannedLog = clamp(stockDailyLogs[s.id][d] + applyDrift, -0.098, 0.098);
      const meta = stockDayMeta[s.id][d];

      // 隔日沖邏輯（僅套用於一般台股個股，ETF／黃金／美債不適用隔日沖鎖碼）
      const yesterdayRet = prevReturns[s.id];
      let overnightTrap = false;
      if (isEquityStock(s) && d > 0 && d <= DAYS_PER_QUARTER - 4 && yesterdayRet >= 0.032 && Math.random() < s.dayTradeAffinity * 0.52) {
        overnightTrap = true;
        meta.overnightTrap = true;
        const dumpShock = -(0.025 + Math.random() * 0.045);
        const shift = dumpShock - plannedLog;
        plannedLog = clamp(dumpShock, -0.095, -0.012);
        const spreadDays = Math.min(4, DAYS_PER_QUARTER - 1 - d);
        if (spreadDays > 0) {
          const perDayComp = -shift / spreadDays;
          for (let k = 1; k <= spreadDays; k++) {
            stockDailyLogs[s.id][d + k] = clamp(stockDailyLogs[s.id][d + k] + perDayComp, -0.096, 0.096);
          }
        }
      }

      const rawTargetClose = prevClose * Math.exp(plannedLog);
      const targetClose = clamp(roundTwseTick(rawTargetClose), limits.down, limits.up);
      const actualRet = (targetClose - prevClose) / prevClose;

      // 決定盤中走勢型態與開盤跳空
      let pattern = 'choppy';
      let openGapRet = actualRet * (0.2 + Math.random() * 0.35) + gaussianRandom() * 0.006;

      if (overnightTrap) {
        pattern = 'gap_up_dump';
        openGapRet = 0.018 + Math.random() * 0.036; // 開高 1.8% ~ 5.4% 誘多！
      } else if (actualRet >= 0.088) {
        pattern = Math.random() < 0.5 ? 'steady_bull' : 'midday_spike';
        openGapRet = 0.01 + Math.random() * 0.035;
      } else if (actualRet <= -0.088) {
        pattern = Math.random() < 0.5 ? 'steady_bear' : 'late_dump';
        openGapRet = -(0.01 + Math.random() * 0.035);
      } else if (actualRet >= 0.018) {
        const r = Math.random();
        if (r < 0.32) {
          pattern = 'gap_down_rally'; // 利空出盡開低走高
          openGapRet = -(0.008 + Math.random() * 0.022);
        } else if (r < 0.60) {
          pattern = 'steady_bull';
        } else if (r < 0.82) {
          pattern = 'midday_spike';
        } else {
          pattern = 'late_rally';
        }
      } else if (actualRet <= -0.018) {
        const r = Math.random();
        if (r < 0.32) {
          pattern = 'gap_up_dump'; // 利多出貨開高走低
          openGapRet = 0.008 + Math.random() * 0.025;
        } else if (r < 0.62) {
          pattern = 'steady_bear';
        } else {
          pattern = 'late_dump';
        }
      } else {
        pattern = Math.random() < 0.5 ? 'choppy' : (actualRet >= 0 ? 'late_rally' : 'late_dump');
      }

      const targetOpen = clamp(roundTwseTick(prevClose * (1 + openGapRet)), limits.down, limits.up);

      // 模擬「昨日盤後籌碼」（盤前給玩家看的線索！）
      const baseLots = Math.round((8000 / Math.max(20, prevClose)) * (0.8 + Math.random() * 1.4) * (1 + s.weight * 4));
      const yesterdaySign = yesterdayRet >= 0 ? 1 : -1;
      const foreignNet = Math.round(
        baseLots * (yesterdayRet * 18 + gaussianRandom() * 0.45) * (s.weight > 0.08 ? 1.8 : 0.9)
      );
      const trustNet = Math.round(
        baseLots * 0.38 * ((effAlphas[idx] * 2.2) + gaussianRandom() * 0.5)
      );
      const dealerNet = Math.round(
        baseLots * 0.25 * (yesterdaySign * (overnightTrap ? 2.4 : 0.6) + gaussianRandom() * 0.6)
      );
      const marginChange = Math.round(
        baseLots * 0.3 * (yesterdayRet > 0.02 ? 1.1 : yesterdayRet < -0.02 ? -0.9 : gaussianRandom() * 0.5)
      );

      // 隔日沖警告分數（0~100）：如果今日真有隔日沖埋伏，昨日籌碼線索會有較高機率透露端倪！
      let overnightScore = Math.round(
        clamp(
          15 + s.dayTradeAffinity * 28 + Math.max(0, yesterdayRet) * 520 + (overnightTrap ? 28 : 0) + gaussianRandom() * 10,
          5,
          98
        )
      );

      let chipTag = '籌碼中性';
      if (overnightScore >= 72) chipTag = '隔日沖警戒';
      else if (foreignNet > baseLots * 0.6 && trustNet > 0) chipTag = '土洋合買';
      else if (foreignNet > baseLots * 0.5) chipTag = '外資買超';
      else if (foreignNet < -baseLots * 0.5) chipTag = '外資提款';
      else if (trustNet > baseLots * 0.25) chipTag = '投信認養';
      else if (marginChange > baseLots * 0.45) chipTag = '融資偏熱';
      else if (marginChange < -baseLots * 0.35 && trustNet >= 0) chipTag = '大戶低接';

      dayStocks[s.id] = {
        prevClose,
        targetOpen,
        targetClose,
        limits,
        actualRet,
        yesterdayRet,
        pattern,
        overnightTrap,
        companyEvent: meta.companyEvent,
        chips: {
          foreignNet,
          trustNet,
          dealerNet,
          marginChange,
          overnightScore,
          chipTag,
        },
        baseVolume: Math.max(800, Math.round(baseLots * (1.2 + Math.abs(actualRet) * 28))),
      };

      weightedDayRet += normWeights[idx] * actualRet;
      runningPrices[s.id] = targetClose;
      prevReturns[s.id] = actualRet;
    });

    const taiexPrevClose = runningTaiex;
    runningTaiex = Number((runningTaiex * (1 + weightedDayRet)).toFixed(2));
    if (dayInMonth === TRADING_DAYS_PER_MONTH) {
      monthTaiexEnd[monthIdx] = runningTaiex;
    }

    days.push({
      dayInQuarter: d + 1,
      monthInQuarter,
      dayInMonth,
      marketRet: weightedDayRet,
      taiexPrevClose,
      taiexTargetClose: runningTaiex,
      stocks: dayStocks,
    });
  }

  // 計算每月的真實大盤與個股累計漲跌幅（供 80/20 小道消息與事後驗證使用）
  const monthlySummaries = [];
  for (let m = 0; m < MONTHS_PER_QUARTER; m++) {
    const firstDay = days[m * TRADING_DAYS_PER_MONTH];
    const lastDay = days[(m + 1) * TRADING_DAYS_PER_MONTH - 1];
    const stockRets = {};
    stocks.forEach((s) => {
      const p0 = firstDay.stocks[s.id].prevClose;
      const p1 = lastDay.stocks[s.id].targetClose;
      stockRets[s.id] = (p1 - p0) / p0;
    });
    const mktComp = (monthTaiexEnd[m] - monthTaiexStart[m]) / Math.max(1, monthTaiexStart[m]);
    monthlySummaries.push({
      monthInQuarter: m + 1,
      marketReturn: mktComp,
      stockReturns: stockRets,
    });
  }

  // 計算整季真實累計漲跌幅（嚴格以 startTaiex 為基礎之複利漲跌比例）
  const qStockReturns = {};
  stocks.forEach((s) => {
    const p0 = startPrices[s.id];
    const p1 = runningPrices[s.id];
    qStockReturns[s.id] = (p1 - p0) / p0;
  });
  const qMarketRet = (runningTaiex - startTaiex) / Math.max(1, startTaiex);

  return {
    historicalQuarter,
    days,
    startTaiex,
    endTaiex: runningTaiex,
    endPrices: runningPrices,
    monthlySummaries,
    quarterMarketReturn: qMarketRet,
    quarterStockReturns: qStockReturns,
  };
}

function buildYearSchedule(dataLib, startPrices, startTaiex = 14800.0, excludeQuarterIds = [], gameMode = 'normal', yearNum = 1) {
  const chosenQuarters = selectShuffledYearQuarters(dataLib, excludeQuarterIds, gameMode, yearNum);
  const quarters = [];
  let cursorPrices = { ...startPrices };
  let cursorTaiex = startTaiex;

  // 逐季以前一季（或前一年）的收盤價與收盤點數為基準，只複製該歷史季的漲跌比例
  for (let q = 0; q < QUARTERS_PER_YEAR; q++) {
    const qSched = buildQuarterSchedule(dataLib, chosenQuarters[q], cursorPrices, cursorTaiex);
    quarters.push(qSched);
    cursorPrices = { ...qSched.endPrices };
    cursorTaiex = qSched.endTaiex;
  }

  return {
    quarters,
    startTaiex,
    endTaiex: cursorTaiex,
    endPrices: cursorPrices,
  };
}

// ---------------- 盤前財經早報生成（絕不說謊，但會隱藏關鍵資訊！） ----------------

function generateMorningPaper(dataLib, state, dayPlan) {
  const stocks = dataLib.TW_STOCKS_BASE.filter((s) => isEquityStock(s));
  const mktRet = dayPlan.marketRet;
  const source = pickRandom(dataLib.MORNING_PAPER_SOURCES);
  const isLeekHarvest = state && state.gameMode === 'leek' && state.leekState && state.leekState.phase === 'harvest';
  const misleadProb = isLeekHarvest ? 0.90 : 0.52;

  // 1) 大盤頭版：約 50% 機率「真話藏雷」（表面方向與實際盤勢相反）
  let macroPick;
  let macroMisleading = false;
  if (mktRet <= -0.0055) {
    if (Math.random() < misleadProb) {
      macroPick = pickRandom(dataLib.MACRO_NEWS_TEMPLATES.bullish_surface_bear_reality);
      macroMisleading = true;
    } else {
      macroPick = pickRandom(dataLib.MACRO_NEWS_TEMPLATES.bearish_aligned);
    }
  } else if (mktRet >= 0.0055) {
    if (Math.random() < misleadProb) {
      macroPick = pickRandom(dataLib.MACRO_NEWS_TEMPLATES.bearish_surface_bull_reality);
      macroMisleading = true;
    } else {
      macroPick = pickRandom(dataLib.MACRO_NEWS_TEMPLATES.bullish_aligned);
    }
  } else {
    macroPick = pickRandom(dataLib.MACRO_NEWS_TEMPLATES.neutral_choppy);
  }

  // 2) 挑選 2~3 則焦點個股新聞（優先挑隔日沖埋伏、突發事件、大波動個股）
  const candidates = stocks.map((s) => ({
    stock: s,
    plan: dayPlan.stocks[s.id],
    score:
      (dayPlan.stocks[s.id].overnightTrap ? 10 : 0) +
      (dayPlan.stocks[s.id].companyEvent ? 5 : 0) +
      Math.abs(dayPlan.stocks[s.id].actualRet) * 80 +
      Math.random() * 2,
  }));
  candidates.sort((a, b) => b.score - a.score);
  const picked = candidates.slice(0, 3);
  const usedVariantKeys = new Set();

  function pickUniqueBrief(patternKey, stock, prevRetPct) {
    const arr = dataLib.STOCK_NEWS_PATTERNS[patternKey];
    const indices = arr.map((_, i) => i).filter((i) => !usedVariantKeys.has(`${patternKey}_${i}`));
    const chosenIdx = indices.length > 0 ? pickRandom(indices) : Math.floor(Math.random() * arr.length);
    usedVariantKeys.add(`${patternKey}_${chosenIdx}`);
    return arr[chosenIdx](stock, prevRetPct);
  }

  const stockBriefs = picked.map(({ stock, plan }) => {
    let brief;
    let misleading = false;
    if (plan.overnightTrap) {
      brief = pickUniqueBrief('overnight_trap', stock, plan.yesterdayRet * 100);
      misleading = true;
    } else if (plan.companyEvent === 'negative' && plan.actualRet < -0.015) {
      brief = pickUniqueBrief('company_issue_hidden', stock);
      misleading = true;
    } else if (plan.actualRet < -0.015) {
      if (Math.random() < misleadProb) {
        brief = pickUniqueBrief('good_news_dump', stock);
        misleading = true;
      } else {
        brief = pickUniqueBrief('true_catalyst_down', stock);
      }
    } else if (plan.actualRet > 0.015) {
      if (Math.random() < misleadProb) {
        brief = pickUniqueBrief('bad_news_rally', stock);
        misleading = true;
      } else {
        brief = pickUniqueBrief('true_catalyst_up', stock);
      }
    } else {
      brief =
        plan.actualRet >= 0
          ? pickUniqueBrief('true_catalyst_up', stock)
          : pickUniqueBrief('true_catalyst_down', stock);
    }

    return {
      stockId: stock.id,
      code: stock.code,
      name: stock.name,
      sector: stock.sector,
      tag: brief.tag,
      headline: brief.headline,
      body: brief.body,
      postNews: brief.postNews,
      misleading,
    };
  });

  // 3) 盤前真實籌碼統計摘要（早報都會附的公開數字，留給細心玩家抓破綻）
  const sortedByForeign = stocks
    .map((s) => ({ name: s.name, code: s.code, net: dayPlan.stocks[s.id].chips.foreignNet }))
    .sort((a, b) => b.net - a.net);
  const overnightAlerts = stocks
    .filter((s) => dayPlan.stocks[s.id].chips.overnightScore >= 72)
    .map((s) => `${s.name}(${s.code})`);

  return {
    source,
    dateLabel: `第 ${state.year} 年 Q${state.quarter}・第 ${state.monthInQuarter} 月 第 ${state.dayInMonth} 日`,
    taiexPrev: state.taiex,
    macro: {
      headline: macroPick.headline,
      body: macroPick.body,
      postNews: macroPick.postNews,
      misleading: macroMisleading,
    },
    stockBriefs,
    chipDigest: {
      topForeignBuy: sortedByForeign[0],
      topForeignSell: sortedByForeign[sortedByForeign.length - 1],
      overnightAlerts,
    },
  };
}

// ---------------- 盤中 270 分鐘逐分走勢生成器 ----------------

function generateIntradayData(dataLib, dayPlan) {
  const stocks = dataLib.TW_STOCKS_BASE;
  const series = {}; // stockId -> { prices: Float[271], volumes: Int[271] }

  stocks.forEach((s) => {
    const plan = dayPlan.stocks[s.id];
    const { prevClose, targetOpen, targetClose, limits, pattern, baseVolume } = plan;
    const prices = new Array(MINUTES_PER_DAY + 1);
    const volumes = new Array(MINUTES_PER_DAY + 1);

    // 建構形狀曲線 anchor(t) in [0, 1] -> 相對 prevClose 的目標偏移
    const openR = (targetOpen - prevClose) / prevClose;
    const closeR = (targetClose - prevClose) / prevClose;
    const rangeAmp = Math.max(0.008, Math.abs(closeR - openR) * 0.45 + s.baseVol * 0.45);

    // 建立 4~5 個關鍵盤中錨點
    let anchors;
    if (pattern === 'gap_up_dump') {
      const peakR = Math.min(0.098, openR + 0.008 + Math.random() * 0.018);
      const midR = closeR + (peakR - closeR) * 0.25;
      anchors = [
        [0, openR],
        [15, peakR],
        [80, midR],
        [190, closeR * 0.92],
        [270, closeR],
      ];
    } else if (pattern === 'gap_down_rally') {
      const dipR = Math.max(-0.098, openR - 0.008 - Math.random() * 0.016);
      const midR = dipR + (closeR - dipR) * 0.55;
      anchors = [
        [0, openR],
        [22, dipR],
        [110, midR],
        [210, closeR * 0.88],
        [270, closeR],
      ];
    } else if (pattern === 'midday_spike') {
      const flatR = openR + (closeR - openR) * 0.15;
      anchors = [
        [0, openR],
        [95, flatR],
        [145, closeR * 0.95],
        [220, closeR * 0.92],
        [270, closeR],
      ];
    } else if (pattern === 'late_rally') {
      const flatR = openR + (closeR - openR) * 0.18;
      anchors = [
        [0, openR],
        [120, flatR - rangeAmp * 0.15],
        [195, flatR + (closeR - flatR) * 0.25],
        [245, closeR * 0.90],
        [270, closeR],
      ];
    } else if (pattern === 'late_dump') {
      const holdR = openR + (closeR - openR) * 0.15 + rangeAmp * 0.15;
      anchors = [
        [0, openR],
        [135, holdR],
        [205, holdR + (closeR - holdR) * 0.35],
        [250, closeR * 0.94],
        [270, closeR],
      ];
    } else if (pattern === 'steady_bull' || pattern === 'steady_bear') {
      anchors = [
        [0, openR],
        [70, openR + (closeR - openR) * 0.34],
        [155, openR + (closeR - openR) * 0.68],
        [230, openR + (closeR - openR) * 0.90],
        [270, closeR],
      ];
    } else {
      const swing = (Math.random() < 0.5 ? 1 : -1) * rangeAmp * 0.55;
      anchors = [
        [0, openR],
        [70, openR + swing],
        [150, closeR - swing * 0.7],
        [220, closeR + swing * 0.35],
        [270, closeR],
      ];
    }

    // 線性內插錨點 + Brownian Bridge 微觀雜訊
    const bridgeNoise = new Array(MINUTES_PER_DAY + 1).fill(0);
    let walk = 0;
    const stepSigma = s.baseVol * 0.048;
    for (let t = 1; t <= MINUTES_PER_DAY; t++) {
      walk += gaussianRandom() * stepSigma;
      bridgeNoise[t] = walk;
    }
    const endWalk = bridgeNoise[MINUTES_PER_DAY];
    for (let t = 0; t <= MINUTES_PER_DAY; t++) {
      bridgeNoise[t] -= (t / MINUTES_PER_DAY) * endWalk;
    }

    function interpAnchor(t) {
      for (let i = 0; i < anchors.length - 1; i++) {
        const [t0, v0] = anchors[i];
        const [t1, v1] = anchors[i + 1];
        if (t >= t0 && t <= t1) {
          const frac = (t - t0) / Math.max(1, t1 - t0);
          return v0 + (v1 - v0) * frac;
        }
      }
      return closeR;
    }

    for (let t = 0; t <= MINUTES_PER_DAY; t++) {
      if (t === 0) {
        prices[t] = targetOpen;
      } else if (t === MINUTES_PER_DAY) {
        prices[t] = targetClose;
      } else {
        const r = interpAnchor(t) + bridgeNoise[t];
        prices[t] = clamp(roundTwseTick(prevClose * (1 + r)), limits.down, limits.up);
      }

      // 台股經典 U 型成交量分佈：開盤 30 分鐘與最後一盤量最大
      let volShape = 0.55;
      if (t === MINUTES_PER_DAY) volShape = 4.2;
      else if (t <= 25) volShape = 2.4 - t * 0.055;
      else if (t >= 255) volShape = 1.6 + (t - 255) * 0.12;
      const moveBoost = t > 0 ? 1 + Math.abs(prices[t] - prices[t - 1]) / prevClose * 90 : 1.5;
      volumes[t] = Math.max(1, Math.round((baseVolume / MINUTES_PER_DAY) * volShape * moveBoost * (0.6 + Math.random() * 0.8)));
    }

    series[s.id] = { prices, volumes };
  });

  // 同步計算每分鐘加權指數走勢（僅由 weight > 0 之 12 檔權值股計算，不受黃金／美債／ETF 影響）
  const weightSum = stocks.reduce((acc, s) => acc + (s.weight || 0), 0);
  const taiexRel = new Array(MINUTES_PER_DAY + 1).fill(1);
  for (let t = 0; t <= MINUTES_PER_DAY; t++) {
    let weightedRatio = 0;
    stocks.forEach((s) => {
      if (!(s.weight > 0)) return;
      const prev = dayPlan.stocks[s.id].prevClose;
      weightedRatio += (s.weight / weightSum) * (series[s.id].prices[t] / prev);
    });
    taiexRel[t] = weightedRatio;
  }

  return { series, taiexRel };
}

// ---------------- 80% 真 / 20% 假 小道消息生成與驗證 ----------------

function generateMonthlyRumor(
  dataLib,
  targetYear,
  targetQuarter,
  targetMonthInQuarter,
  monthSummary,
  idCounter,
  isCurrentPeriod = false,
  trueProbOverride = null
) {
  const trueProb = typeof trueProbOverride === 'number' ? trueProbOverride : RUMOR_TRUE_PROB;
  const isTrue = Math.random() < trueProb;
  const source = pickRandom(dataLib.RUMOR_SOURCES);
  const stocks = dataLib.TW_STOCKS_BASE.filter((s) => isEquityStock(s));
  const timeWord = isCurrentPeriod ? '本月' : '下個月';

  // 決定這次小道消息聚焦「個股」或「大盤」(68% 個股 / 32% 大盤)
  const focusStock = Math.random() < 0.68;

  if (focusStock) {
    // 找出該月漲最多與跌最多的個股
    const ranked = stocks
      .map((s) => ({ stock: s, ret: monthSummary.stockReturns[s.id] }))
      .sort((a, b) => b.ret - a.ret);
    const best = ranked[0];
    const secondBest = ranked[1];
    const worst = ranked[ranked.length - 1];
    const secondWorst = ranked[ranked.length - 2];

    let chosen;
    let predictedDir; // 'up' or 'down'

    if (isTrue) {
      if (Math.abs(best.ret) >= Math.abs(worst.ret) || Math.random() < 0.55) {
        chosen = Math.random() < 0.7 ? best : secondBest;
        predictedDir = chosen.ret >= 0 ? 'up' : 'down';
      } else {
        chosen = Math.random() < 0.7 ? worst : secondWorst;
        predictedDir = chosen.ret >= 0 ? 'up' : 'down';
      }
    } else {
      // 假消息：確保預測方向必定與該股實際漲跌方向相反（避免齊漲齊跌月份自相矛盾）
      const losers = ranked.filter((x) => x.ret < 0);
      const winners = ranked.filter((x) => x.ret >= 0);
      if (losers.length > 0 && (winners.length === 0 || Math.random() < 0.55)) {
        chosen = losers.length >= 2 && Math.random() >= 0.7 ? losers[losers.length - 2] : losers[losers.length - 1];
        predictedDir = 'up';
      } else if (winners.length > 0) {
        chosen = winners.length >= 2 && Math.random() >= 0.7 ? winners[1] : winners[0];
        predictedDir = 'down';
      } else {
        chosen = worst;
        predictedDir = chosen.ret >= 0 ? 'down' : 'up';
      }
    }

    const s = chosen.stock;
    const text =
      predictedDir === 'up'
        ? `私下打聽到：${timeWord}【${s.name}（${s.code}・${s.sector}）】基本面與主力籌碼都要啟動，據說有一波強勁拉抬行情，逢低可留意！`
        : `內部風聲警告：${timeWord}【${s.name}（${s.code}・${s.sector}）】法人準備大力調節且基本面有壓，手上有貨建議早點閃人！`;

    return {
      id: `rumor_${idCounter}`,
      scope: 'month',
      scopeLabel: `第 ${targetYear} 年 Q${targetQuarter} 第 ${targetMonthInQuarter} 月（月線情報）`,
      targetYear,
      targetQuarter,
      targetMonthInQuarter,
      source: source.name,
      sourceRole: source.role,
      subjectType: 'stock',
      stockId: s.id,
      predictedDir,
      text,
      isTrue,
      verified: false,
      actualSummary: null,
    };
  } else {
    const actualBull = monthSummary.marketReturn >= 0;
    const predictedBull = isTrue ? actualBull : !actualBull;
    const strongMove = Math.abs(monthSummary.marketReturn) >= 0.05;

    const text = predictedBull
      ? strongMove
        ? `大戶圈都在傳：${timeWord}台股大盤將迎來資金回流與作帳主升段，權值股有望領軍強彈！`
        : `聽交易室朋友說：${timeWord}大盤氛圍會轉偏多震盪，不用太悲觀，指數有機會慢慢墊高。`
      : strongMove
        ? `外資圈高層私下透風：${timeWord}全球資金準備從台股大幅提款，大盤恐有急殺修正風險，現金為王！`
        : `營業員圈子都在提醒：${timeWord}大盤壓力不輕、指數容易回檔整理，追高要非常小心。`;

    return {
      id: `rumor_${idCounter}`,
      scope: 'month',
      scopeLabel: `第 ${targetYear} 年 Q${targetQuarter} 第 ${targetMonthInQuarter} 月（月線情報）`,
      targetYear,
      targetQuarter,
      targetMonthInQuarter,
      source: source.name,
      sourceRole: source.role,
      subjectType: 'market',
      stockId: null,
      predictedDir: predictedBull ? 'up' : 'down',
      text,
      isTrue,
      verified: false,
      actualSummary: null,
    };
  }
}

function generateQuarterlyRumor(
  dataLib,
  targetYear,
  targetQuarter,
  quarterSched,
  idCounter,
  isCurrentPeriod = false,
  trueProbOverride = null
) {
  const trueProb = typeof trueProbOverride === 'number' ? trueProbOverride : RUMOR_TRUE_PROB;
  const isTrue = Math.random() < trueProb;
  const source = pickRandom(dataLib.RUMOR_SOURCES);
  const stocks = dataLib.TW_STOCKS_BASE.filter((s) => isEquityStock(s));
  const qWord = isCurrentPeriod ? '本季' : '下一季';

  const qRet = quarterSched.quarterMarketReturn;
  const ranked = stocks
    .map((s) => ({ stock: s, ret: quarterSched.quarterStockReturns[s.id] }))
    .sort((a, b) => b.ret - a.ret);

  const realWinners = [ranked[0].stock, ranked[1].stock];
  const realLosers = [ranked[ranked.length - 1].stock, ranked[ranked.length - 2].stock];

  let macroClaim;
  let focusWinners;
  let focusLosers;
  let predictedDir;

  if (isTrue) {
    predictedDir = qRet >= 0 ? 'up' : 'down';
    focusWinners = realWinners;
    focusLosers = realLosers;
    if (qRet >= 0.12) macroClaim = '將是氣勢如虹的多頭主升季，大盤漲勢驚人';
    else if (qRet >= 0.02) macroClaim = '整體偏多震盪走高，特定主流族群有波段大行情';
    else if (qRet <= -0.12) macroClaim = '恐遇歷史級空頭風暴，大盤面臨重挫洗禮，千萬別亂開槓桿';
    else if (qRet <= -0.02) macroClaim = '偏空逆風整理，大盤容易走跌，操作務必保守防禦';
    else macroClaim = '大盤劇烈洗盤震盪，個股表現將出現極端兩極化';
  } else {
    // 假季度情報：方向嚴格顛倒、強弱族群互換！
    predictedDir = qRet >= 0 ? 'down' : 'up';
    focusWinners = realLosers;
    focusLosers = realWinners;
    if (qRet >= 0) {
      macroClaim = '據傳國際資金將全面撤出、迎來慘烈空頭修正，建議趕緊出清持股避險';
    } else {
      macroClaim = `據傳央行與外資即將大舉灌水，${qWord}將迎來難得一見的狂牛暴衝行情`;
    }
  }

  const text = `【季度機密線報】圈內高層研判${qWord}台股${macroClaim}！資金焦點預期集中在「${focusWinners[0].sector}（${focusWinners[0].name}）」與「${focusWinners[1].sector}（${focusWinners[1].name}）」；而「${focusLosers[0].sector}（${focusLosers[0].name}）」恐怕面臨明顯壓力。`;

  return {
    id: `rumor_${idCounter}`,
    scope: 'quarter',
    scopeLabel: `第 ${targetYear} 年 Q${targetQuarter}（季度機密）`,
    targetYear,
    targetQuarter,
    targetMonthInQuarter: null,
    source: source.name,
    sourceRole: source.role,
    subjectType: 'quarter_macro',
    stockId: focusWinners[0].id,
    predictedDir,
    text,
    isTrue,
    verified: false,
    actualSummary: null,
  };
}

// ---------------- 模擬五檔報價（支援漲停鎖死／跌停鎖死真實買賣失衡盤口） ----------------

function stepDownTwseTick(price) {
  const safe = Math.max(1.0, price);
  const tick = getTwseTick(Math.max(1.0, safe - 1e-6));
  return roundTwseTick(safe - tick);
}

function buildOrderBook(price, prevClose, volumeToday, lockState = null, lockLots = 0) {
  const safePrice = Number.isFinite(price) && price > 0 ? price : 1.0;
  const safePrev = Number.isFinite(prevClose) && prevClose > 0 ? prevClose : safePrice;
  const safeVol = Number.isFinite(volumeToday) && volumeToday >= 0 ? volumeToday : 0;
  const limits = getDailyLimits(safePrev);
  const bids = [];
  const asks = [];

  if (lockState === 'up_locked') {
    let pBid = limits.up;
    const topLots = lockLots > 0 ? Math.max(1, Math.round(lockLots)) : 2800;
    bids.push({ price: limits.up, lots: topLots, locked: true });
    for (let i = 1; i < 5; i++) {
      const bp = stepDownTwseTick(pBid);
      if (bp < pBid - 1e-9 && bp >= limits.down - 1e-9) {
        bids.push({ price: bp, lots: Math.max(25, Math.round(topLots * (0.14 / i))) });
        pBid = bp;
      } else {
        break;
      }
    }
    return { bids, asks, lockState, lockLots: topLots };
  }

  if (lockState === 'down_locked') {
    let pAsk = limits.down;
    const topLots = lockLots > 0 ? Math.max(1, Math.round(lockLots)) : 2800;
    asks.push({ price: limits.down, lots: topLots, locked: true });
    for (let i = 1; i < 5; i++) {
      const ap = roundTwseTick(pAsk + getTwseTick(pAsk));
      if (ap > pAsk + 1e-9 && ap <= limits.up + 1e-9) {
        asks.push({ price: ap, lots: Math.max(25, Math.round(topLots * (0.14 / i))) });
        pAsk = ap;
      } else {
        break;
      }
    }
    return { bids, asks, lockState, lockLots: topLots };
  }

  let pBid = safePrice;
  let pAsk = safePrice;
  for (let i = 0; i < 5; i++) {
    const bp = i === 0 ? pBid : stepDownTwseTick(pBid);
    const ap = roundTwseTick(pAsk + getTwseTick(pAsk));

    const baseQty = Math.max(5, Math.round((safeVol / 90 + 12) * (0.5 + Math.random() * 1.4)));
    if ((i === 0 || bp < pBid - 1e-9) && bp >= limits.down - 1e-9) {
      bids.push({ price: bp, lots: baseQty });
      pBid = bp;
    }
    if (ap > pAsk + 1e-9 && ap <= limits.up + 1e-9) {
      asks.push({ price: ap, lots: Math.max(5, Math.round(baseQty * (0.6 + Math.random() * 1.1))) });
      pAsk = ap;
    }
  }
  return { bids, asks, lockState: null, lockLots: 0 };
}

// ---------------- 核心遊戲狀態類別 ----------------

class TwStockGameEngine {
  constructor(dataLib) {
    this.data = dataLib;
    this.state = null;
    this._tickAlerts = [];
    this._stockById = new Map((dataLib.TW_STOCKS_BASE || []).map((s) => [s.id, s]));
    this._catalogById = new Map((dataLib.REAL_ESTATE_CATALOG || []).map((c) => [c.id, c]));
    this._quarterById = new Map((dataLib.HISTORICAL_QUARTERS || []).map((q) => [q.id, q]));
  }

  _getStock(stockId) {
    return this._stockById.get(stockId) || null;
  }

  _getCatalogItem(catalogId) {
    return this._catalogById.get(catalogId) || null;
  }

  _pruneRumors() {
    if (!this.state || !Array.isArray(this.state.rumors)) return;
    if (this.state.rumors.length <= MAX_RUMORS_HISTORY) return;
    const active = this.state.rumors.filter((r) => r && !r.verified);
    const verified = this.state.rumors.filter((r) => r && r.verified);
    const maxVerified = Math.max(12, MAX_RUMORS_HISTORY - active.length);
    this.state.rumors = active.concat(verified.slice(0, maxVerified));
  }

  consumeTickAlerts() {
    const out = this._tickAlerts.slice();
    this._tickAlerts = [];
    return out;
  }

  _pushTickAlert(message, tone = 'info') {
    this._tickAlerts.push({ message, tone });
    if (this._tickAlerts.length > 20) this._tickAlerts.shift();
  }

  createNewGame(options = {}) {
    this._tickAlerts = [];
    const gameMode = options && options.mode === 'leek' ? 'leek' : 'normal';
    const startPrices = {};
    const stockHistory = {};
    const stocks = this.data.TW_STOCKS_BASE;

    stocks.forEach((s) => {
      startPrices[s.id] = s.basePrice;
      stockHistory[s.id] = this._generatePreGameHistory(s);
    });

    const startTaiex = 14800.0;
    const taiexHistory = [];
    let tCursor = startTaiex * 0.985;
    for (let i = -9; i <= 0; i++) {
      const open = tCursor;
      const close = i === 0 ? startTaiex : Number((open * (1 + gaussianRandom() * 0.008)).toFixed(2));
      const high = Number((Math.max(open, close) * (1 + Math.random() * 0.006)).toFixed(2));
      const low = Number((Math.min(open, close) * (1 - Math.random() * 0.006)).toFixed(2));
      taiexHistory.push({ label: `開局前`, open, high, low, close });
      tCursor = close;
    }

    const yearSched = buildYearSchedule(this.data, startPrices, startTaiex, [], gameMode, 1);

    // 房地產初始行情與房價指數歷史
    const housePriceHistory = [];
    let hCursor = 98.4;
    for (let i = 0; i < 10; i++) {
      hCursor = i === 9 ? 100.0 : Number((hCursor * (1 + (Math.random() - 0.45) * 0.004)).toFixed(2));
      housePriceHistory.push(hCursor);
    }
    const realEstatePrices = {};
    (this.data.REAL_ESTATE_CATALOG || []).forEach((item) => {
      realEstatePrices[item.id] = item.basePrice;
    });

    this.state = {
      runId: `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      status: 'premarket', // 'premarket' | 'trading' | 'postmarket' | 'annual_settlement' | 'bankrupt'
      gameMode, // 'normal' | 'leek'
      leekState:
        gameMode === 'leek'
          ? {
              phase: 'fatten', // 'fatten' (先養肥) | 'harvest' (收割期)
              peakNetAssets: INITIAL_CASH,
              harvestTriggeredDay: null,
              stockTraps: {}, // stockId -> { dir: -1 | 1, daysLeft: number }
              dailyReactionCount: {},
            }
          : null,
      year: 1,
      quarter: 1, // 1..4
      monthInQuarter: 1, // 1..3
      dayInMonth: 1, // 1..20
      totalDaysElapsed: 0,
      minuteIndex: 0, // 0..270

      // 玩家資產與負債
      cash: INITIAL_CASH,
      debt: 0,
      holdings: {}, // stockId -> { shares, avgCost, loanShares, loanAvgCost }
      dayLongs: {}, // stockId -> { shares, avgPrice, costBasisLocked } (現股當沖多單，13:30 強制沖銷)
      borrowedPool: {}, // stockId -> shares (已向 NPC 券商借入、尚未放空的券，僅限整張)
      borrowShorts: {}, // stockId -> { shares, avgPrice, proceedsLocked } (留倉借券空單)
      dayShorts: {}, // stockId -> { shares, avgPrice, proceedsLocked } (免借券當沖空單，13:30 強制回補)
      conditionalOrders: [], // 自動條件單：{ id, stockId, code, name, side, condition, targetPrice, qty, createdAt }
      conditionalOrderCounter: 1,
      todayForcedLiquidations: [], // 今日借款持股跌破 -15% 強制平倉紀錄
      realizedPnL: 0,
      totalInterestPaid: 0,
      totalBrokerFeePaid: 0,
      totalPoliceIncome: 0,
      policeDaysWorked: 0,

      // 房地產獨立 NPC 資產與房市指數
      housePriceIndex: 100.0,
      housePriceHistory,
      realEstatePrices,
      realEstateOwned: [],
      realEstateUidCounter: 1,
      totalRentIncome: 0,
      yearRentIncome: 0,
      housingEvent: null,
      housingEventCooldown: 8 + Math.floor(Math.random() * 8),

      // NPC 銀行與券商隨機政策狀態
      bankPolicy: {
        code: 'normal',
        label: gameMode === 'leek' ? '常態授信（無上限・季息 3%）' : '常態授信（5x・季息 3%）',
        banner: null,
        capMult: DEFAULT_BANK_LOAN_CAP_MULT,
        rate: QUARTERLY_LOAN_RATE,
        daysLeft: 0,
        stockDailyBias: 0,
        bondDailyBias: 0,
        goldDailyBias: 0,
        houseDailyBias: 0,
        biasDaysLeft: 0,
        tone: 'info',
      },
      bankPolicyCooldown: 10 + Math.floor(Math.random() * 9),
      brokerPolicy: {
        code: 'normal',
        label: gameMode === 'leek' ? '常態券源（無上限）' : '常態券源（3x）',
        banner: null,
        capMult: SHORT_LEVERAGE_CAP,
        feeMult: 1.0,
        daysLeft: 0,
        tone: 'info',
      },
      brokerPolicyCooldown: 12 + Math.floor(Math.random() * 10),

      // 年度／季／月實際期初追蹤（用於年報與小道消息實際驗證對齊）
      yearStartNetAssets: INITIAL_CASH,
      yearStartTaiex: startTaiex,
      quarterStartTaiex: startTaiex,
      quarterStartPrices: { ...startPrices },
      monthStartTaiex: startTaiex,
      monthStartPrices: { ...startPrices },
      yearTradesCount: 0,
      yearWinningSells: 0,
      yearTotalSells: 0,
      yearInterestPaid: 0,
      yearBrokerFeePaid: 0,
      yearPoliceIncome: 0,
      yearStockPnL: {},
      yearEquityCurve: [{ day: 0, netAssets: INITIAL_CASH, taiex: startTaiex }],
      quarterSnapshots: [],

      // 市場狀態
      taiex: startTaiex,
      taiexPrevClose: startTaiex,
      taiexHistory,
      prices: { ...startPrices },
      prevCloses: { ...startPrices },
      todayOpen: { ...startPrices },
      todayHigh: { ...startPrices },
      todayLow: { ...startPrices },
      todayVolume: {},
      limitLockState: {}, // stockId -> null | 'up_locked' | 'down_locked'
      limitLockVolume: {}, // stockId -> queued lots at limit
      limitLockCooldown: {}, // stockId -> minutes before re-locking
      stockHistory,

      // 年度排程（隱藏年份）
      yearSchedule: yearSched,
      usedQuarterIds: yearSched.quarters.map((q) => q.historicalQuarter.id),

      // 當前交易日資料
      currentDayPlan: null,
      currentIntraday: null,
      morningPaper: null,
      lastDayDebrief: null,
      intradayFlashLog: [],

      // 小道消息（每月 + 每季）
      rumorCounter: 1,
      rumors: [],
      unreadRumors: 0,

      // 交易流水帳
      tradeLog: [],

      // 結算 / 破產資訊
      annualReport: null,
      bankruptReason: null,
    };

    // 開局即發放「第 1 年 Q1 季度情報」與「第 1 個月情報」
    const initTrueProb = this._getRumorTrueProb();
    const q1Sched = yearSched.quarters[0];
    const qRumor = generateQuarterlyRumor(this.data, 1, 1, q1Sched, this.state.rumorCounter++, true, initTrueProb);
    const mRumor = generateMonthlyRumor(this.data, 1, 1, 1, q1Sched.monthlySummaries[0], this.state.rumorCounter++, true, initTrueProb);
    this.state.rumors.unshift(mRumor, qRumor);
    this.state.unreadRumors = 2;

    this._prepareCurrentDay();
    return this.state;
  }

  _getRumorTrueProb() {
    if (this.state && this.state.gameMode === 'leek') {
      return this.state.leekState && this.state.leekState.phase === 'harvest' ? 0.04 : 0.96;
    }
    return RUMOR_TRUE_PROB;
  }

  _generatePreGameHistory(stock) {
    const arr = [];
    let close = stock.basePrice;
    const rev = [];
    for (let i = 0; i < 10; i++) {
      const prev = roundTwseTick(close / (1 + gaussianRandom() * stock.baseVol * 0.65));
      const open = roundTwseTick(prev * (1 + gaussianRandom() * stock.baseVol * 0.25));
      const high = roundTwseTick(Math.max(open, close) * (1 + Math.random() * stock.baseVol * 0.45));
      const low = roundTwseTick(Math.min(open, close) * (1 - Math.random() * stock.baseVol * 0.45));
      rev.push({
        label: `前${i + 1}日`,
        open,
        high,
        low,
        close,
        volume: Math.round(2500 + Math.random() * 5000),
      });
      close = prev;
    }
    for (let i = rev.length - 1; i >= 0; i--) arr.push(rev[i]);
    return arr;
  }

  _getCurrentQuarterSchedule() {
    return this.state.yearSchedule.quarters[this.state.quarter - 1];
  }

  _getDayIndexInQuarter() {
    return (this.state.monthInQuarter - 1) * TRADING_DAYS_PER_MONTH + (this.state.dayInMonth - 1);
  }

  _prepareCurrentDay(skipIntraday = false) {
    const qSched = this._getCurrentQuarterSchedule();
    const dayIdx = this._getDayIndexInQuarter();
    const basePlan = qSched.days[dayIdx];

    if (this.state.dayInMonth === 1) {
      this.state.monthStartTaiex = this.state.taiex;
      this.state.monthStartPrices = { ...this.state.prices };
      if (this.state.monthInQuarter === 1) {
        this.state.quarterStartTaiex = this.state.taiex;
        this.state.quarterStartPrices = { ...this.state.prices };
      }
    }

    // 承接前一日實際收盤價（確保前一日利率事件或特殊調整後，今日昨收 100% 無縫銜接）
    const bp = this.state.bankPolicy || {};
    const hasRateBias = bp.biasDaysLeft > 0;
    const traps =
      this.state.gameMode === 'leek' && this.state.leekState && this.state.leekState.phase === 'harvest'
        ? this.state.leekState.stockTraps || {}
        : {};
    if (this.state.leekState) {
      this.state.leekState.dailyReactionCount = {};
    }

    const adjustedStocks = {};
    const weightSum = this.data.TW_STOCKS_BASE.reduce((acc, s) => acc + (s.weight || 0), 0);
    let weightedDayRet = 0;

    this.data.TW_STOCKS_BASE.forEach((s) => {
      const orig = basePlan.stocks[s.id];
      // 使用實際昨日收盤價作為今日基準，並以真實昨日收盤變動校準早報昨日漲幅
      const prevClose = this.state.totalDaysElapsed > 0 && this.state.prices[s.id] > 0 ? this.state.prices[s.id] : orig.prevClose;
      const limits = getDailyLimits(prevClose);

      let actualYesterdayRet = orig.yesterdayRet || 0;
      const hist = (this.state.stockHistory || {})[s.id];
      if (this.state.totalDaysElapsed > 0 && Array.isArray(hist) && hist.length >= 2) {
        const yClose = hist[hist.length - 1].close;
        const p2Close = hist[hist.length - 2].close;
        if (Number.isFinite(yClose) && Number.isFinite(p2Close) && p2Close > 0) {
          actualYesterdayRet = (yClose - p2Close) / p2Close;
        }
      }
      const overnightTrap = Boolean(orig.overnightTrap && actualYesterdayRet >= 0.032);

      let targetRet = orig.actualRet;
      let openRet = (orig.targetOpen - orig.prevClose) / Math.max(0.01, orig.prevClose);

      // 銀行利率／信用政策事件同步反映到股市、美債、黃金
      if (hasRateBias) {
        let bias = 0;
        if (s.assetType === 'bond') {
          bias = bp.bondDailyBias || 0;
        } else if (s.assetType === 'gold') {
          bias = bp.goldDailyBias || 0;
        } else if (s.id === 'finance' && (bp.stockDailyBias || 0) < 0) {
          // 升息時金控相對抗跌
          bias = (bp.stockDailyBias || 0) * 0.25;
        } else if (s.id === 'construction') {
          // 營建對利率更敏感
          bias = (bp.stockDailyBias || 0) * 1.45;
        } else {
          bias = bp.stockDailyBias || 0;
        }
        targetRet += bias;
        openRet += bias * 0.45;
      }

      // 隱藏收割期：針對前幾日買進／賣出的標的延續反向獵殺走勢
      const trap = traps[s.id];
      if (trap && trap.daysLeft > 0) {
        const trapShock = trap.dir * (0.036 + Math.random() * 0.034);
        targetRet = clamp(targetRet + trapShock, -0.098, 0.098);
        openRet = clamp(openRet + trapShock * 0.45, -0.095, 0.095);
        trap.daysLeft -= 1;
        if (trap.daysLeft <= 0) delete traps[s.id];
      }

      const targetOpen = clamp(roundTwseTick(prevClose * (1 + openRet)), limits.down, limits.up);
      const targetClose = clamp(roundTwseTick(prevClose * (1 + targetRet)), limits.down, limits.up);
      const actualRet = (targetClose - prevClose) / prevClose;

      adjustedStocks[s.id] = {
        ...orig,
        prevClose,
        targetOpen,
        targetClose,
        limits,
        actualRet,
        yesterdayRet: actualYesterdayRet,
        overnightTrap,
      };
      if (s.weight > 0) {
        weightedDayRet += (s.weight / weightSum) * actualRet;
      }
    });

    const taiexPrevClose = this.state.taiex;
    const taiexTargetClose = Number((taiexPrevClose * (1 + weightedDayRet)).toFixed(2));
    const dayPlan = {
      ...basePlan,
      marketRet: weightedDayRet,
      taiexPrevClose,
      taiexTargetClose,
      stocks: adjustedStocks,
    };

    this.state.currentDayPlan = dayPlan;
    this.state.currentIntraday = skipIntraday ? null : generateIntradayData(this.data, dayPlan);
    this.state.minuteIndex = 0;
    this.state.taiexPrevClose = taiexPrevClose;
    this.state.intradayFlashLog = [];
    this.state.todayForcedLiquidations = [];
    this.state.limitLockState = {};
    this.state.limitLockVolume = {};
    this.state.limitLockCooldown = {};

    this.data.TW_STOCKS_BASE.forEach((s) => {
      const prev = dayPlan.stocks[s.id].prevClose;
      this.state.prevCloses[s.id] = prev;
      this.state.prices[s.id] = prev;
      this.state.todayOpen[s.id] = dayPlan.stocks[s.id].targetOpen;
      this.state.todayHigh[s.id] = prev;
      this.state.todayLow[s.id] = prev;
      this.state.todayVolume[s.id] = 0;
      this.state.limitLockState[s.id] = null;
      this.state.limitLockVolume[s.id] = 0;
      this.state.limitLockCooldown[s.id] = 0;
    });

    this.state.morningPaper = generateMorningPaper(this.data, this.state, dayPlan);
    this.state.status = 'premarket';
  }

  // ---------------- 資產計算、政策額度、房地產估值與破產檢查 ----------------

  isUnlimitedMode() {
    return this.state && this.state.gameMode === 'leek';
  }

  getCurrentLoanRate() {
    return this.state && this.state.bankPolicy ? this.state.bankPolicy.rate : QUARTERLY_LOAN_RATE;
  }

  getCurrentLoanCapMult() {
    if (this.isUnlimitedMode()) return Infinity;
    return this.state && this.state.bankPolicy ? this.state.bankPolicy.capMult : DEFAULT_BANK_LOAN_CAP_MULT;
  }

  getMaxBorrowableTotal() {
    if (this.isUnlimitedMode()) return Infinity;
    const net = this.getNetAssets();
    if (net <= 0) return 0;
    return Math.max(0, Math.round(net * this.getCurrentLoanCapMult()));
  }

  getRemainingBorrowLimit() {
    if (this.isUnlimitedMode()) return Infinity;
    return Math.max(0, this.getMaxBorrowableTotal() - this.state.debt);
  }

  getCurrentBrokerCapMult() {
    if (this.isUnlimitedMode()) return Infinity;
    return this.state && this.state.brokerPolicy ? this.state.brokerPolicy.capMult : SHORT_LEVERAGE_CAP;
  }

  getCurrentBrokerFeeMult() {
    return this.state && this.state.brokerPolicy ? this.state.brokerPolicy.feeMult : 1.0;
  }

  getLimitLockStatus(stockId) {
    const lock = (this.state.limitLockState || {})[stockId] || null;
    const lots = Math.ceil((this.state.limitLockVolume || {})[stockId] || 0);
    return { lock, lots };
  }

  // 計算單一現股／ETF／黃金／美債持股「立即賣出實收淨值與淨損益」（含手續費與對應交易稅，與賣出預估 1 元不差）
  getHoldingValuation(stockId) {
    const pos = this.state.holdings[stockId];
    if (!pos || pos.shares <= 0) return null;
    const stock = this._getStock(stockId);
    const price = this.state.prices[stockId] || 0;
    const qty = pos.shares;
    const subtotal = Math.round(price * qty);
    const sellFee = Math.max(MIN_FEE, Math.round(subtotal * FEE_RATE));
    const taxRate = getAssetSellTaxRate(stock, false);
    const sellTax = Math.round(subtotal * taxRate);
    const netProceeds = Math.max(0, subtotal - sellFee - sellTax);
    const costBasis = pos.avgCost * qty;
    const pnl = Math.round(netProceeds - costBasis);
    const pnlPct = costBasis > 0 ? (pnl / costBasis) * 100 : 0;
    return {
      qty,
      price,
      subtotal,
      sellFee,
      sellTax,
      taxRate,
      netProceeds,
      costBasis: Math.round(costBasis),
      pnl,
      pnlPct,
    };
  }

  getPortfolioValue() {
    let val = 0;
    for (const stockId of Object.keys(this.state.holdings || {})) {
      const hv = this.getHoldingValuation(stockId);
      if (hv) val += hv.netProceeds;
    }
    return Math.round(val);
  }

  getHoldingsCostBasis() {
    let cost = 0;
    for (const pos of Object.values(this.state.holdings || {})) {
      if (pos && pos.shares > 0) {
        cost += pos.shares * pos.avgCost;
      }
    }
    return Math.round(cost);
  }

  // 房地產單一持有批次「立即賣出／換約實收淨值與損益」（支援多戶合併 qty；預售屋採完整 5 倍追索結算，暴跌逾 20% 淨值可為負）
  getRealEstatePropertyValuation(prop) {
    if (!prop) return { qty: 0, netValue: 0, costBasis: 0, pnl: 0, pnlPct: 0, fee: 0 };
    const qty = Math.max(1, Math.floor(Number(prop.qty) || 1));
    const livePrice =
      (this.state && this.state.realEstatePrices && this.state.realEstatePrices[prop.catalogId]) ||
      prop.currentPrice ||
      0;
    const totalCur = Math.round(livePrice * qty);
    const totalPur = Math.round((prop.purchasePrice || 0) * qty);
    if (prop.type === 'presale') {
      const fee = Math.round(totalCur * RE_PRESALE_TRANSFER_FEE);
      const netValue = Math.round((prop.downPayment || 0) + (totalCur - totalPur) - fee);
      const costBasis = Math.round(prop.downPayment || 0);
      const pnl = netValue - costBasis;
      const pnlPct = costBasis > 0 ? (pnl / costBasis) * 100 : 0;
      return { qty, netValue, costBasis, pnl, pnlPct, fee };
    }
    const fee = Math.round(totalCur * RE_SELL_FEE_RATE);
    const netValue = Math.max(0, Math.round(totalCur - fee));
    const costBasis = Math.round(prop.totalCost || totalPur);
    const pnl = netValue - costBasis;
    const pnlPct = costBasis > 0 ? (pnl / costBasis) * 100 : 0;
    return { qty, netValue, costBasis, pnl, pnlPct, fee };
  }

  getTotalRealEstateUnits() {
    return (this.state.realEstateOwned || []).reduce((acc, prop) => acc + Math.max(1, Math.floor(Number(prop.qty) || 1)), 0);
  }

  getMaxAffordableRealEstateUnits(catalogId) {
    const item = this._getCatalogItem(catalogId);
    if (!item) return 0;
    const currentPrice = (this.state.realEstatePrices || {})[item.id] || item.basePrice;
    const isPresale = item.type === 'presale';
    const unitCashOut = isPresale
      ? Math.round(currentPrice * item.downPaymentRatio)
      : currentPrice + Math.round(currentPrice * RE_BUY_FEE_RATE);
    if (unitCashOut <= 0 || this.state.cash < unitCashOut) return 0;
    return Math.floor(this.state.cash / unitCashOut);
  }

  // 將同標的（catalogId）持有房地產重疊合併為單一彙總列，方便批次查看與部分／全數出清
  getGroupedRealEstateOwned() {
    const owned = this.state.realEstateOwned || [];
    const byId = new Map();
    for (const prop of owned) {
      const qty = Math.max(1, Math.floor(Number(prop.qty) || 1));
      const val = this.getRealEstatePropertyValuation(prop);
      const curP = (this.state.realEstatePrices || {})[prop.catalogId] || prop.currentPrice;
      if (!byId.has(prop.catalogId)) {
        byId.set(prop.catalogId, {
          catalogId: prop.catalogId,
          name: prop.name,
          area: prop.area,
          type: prop.type,
          totalQty: 0,
          purchaseNotional: 0,
          currentPrice: curP,
          totalCostBasis: 0,
          totalNetValue: 0,
          totalPnl: 0,
          totalRentCollected: 0,
          monthlyRentRate: prop.monthlyRentRate || 0,
          minDeliveryDaysLeft: prop.type === 'presale' ? (prop.deliveryDaysLeft || 0) : 0,
          maxDeliveryDaysLeft: prop.type === 'presale' ? (prop.deliveryDaysLeft || 0) : 0,
          lots: [],
        });
      }
      const g = byId.get(prop.catalogId);
      g.totalQty += qty;
      g.purchaseNotional += (prop.purchasePrice || 0) * qty;
      g.currentPrice = curP;
      g.totalCostBasis += val.costBasis;
      g.totalNetValue += val.netValue;
      g.totalPnl += val.pnl;
      g.totalRentCollected += prop.totalRentCollected || 0;
      if (prop.type === 'presale') {
        const d = prop.deliveryDaysLeft || 0;
        if (d < g.minDeliveryDaysLeft) g.minDeliveryDaysLeft = d;
        if (d > g.maxDeliveryDaysLeft) g.maxDeliveryDaysLeft = d;
      }
      g.lots.push(prop);
    }

    const catalogOrder = (this.data.REAL_ESTATE_CATALOG || []).map((c) => c.id);
    const groups = Array.from(byId.values()).map((g) => {
      g.avgPurchasePrice = g.totalQty > 0 ? Math.round(g.purchaseNotional / g.totalQty) : g.currentPrice;
      g.totalPnlPct = g.totalCostBasis > 0 ? (g.totalPnl / g.totalCostBasis) * 100 : 0;
      g.estMonthlyRent = g.type === 'existing' ? Math.round(g.currentPrice * g.monthlyRentRate * g.totalQty) : 0;
      return g;
    });
    groups.sort((a, b) => catalogOrder.indexOf(a.catalogId) - catalogOrder.indexOf(b.catalogId));
    return groups;
  }

  getTotalRealEstateNetValue() {
    return Math.round(
      (this.state.realEstateOwned || []).reduce((acc, prop) => acc + this.getRealEstatePropertyValuation(prop).netValue, 0)
    );
  }

  getTotalRealEstateCostBasis() {
    return Math.round(
      (this.state.realEstateOwned || []).reduce((acc, prop) => acc + this.getRealEstatePropertyValuation(prop).costBasis, 0)
    );
  }

  // 當沖多單「立即平倉實收淨值與損益」（已計賣出手續費與當沖交易稅，與實際沖銷 1 元不差）
  getDayLongValuation(stockId) {
    const pos = (this.state.dayLongs || {})[stockId];
    if (!pos || pos.shares <= 0) return null;
    const stock = this.data.TW_STOCKS_BASE.find((s) => s.id === stockId);
    const price = this.state.prices[stockId] || 0;
    const qty = pos.shares;
    const sellSubtotal = Math.round(price * qty);
    const sellFee = Math.max(MIN_FEE, Math.round(sellSubtotal * FEE_RATE));
    const taxRate = getAssetSellTaxRate(stock, true);
    const dayTax = Math.round(sellSubtotal * taxRate);
    const netProceeds = Math.max(0, sellSubtotal - sellFee - dayTax);
    const costBasis = Math.round(pos.costBasisLocked);
    const pnl = netProceeds - costBasis;
    const pnlPct = costBasis > 0 ? (pnl / costBasis) * 100 : 0;
    return {
      qty,
      price,
      sellSubtotal,
      sellFee,
      dayTax,
      taxRate,
      netProceeds,
      costBasis,
      pnl,
      pnlPct,
    };
  }

  // 當沖空單／借券空單「立即回補成本與損益」（已計回補買進手續費，與實際回補 1 元不差）
  getShortValuation(stockId, mode = 'day') {
    const map = mode === 'day' ? this.state.dayShorts : this.state.borrowShorts;
    const pos = (map || {})[stockId];
    if (!pos || pos.shares <= 0) return null;
    const price = this.state.prices[stockId] || 0;
    const qty = pos.shares;
    const buySubtotal = Math.round(price * qty);
    const buyFee = Math.max(MIN_FEE, Math.round(buySubtotal * FEE_RATE));
    const buyTotalCost = buySubtotal + buyFee;
    const proceedsLocked = Math.round(pos.proceedsLocked);
    const pnl = proceedsLocked - buyTotalCost;
    const pnlPct = proceedsLocked > 0 ? (pnl / proceedsLocked) * 100 : 0;
    return {
      qty,
      price,
      buySubtotal,
      buyFee,
      buyTotalCost,
      proceedsLocked,
      pnl,
      pnlPct,
    };
  }

  getDayLongUnrealizedPnL() {
    let pnl = 0;
    for (const stockId of Object.keys(this.state.dayLongs || {})) {
      const v = this.getDayLongValuation(stockId);
      if (v) pnl += v.pnl;
    }
    return Math.round(pnl);
  }

  getTotalDayLongNotional() {
    let total = 0;
    for (const [stockId, pos] of Object.entries(this.state.dayLongs || {})) {
      if (pos && pos.shares > 0) {
        total += pos.shares * (this.state.prices[stockId] || 0);
      }
    }
    return Math.round(total);
  }

  getShortUnrealizedPnL() {
    let pnl = 0;
    for (const stockId of Object.keys(this.state.dayShorts || {})) {
      const v = this.getShortValuation(stockId, 'day');
      if (v) pnl += v.pnl;
    }
    for (const stockId of Object.keys(this.state.borrowShorts || {})) {
      const v = this.getShortValuation(stockId, 'borrow');
      if (v) pnl += v.pnl;
    }
    return Math.round(pnl);
  }

  getTotalShortNotional() {
    let total = 0;
    const sumMap = (map) => {
      if (!map) return;
      for (const [stockId, pos] of Object.entries(map)) {
        if (pos && pos.shares > 0) {
          total += pos.shares * (this.state.prices[stockId] || 0);
        }
      }
    };
    sumMap(this.state.dayShorts);
    sumMap(this.state.borrowShorts);
    return Math.round(total);
  }

  getEstimatedDailyBorrowFee() {
    let notional = 0;
    for (const [stockId, shares] of Object.entries(this.state.borrowedPool || {})) {
      if (shares > 0) notional += shares * (this.state.prices[stockId] || 0);
    }
    for (const [stockId, pos] of Object.entries(this.state.borrowShorts || {})) {
      if (pos && pos.shares > 0) notional += pos.shares * (this.state.prices[stockId] || 0);
    }
    if (notional <= 0) return 0;
    return Math.max(10, Math.round(notional * DAILY_BORROW_FEE_RATE * this.getCurrentBrokerFeeMult()));
  }

  getNetAssets() {
    return Math.round(
      this.state.cash +
        this.getPortfolioValue() +
        this.getTotalRealEstateNetValue() +
        this.getDayLongUnrealizedPnL() +
        this.getShortUnrealizedPnL() -
        this.state.debt
    );
  }

  // 已實現淨資產（不含尚未賣出／尚未強制平倉之階段性浮盈或浮虧）
  getRealizedNetAssets() {
    return Math.round(this.state.cash + this.getHoldingsCostBasis() + this.getTotalRealEstateCostBasis() - this.state.debt);
  }

  getShortMarginAvailable() {
    if (this.isUnlimitedMode()) return Infinity;
    const net = this.getNetAssets();
    if (net <= 0) return 0;
    return Math.max(
      0,
      Math.round(net * this.getCurrentBrokerCapMult() - this.getTotalShortNotional() - this.getTotalDayLongNotional())
    );
  }

  getEstimatedQuarterlyInterest() {
    return Math.round(this.state.debt * this.getCurrentLoanRate());
  }

  getDaysUntilQuarterInterest() {
    const dayInQ = (this.state.monthInQuarter - 1) * TRADING_DAYS_PER_MONTH + this.state.dayInMonth;
    return DAYS_PER_QUARTER - dayInQ + 1;
  }

  // 僅於已實現淨資產（不含未賣出／未強制平倉之階段性浮虧）<= 0 時才觸發破產
  checkBankruptcy(contextReason) {
    if (this.state.status === 'bankrupt') return true;
    const realizedNet = this.getRealizedNetAssets();
    if (realizedNet <= 0) {
      this.state.status = 'bankrupt';
      this.state.bankruptReason =
        contextReason ||
        (this.state.debt > 0
          ? '平倉結算、強制平倉或利息扣除後，已實現淨資產歸零（或負數），破產清算！'
          : '已實現淨資產歸零，無法繼續參與市場交易。');
      return true;
    }
    return false;
  }

  // ---------------- 開盤與逐分推進 ----------------

  startTradingDay() {
    if (this.state.status !== 'premarket') return;
    if (!this.state.currentIntraday && this.state.currentDayPlan) {
      this.state.currentIntraday = generateIntradayData(this.data, this.state.currentDayPlan);
    }
    this.state.status = 'trading';
    this.state.minuteIndex = 0;
    this._applyMinuteTick(0);
    this._addFlash('09:00', '台股正式開盤！多空交戰開始。', 'info');
  }

  stepMinutes(deltaMinutes = 1) {
    if (this.state.status !== 'trading') return { closed: false, bankrupt: false };
    const step = Math.floor(Number(deltaMinutes));
    if (!Number.isSafeInteger(step) || step <= 0) {
      return { closed: false, bankrupt: false };
    }
    const nextMin = Math.min(MINUTES_PER_DAY, this.state.minuteIndex + step);

    for (let m = this.state.minuteIndex + 1; m <= nextMin; m++) {
      this._applyMinuteTick(m);
      if (this.state.status === 'bankrupt') {
        this.state.minuteIndex = m;
        return { closed: false, bankrupt: true };
      }
    }
    this.state.minuteIndex = nextMin;

    if (this.state.minuteIndex >= MINUTES_PER_DAY) {
      this._finalizeTradingDay(false);
      return { closed: true, bankrupt: this.state.status === 'bankrupt' };
    }
    return { closed: false, bankrupt: false };
  }

  skipToMarketClose() {
    if (this.state.status === 'premarket') {
      this.startTradingDay();
    }
    if (this.state.status !== 'trading') return;
    return this.stepMinutes(MINUTES_PER_DAY - this.state.minuteIndex);
  }

  _applyMinuteTick(minuteIdx) {
    this.state.minuteIndex = minuteIdx;
    const intraday = this.state.currentIntraday;
    const dayPlan = this.state.currentDayPlan;
    const clock = formatMinuteToClock(minuteIdx);

    this.state.taiex = Number((this.state.taiexPrevClose * intraday.taiexRel[minuteIdx]).toFixed(2));
    this.state.limitLockState = this.state.limitLockState || {};
    this.state.limitLockVolume = this.state.limitLockVolume || {};
    this.state.limitLockCooldown = this.state.limitLockCooldown || {};

    this.data.TW_STOCKS_BASE.forEach((s) => {
      const p = intraday.series[s.id].prices[minuteIdx];
      const v = intraday.series[s.id].volumes[minuteIdx];
      const prev = this.state.prevCloses[s.id];
      const limits = dayPlan.stocks[s.id].limits;
      const oldPrice = this.state.prices[s.id];
      const oldLock = this.state.limitLockState[s.id] || null;
      const cd = this.state.limitLockCooldown[s.id] || 0;
      if (cd > 0) this.state.limitLockCooldown[s.id] = cd - 1;

      this.state.prices[s.id] = p;
      if (minuteIdx === 0) {
        this.state.todayOpen[s.id] = p;
        this.state.todayHigh[s.id] = p;
        this.state.todayLow[s.id] = p;
        this.state.todayVolume[s.id] = v;
      } else {
        if (p > this.state.todayHigh[s.id]) this.state.todayHigh[s.id] = p;
        if (p < this.state.todayLow[s.id]) this.state.todayLow[s.id] = p;
        this.state.todayVolume[s.id] += v;
      }

      // 每日 ±10% 漲跌停與「依買賣狀況鎖死／打開交易」機制
      const canLimitUp = limits.up > prev + 1e-9;
      const canLimitDown = limits.down < prev - 1e-9;
      if (canLimitUp && p >= limits.up - 1e-9) {
        const effOldLock = oldLock === 'up_locked' ? 'up_locked' : null;
        if (oldLock === 'down_locked') {
          this.state.limitLockState[s.id] = null;
          this.state.limitLockVolume[s.id] = 0;
        }
        const futureDip = minuteIdx < MINUTES_PER_DAY && intraday.series[s.id].prices[minuteIdx + 1] < limits.up - 1e-9;
        if (!effOldLock && (this.state.limitLockCooldown[s.id] || 0) <= 0) {
          const buyDemandStrength =
            0.52 +
            (dayPlan.stocks[s.id].chips.foreignNet > 0 ? 0.14 : 0) +
            (dayPlan.stocks[s.id].actualRet >= 0.095 ? 0.18 : 0) -
            (futureDip ? 0.35 : 0);
          if (Math.random() < clamp(buyDemandStrength, 0.15, 0.90)) {
            const lots = Math.round(1400 + Math.random() * 6800);
            this.state.limitLockState[s.id] = 'up_locked';
            this.state.limitLockVolume[s.id] = lots;
            this._addFlash(clock, `🔒 【${s.name}】漲停鎖死 (${formatTwsePrice(p)})！委買高掛 ${lots.toLocaleString()} 張，暫鎖買進／回補！`, 'up');
          }
        } else if (effOldLock === 'up_locked') {
          // 依買賣成交狀況動態增減排隊張數，高量或買盤轉弱時有機會打開漲停
          const deltaLots = Math.round((Math.random() - (futureDip ? 0.65 : 0.44)) * 380);
          const nextLots = Math.max(0, (this.state.limitLockVolume[s.id] || 0) + deltaLots);
          if (nextLots < 180 || (futureDip && Math.random() < 0.35)) {
            this.state.limitLockState[s.id] = null;
            this.state.limitLockVolume[s.id] = 0;
            this.state.limitLockCooldown[s.id] = 4;
            this._addFlash(clock, `🔓 【${s.name}】大單敲開漲停！買賣雙方恢復撮合。`, 'warn');
          } else {
            this.state.limitLockVolume[s.id] = nextLots;
          }
        }
      } else if (canLimitDown && p <= limits.down + 1e-9) {
        const effOldLock = oldLock === 'down_locked' ? 'down_locked' : null;
        if (oldLock === 'up_locked') {
          this.state.limitLockState[s.id] = null;
          this.state.limitLockVolume[s.id] = 0;
        }
        const futureBounce = minuteIdx < MINUTES_PER_DAY && intraday.series[s.id].prices[minuteIdx + 1] > limits.down + 1e-9;
        if (!effOldLock && (this.state.limitLockCooldown[s.id] || 0) <= 0) {
          const sellPressure =
            0.52 +
            (dayPlan.stocks[s.id].chips.foreignNet < 0 ? 0.14 : 0) +
            (dayPlan.stocks[s.id].actualRet <= -0.095 ? 0.18 : 0) -
            (futureBounce ? 0.35 : 0);
          if (Math.random() < clamp(sellPressure, 0.15, 0.90)) {
            const lots = Math.round(1400 + Math.random() * 6800);
            this.state.limitLockState[s.id] = 'down_locked';
            this.state.limitLockVolume[s.id] = lots;
            this._addFlash(clock, `🔒 【${s.name}】跌停鎖死 (${formatTwsePrice(p)})！委賣高掛 ${lots.toLocaleString()} 張，暫鎖賣出！`, 'down');
          }
        } else if (effOldLock === 'down_locked') {
          const deltaLots = Math.round((Math.random() - (futureBounce ? 0.65 : 0.44)) * 380);
          const nextLots = Math.max(0, (this.state.limitLockVolume[s.id] || 0) + deltaLots);
          if (nextLots < 180 || (futureBounce && Math.random() < 0.35)) {
            this.state.limitLockState[s.id] = null;
            this.state.limitLockVolume[s.id] = 0;
            this.state.limitLockCooldown[s.id] = 4;
            this._addFlash(clock, `🔓 【${s.name}】低接買盤敲開跌停！買賣雙方恢復撮合。`, 'warn');
          } else {
            this.state.limitLockVolume[s.id] = nextLots;
          }
        }
      } else {
        if (oldLock) {
          this._addFlash(clock, `🔓 【${s.name}】已打開${oldLock === 'up_locked' ? '漲停' : '跌停'}鎖死，恢復正常交易！`, 'info');
          this.state.limitLockCooldown[s.id] = 2;
        }
        this.state.limitLockState[s.id] = null;
        this.state.limitLockVolume[s.id] = 0;
      }

      // 盤中即時快訊觸發（漲停、跌停、隔日沖殺盤）
      if (minuteIdx > 0) {
        if (canLimitUp && p >= limits.up && oldPrice < limits.up && !this.state.limitLockState[s.id]) {
          this._addFlash(clock, `🔥 【${s.name}】急拉亮燈漲停 (${formatTwsePrice(p)})！`, 'up');
        } else if (canLimitDown && p <= limits.down && oldPrice > limits.down && !this.state.limitLockState[s.id]) {
          this._addFlash(clock, `❄️ 【${s.name}】賣壓湧現打入跌停 (${formatTwsePrice(p)})！`, 'down');
        } else if (
          minuteIdx === 30 &&
          dayPlan.stocks[s.id].overnightTrap &&
          p < this.state.todayOpen[s.id] * 0.975
        ) {
          this._addFlash(clock, `⚡ 【${s.name}】早盤開高後湧現大單倒貨，疑似隔日沖獲利了結！`, 'warn');
        } else if (minuteIdx === 120 && Math.abs((p - prev) / prev) >= 0.055 && Math.random() < 0.35) {
          const dirTxt = p > prev ? '強勢大漲' : '急殺走弱';
          this._addFlash(
            clock,
            `📢 午盤焦點：【${s.name}】盤中${dirTxt} ${(((p - prev) / prev) * 100).toFixed(1)}%！`,
            p > prev ? 'up' : 'down'
          );
        }
      }
    });

    // 1) 檢查「借款買股下跌達 15% 以上強制平倉」
    this._checkLoanForcedLiquidations(minuteIdx);

    // 2) 檢查並自動執行玩家設定之「條件單（自動買入／賣出）」
    if (this.state.status === 'trading') {
      this._checkAndExecuteConditionalOrders(minuteIdx);
    }
  }

  _addFlash(clock, message, tone = 'info') {
    this.state.intradayFlashLog.unshift({ clock, message, tone });
    if (this.state.intradayFlashLog.length > 25) {
      this.state.intradayFlashLog.pop();
    }
  }

  // ---------------- 借款買股下跌 >= 15% 強制平倉機制 ----------------

  _checkLoanForcedLiquidations(minuteIdx) {
    if (this.state.status !== 'trading' || this.state.debt <= 0) return;
    const clock = formatMinuteToClock(minuteIdx);

    for (const stockId of Object.keys(this.state.holdings || {})) {
      if (this.state.debt <= 0) break;
      const pos = this.state.holdings[stockId];
      if (!pos || !(pos.loanShares > 0) || !(pos.loanAvgCost > 0)) continue;

      const curPrice = this.state.prices[stockId];
      const dropRatio = (pos.loanAvgCost - curPrice) / pos.loanAvgCost;
      if (dropRatio >= LOAN_FORCE_LIQUIDATION_DROP - 1e-9) {
        const stock = this._getStock(stockId);
        if (!stock) continue;
        const liqQty = Math.min(pos.shares, pos.loanShares);
        const subtotal = Math.round(curPrice * liqQty);
        const fee = Math.max(MIN_FEE, Math.round(subtotal * FEE_RATE));
        const tax = Math.round(subtotal * getAssetSellTaxRate(stock, false));
        const netProceeds = Math.max(0, subtotal - fee - tax);
        const realized = Math.round(netProceeds - pos.avgCost * liqQty);

        // 強制平倉所得優先償還銀行借款，餘額入現金
        const repay = Math.min(this.state.debt, netProceeds);
        this.state.debt -= repay;
        this.state.cash += netProceeds - repay;

        this.state.realizedPnL += realized;
        this.state.yearTradesCount += 1;
        this.state.yearTotalSells += 1;
        if (realized > 0) this.state.yearWinningSells += 1;
        this.state.yearStockPnL[stockId] = (this.state.yearStockPnL[stockId] || 0) + realized;

        pos.shares -= liqQty;
        pos.loanShares = 0;
        pos.loanAvgCost = 0;
        if (pos.shares <= 0) {
          delete this.state.holdings[stockId];
        }

        const dropPctStr = (dropRatio * 100).toFixed(1);
        const alertMsg = `🚨 強制平倉：【${stock.name}】借款買進部位跌幅達 -${dropPctStr}%（≥15%），已強平 ${liqQty.toLocaleString()} 股 @ ${formatTwsePrice(curPrice)}，優先清償借款 ${formatCurrency(repay)}！`;

        this.state.tradeLog.unshift({
          time: `Y${this.state.year}Q${this.state.quarter} M${this.state.monthInQuarter}D${this.state.dayInMonth} ${clock}`,
          side: 'force_liq',
          stockId,
          code: stock.code,
          name: stock.name,
          qty: liqQty,
          price: curPrice,
          total: netProceeds,
          pnl: realized,
        });
        if (this.state.tradeLog.length > 80) this.state.tradeLog.pop();

        this.state.todayForcedLiquidations = this.state.todayForcedLiquidations || [];
        this.state.todayForcedLiquidations.push({
          stockId,
          code: stock.code,
          name: stock.name,
          qty: liqQty,
          price: curPrice,
          dropPct: Number(dropPctStr),
          repaid: repay,
          realized,
        });

        this._addFlash(clock, alertMsg, 'down');
        this._pushTickAlert(alertMsg, 'error');

        // 若借款已全數清償，解除其餘持股的借貸監控標記
        if (this.state.debt <= 0) {
          Object.values(this.state.holdings).forEach((p) => {
            if (p) {
              p.loanShares = 0;
              p.loanAvgCost = 0;
            }
          });
        }

        if (this.checkBankruptcy(`【${stock.name}】借款持股暴跌逾 15% 遭強制平倉後，已實現淨資產歸零或為負數，破產出場！`)) {
          return;
        }
      }
    }
  }

  // ---------------- 漲跌停鎖死反向單敲開 & 特殊模式盤勢反饋 ----------------

  _consumeLimitLock(stockId, qty, side) {
    if (!this.state.limitLockState) return;
    const lock = this.state.limitLockState[stockId];
    if (!lock) return;
    // 依真實股數比例（qty / 1000 張）消耗排隊量，避免 1 股零股誤扣 1 整張
    const lotsImpact = Math.max(0.001, qty / 1000);
    const stock = this._getStock(stockId);
    const clock = formatMinuteToClock(this.state.minuteIndex);
    this.state.limitLockCooldown = this.state.limitLockCooldown || {};

    if (lock === 'up_locked' && side === 'sell') {
      const nextLots = (this.state.limitLockVolume[stockId] || 0) - lotsImpact;
      if (nextLots <= 1e-6) {
        this.state.limitLockState[stockId] = null;
        this.state.limitLockVolume[stockId] = 0;
        this.state.limitLockCooldown[stockId] = 5;
        if (stock) this._addFlash(clock, `🔓 大額賣壓湧入，【${stock.name}】漲停鎖死已被敲開！`, 'warn');
      } else {
        this.state.limitLockVolume[stockId] = nextLots;
      }
    } else if (lock === 'down_locked' && side === 'buy') {
      const nextLots = (this.state.limitLockVolume[stockId] || 0) - lotsImpact;
      if (nextLots <= 1e-6) {
        this.state.limitLockState[stockId] = null;
        this.state.limitLockVolume[stockId] = 0;
        this.state.limitLockCooldown[stockId] = 5;
        if (stock) this._addFlash(clock, `🔓 大額買盤進場，【${stock.name}】跌停鎖死已被敲開！`, 'warn');
      } else {
        this.state.limitLockVolume[stockId] = nextLots;
      }
    }
  }

  _applyLeekTradeReaction(stockId, actionDir, tradeNotional = 0) {
    if (this.state.gameMode !== 'leek' || !this.state.leekState) return;
    if (this.state.status !== 'trading' || !this.state.currentIntraday || !this.state.currentDayPlan) return;

    const series = this.state.currentIntraday.series[stockId];
    const planStock = this.state.currentDayPlan.stocks[stockId];
    const stock = this._getStock(stockId);
    if (!series || !planStock || !stock) return;

    const m = this.state.minuteIndex;
    const limits = planStock.limits;
    const curPrice = this.state.prices[stockId];
    const phase = this.state.leekState.phase;
    this.state.leekState.dailyReactionCount = this.state.leekState.dailyReactionCount || {};

    // 計算玩家目前在該標的的淨方向曝險（避免 1 股零股反向交易把大額部位的收割陷阱翻轉）
    const longSh =
      ((this.state.holdings[stockId] && this.state.holdings[stockId].shares) || 0) +
      ((this.state.dayLongs && this.state.dayLongs[stockId] && this.state.dayLongs[stockId].shares) || 0);
    const shortSh =
      ((this.state.dayShorts && this.state.dayShorts[stockId] && this.state.dayShorts[stockId].shares) || 0) +
      ((this.state.borrowShorts && this.state.borrowShorts[stockId] && this.state.borrowShorts[stockId].shares) || 0);
    const netExposureSh = longSh - shortSh;
    const posNotional = Math.abs(netExposureSh) * curPrice;

    if (phase === 'fatten') {
      // 養肥期：單檔每日最多觸發 1 次且需達實質門檻，防止連買 1 股零股無限複利拉漲停
      if (tradeNotional < 20000 || (this.state.leekState.dailyReactionCount[stockId] || 0) >= 1) return;
      this.state.leekState.dailyReactionCount[stockId] = (this.state.leekState.dailyReactionCount[stockId] || 0) + 1;
      const tailwindDir = actionDir === 'buy' ? 1 : -1;
      const mag = 0.008 + Math.random() * 0.010;
      const rampLen = 28;
      for (let k = m + 1; k <= MINUTES_PER_DAY; k++) {
        const ramp = Math.min(1, (k - m) / rampLen);
        const p = series.prices[k];
        series.prices[k] = clamp(roundTwseTick(p * (1 + tailwindDir * mag * ramp)), limits.down, limits.up);
      }
    } else if (phase === 'harvest') {
      // 收割期：若仍有明顯淨部位，陷阱一律朝向「不利玩家淨部位」施壓；微小零股交易不覆寫既有大部位陷阱
      if (posNotional >= 50000 && tradeNotional < Math.min(20000, posNotional * 0.05)) {
        return;
      }
      const shockDir = netExposureSh > 0 ? -1 : netExposureSh < 0 ? 1 : actionDir === 'buy' ? -1 : 1;
      const isMeaningful = tradeNotional >= 20000 || posNotional >= 20000;
      const mag = (isMeaningful ? 0.052 : 0.032) + Math.random() * 0.038;
      const rampLen = 18;
      for (let k = m + 1; k <= MINUTES_PER_DAY; k++) {
        const ramp = Math.min(1, (k - m) / rampLen);
        const target = curPrice * (1 + shockDir * mag * ramp);
        const orig = series.prices[k];
        const blended = shockDir < 0 ? Math.min(orig, target) : Math.max(orig, target);
        series.prices[k] = clamp(roundTwseTick(blended), limits.down, limits.up);
      }
      this.state.leekState.stockTraps = this.state.leekState.stockTraps || {};
      this.state.leekState.stockTraps[stockId] = {
        dir: shockDir,
        daysLeft: 2 + Math.floor(Math.random() * 2),
      };
    }

    // 若調整的標的為權值股，同步更新剩餘分鐘的加權指數路徑
    if (stock.weight > 0) {
      const weightSum = this.data.TW_STOCKS_BASE.reduce((acc, s) => acc + (s.weight || 0), 0);
      for (let k = m + 1; k <= MINUTES_PER_DAY; k++) {
        let weightedRel = 0;
        this.data.TW_STOCKS_BASE.forEach((s) => {
          if (!(s.weight > 0)) return;
          const pClose = this.state.prevCloses[s.id] || 1;
          weightedRel += (s.weight / weightSum) * (this.state.currentIntraday.series[s.id].prices[k] / pClose);
        });
        this.state.currentIntraday.taiexRel[k] = weightedRel;
      }
    }
  }

  _checkLeekHarvestTransition(extraShortNotional = 0) {
    if (this.state.gameMode !== 'leek' || !this.state.leekState) return;
    const net = this.getNetAssets();
    this.state.leekState.peakNetAssets = Math.max(this.state.leekState.peakNetAssets || INITIAL_CASH, net);
    if (this.state.leekState.phase !== 'fatten') return;

    const days = this.state.totalDaysElapsed;
    const shortExposure = Math.max(this.getTotalShortNotional(), extraShortNotional);
    const highProfitOrLeverage =
      days >= 40 &&
      (net >= INITIAL_CASH * 2.0 || this.state.debt >= 2000000 || shortExposure >= 1500000);
    const timeMature = days >= 80;

    if (highProfitOrLeverage || timeMature) {
      this.state.leekState.phase = 'harvest';
      this.state.leekState.harvestTriggeredDay = days;
    }
  }

  // ---------------- 自動條件單（到價自動買入／賣出） ----------------

  addConditionalOrder(stockId, side, condition, targetPrice, shares) {
    if (this.state.status === 'bankrupt') return { ok: false, message: '帳戶已破產清算' };
    if (this.state.status === 'annual_settlement') return { ok: false, message: '年度結算畫面暫停新增條件單' };
    const stock = this._getStock(stockId);
    if (!stock) return { ok: false, message: '無效標的' };
    if (side !== 'buy' && side !== 'sell') return { ok: false, message: '條件單方向無效' };
    if (condition !== 'lte' && condition !== 'gte') return { ok: false, message: '觸發條件無效' };

    const rawPrice = Number(targetPrice);
    if (!Number.isFinite(rawPrice) || rawPrice < 1.0 || rawPrice > 1e7) {
      return { ok: false, message: '請輸入有效觸發價格（1.00 ～ 10,000,000 元）' };
    }
    const alignedPrice = roundTwseTick(rawPrice);

    const qty = Math.floor(Number(shares));
    if (!Number.isSafeInteger(qty) || qty <= 0 || alignedPrice * qty > MAX_SAFE_DEBT) {
      return { ok: false, message: '請輸入有效委託股數' };
    }

    this.state.conditionalOrders = this.state.conditionalOrders || [];
    if (this.state.conditionalOrders.length >= 30) {
      return { ok: false, message: '同時有效條件單上限為 30 筆，請先取消不需要的委託' };
    }

    const id = `cond_${this.state.conditionalOrderCounter++}`;
    const order = {
      id,
      stockId,
      code: stock.code,
      name: stock.name,
      side,
      condition,
      targetPrice: alignedPrice,
      qty,
      createdAt: `Y${this.state.year}Q${this.state.quarter} M${this.state.monthInQuarter}D${this.state.dayInMonth} ${formatMinuteToClock(this.state.minuteIndex)}`,
    };
    this.state.conditionalOrders.unshift(order);

    const condTxt = condition === 'lte' ? '跌至 ≤' : '漲至 ≥';
    const sideTxt = side === 'buy' ? '自動買入' : '自動賣出';
    return {
      ok: true,
      order,
      message: `🎯 已掛條件單：【${stock.name}】${condTxt} ${formatTwsePrice(alignedPrice)} 元時${sideTxt} ${qty.toLocaleString()} 股`,
    };
  }

  cancelConditionalOrder(orderId) {
    this.state.conditionalOrders = this.state.conditionalOrders || [];
    const idx = this.state.conditionalOrders.findIndex((o) => o.id === orderId);
    if (idx < 0) return { ok: false, message: '找不到該筆條件單' };
    const [removed] = this.state.conditionalOrders.splice(idx, 1);
    return {
      ok: true,
      message: `已取消【${removed.name}】${removed.side === 'buy' ? '自動買入' : '自動賣出'}條件單 (@ ${formatTwsePrice(removed.targetPrice)})`,
    };
  }

  _checkAndExecuteConditionalOrders(minuteIdx) {
    if (this.state.status !== 'trading') return;
    const list = this.state.conditionalOrders || [];
    if (list.length === 0) return;

    const clock = formatMinuteToClock(minuteIdx);
    // 採 FIFO（先掛先執行）且同分鐘內優先執行賣出單釋放資金，再執行買入單
    const fifo = list.slice().reverse();
    const snapshot = fifo.filter((o) => o.side === 'sell').concat(fifo.filter((o) => o.side !== 'sell'));

    for (const ord of snapshot) {
      if (this.state.status !== 'trading') break;
      const price = this.state.prices[ord.stockId];
      if (!Number.isFinite(price)) continue;

      const hit =
        (ord.condition === 'lte' && price <= ord.targetPrice + 1e-9) ||
        (ord.condition === 'gte' && price >= ord.targetPrice - 1e-9);
      if (!hit) continue;

      // 漲停鎖死暫緩自動買進、跌停鎖死暫緩自動賣出（保留條件單，待打開鎖死即撮合）
      const lockInfo = this.getLimitLockStatus(ord.stockId);
      if (ord.side === 'buy' && lockInfo.lock === 'up_locked') continue;
      if (ord.side === 'sell' && lockInfo.lock === 'down_locked') continue;

      // 先移出待觸發清單避免重複觸發
      const idx = this.state.conditionalOrders.findIndex((x) => x.id === ord.id);
      if (idx >= 0) this.state.conditionalOrders.splice(idx, 1);

      if (ord.side === 'buy') {
        const res = this.buyStock(ord.stockId, ord.qty, 'cond_buy');
        if (res.ok) {
          const msg = `🎯 條件單自動買進：【${ord.name}】${ord.qty.toLocaleString()} 股 @ ${formatTwsePrice(price)}`;
          this._addFlash(clock, msg, 'up');
          this._pushTickAlert(msg, 'success');
        } else {
          const msg = `⚠️ 條件買單觸價失效：【${ord.name}】達 ${formatTwsePrice(price)} 元但${res.message}`;
          this._addFlash(clock, msg, 'warn');
          this._pushTickAlert(msg, 'error');
        }
      } else {
        const held = this.state.holdings[ord.stockId];
        const sellQty = held ? Math.min(ord.qty, held.shares) : 0;
        if (sellQty > 0) {
          const res = this.sellStock(ord.stockId, sellQty, 'cond_sell');
          if (res.ok) {
            const pnlTxt = `${res.realized >= 0 ? '+' : ''}${formatCurrency(res.realized)}`;
            const msg = `🎯 條件單自動賣出：【${ord.name}】${sellQty.toLocaleString()} 股 @ ${formatTwsePrice(price)}（損益 ${pnlTxt}）`;
            this._addFlash(clock, msg, res.realized >= 0 ? 'up' : 'down');
            this._pushTickAlert(msg, 'success');
          } else {
            const msg = `⚠️ 條件賣單觸價失敗：【${ord.name}】達 ${formatTwsePrice(price)} 元但${res.message}`;
            this._addFlash(clock, msg, 'warn');
            this._pushTickAlert(msg, 'error');
          }
        } else {
          const msg = `⚠️ 條件賣單觸價取消：【${ord.name}】達 ${formatTwsePrice(price)} 元但目前無現股持股`;
          this._addFlash(clock, msg, 'warn');
          this._pushTickAlert(msg, 'info');
        }
      }
    }
  }

  // ---------------- 下單買賣（支援張與零股、真實台股手續費與各類標的交易稅、漲跌停鎖死驗證） ----------------

  calculateBuyPreview(stockId, shares) {
    const qty = Math.floor(Number(shares));
    if (!Number.isSafeInteger(qty) || qty <= 0) return { valid: false, reason: '請輸入有效股數' };
    const stock = this._getStock(stockId);
    if (!stock) return { valid: false, reason: '無效標的' };
    const lockInfo = this.getLimitLockStatus(stockId);
    if (lockInfo.lock === 'up_locked') {
      return {
        valid: false,
        locked: 'up_locked',
        reason: `🔒 漲停鎖死中（委買高掛 ${lockInfo.lots.toLocaleString()} 張），目前暫鎖買進，請等待打開漲停`,
      };
    }
    const price = this.state.prices[stockId];
    if (!Number.isFinite(price) || price <= 0) return { valid: false, reason: '目前無有效報價' };
    const subtotal = Math.round(price * qty);
    if (!Number.isFinite(subtotal) || subtotal <= 0) return { valid: false, reason: '金額超出計算範圍' };
    const fee = Math.max(MIN_FEE, Math.round(subtotal * FEE_RATE));
    const total = subtotal + fee;
    if (total > this.state.cash) {
      return { valid: false, subtotal, fee, total, reason: '可用現金不足（可先至 NPC 銀行借貸或減少股數）' };
    }
    return { valid: true, qty, price, subtotal, fee, total };
  }

  calculateSellPreview(stockId, shares) {
    const qty = Math.floor(Number(shares));
    if (!Number.isSafeInteger(qty) || qty <= 0) return { valid: false, reason: '請輸入有效股數' };
    const stock = this._getStock(stockId);
    if (!stock) return { valid: false, reason: '無效標的' };
    const pos = this.state.holdings[stockId];
    if (!pos || pos.shares < qty) {
      return { valid: false, reason: '持有股數不足' };
    }
    const lockInfo = this.getLimitLockStatus(stockId);
    if (lockInfo.lock === 'down_locked') {
      return {
        valid: false,
        locked: 'down_locked',
        reason: `🔒 跌停鎖死中（委賣高掛 ${lockInfo.lots.toLocaleString()} 張），目前暫鎖賣出，請等待打開跌停`,
      };
    }
    const price = this.state.prices[stockId];
    if (!Number.isFinite(price) || price <= 0) return { valid: false, reason: '目前無有效報價' };
    const subtotal = Math.round(price * qty);
    const fee = Math.max(MIN_FEE, Math.round(subtotal * FEE_RATE));
    const taxRate = getAssetSellTaxRate(stock, false);
    const tax = Math.round(subtotal * taxRate);
    const netProceeds = Math.max(0, subtotal - fee - tax);
    const estPnL = Math.round(netProceeds - pos.avgCost * qty);
    return { valid: true, qty, price, subtotal, fee, tax, taxRate, netProceeds, estPnL };
  }

  buyStock(stockId, shares, tradeSide = 'buy') {
    if (this.state.status !== 'trading') {
      return { ok: false, message: '目前非盤中交易時間（請先開盤）' };
    }
    const preview = this.calculateBuyPreview(stockId, shares);
    if (!preview.valid) return { ok: false, message: preview.reason };

    const stock = this._getStock(stockId);
    this.state.cash -= preview.total;

    const existing = this.state.holdings[stockId] || { shares: 0, avgCost: 0, loanShares: 0, loanAvgCost: 0 };
    const newShares = existing.shares + preview.qty;
    const totalCostBasis = existing.shares * existing.avgCost + preview.total;

    // 若目前背負銀行借款（debt > 0），本次買進之股數列入「借款買進部位」（跌 >= 15% 自動強制平倉）
    let loanShares = existing.loanShares || 0;
    let loanAvgCost = existing.loanAvgCost || 0;
    if (this.state.debt > 0) {
      const nextLoanShares = loanShares + preview.qty;
      loanAvgCost = (loanShares * loanAvgCost + preview.qty * preview.price) / nextLoanShares;
      loanShares = nextLoanShares;
    }

    this.state.holdings[stockId] = {
      shares: newShares,
      avgCost: totalCostBasis / newShares,
      loanShares,
      loanAvgCost,
    };

    this.state.yearTradesCount += 1;
    this.state.tradeLog.unshift({
      time: `Y${this.state.year}Q${this.state.quarter} M${this.state.monthInQuarter}D${this.state.dayInMonth} ${formatMinuteToClock(this.state.minuteIndex)}`,
      side: tradeSide,
      stockId,
      code: stock.code,
      name: stock.name,
      qty: preview.qty,
      price: preview.price,
      total: preview.total,
      pnl: null,
    });
    if (this.state.tradeLog.length > 80) this.state.tradeLog.pop();

    this._consumeLimitLock(stockId, preview.qty, 'buy');
    this._applyLeekTradeReaction(stockId, 'buy', preview.subtotal);

    const loanHint = this.state.debt > 0 ? `（⚠️ 借貸部位強平價 ${formatTwsePrice(loanAvgCost * (1 - LOAN_FORCE_LIQUIDATION_DROP))}）` : '';
    return {
      ok: true,
      message: `買進 ${stock.name} ${preview.qty.toLocaleString()} 股 @ ${formatTwsePrice(preview.price)}（含手續費 ${formatCurrency(preview.fee)}）${loanHint}`,
    };
  }

  sellStock(stockId, shares, tradeSide = 'sell') {
    if (this.state.status !== 'trading') {
      return { ok: false, message: '目前非盤中交易時間（請先開盤）' };
    }
    const preview = this.calculateSellPreview(stockId, shares);
    if (!preview.valid) return { ok: false, message: preview.reason };

    const stock = this._getStock(stockId);
    const pos = this.state.holdings[stockId];
    const costBasis = pos.avgCost * preview.qty;
    const realized = Math.round(preview.netProceeds - costBasis);

    this.state.cash += preview.netProceeds;
    this.state.realizedPnL += realized;
    this.state.yearTradesCount += 1;
    this.state.yearTotalSells += 1;
    if (realized > 0) this.state.yearWinningSells += 1;
    this.state.yearStockPnL[stockId] = (this.state.yearStockPnL[stockId] || 0) + realized;

    pos.shares -= preview.qty;
    if (pos.loanShares > 0) {
      pos.loanShares = Math.max(0, pos.loanShares - preview.qty);
      if (pos.loanShares <= 0) pos.loanAvgCost = 0;
    }
    if (pos.shares <= 0) {
      delete this.state.holdings[stockId];
    }

    this.state.tradeLog.unshift({
      time: `Y${this.state.year}Q${this.state.quarter} M${this.state.monthInQuarter}D${this.state.dayInMonth} ${formatMinuteToClock(this.state.minuteIndex)}`,
      side: tradeSide,
      stockId,
      code: stock.code,
      name: stock.name,
      qty: preview.qty,
      price: preview.price,
      total: preview.netProceeds,
      pnl: realized,
    });
    if (this.state.tradeLog.length > 80) this.state.tradeLog.pop();

    this._consumeLimitLock(stockId, preview.qty, 'sell');
    this._applyLeekTradeReaction(stockId, 'sell', preview.subtotal);

    this.checkBankruptcy('平倉結算後總淨資產歸零或為負數，破產出場！');
    return {
      ok: true,
      message: `賣出 ${stock.name} ${preview.qty.toLocaleString()} 股 @ ${formatTwsePrice(preview.price)}，實現損益 ${realized >= 0 ? '+' : ''}${formatCurrency(realized)}`,
      realized,
    };
  }

  // ---------------- 現股當沖做多（13:30 前未賣出強制平倉） ----------------

  calculateDayLongPreview(stockId, shares) {
    const qty = Math.floor(Number(shares));
    if (!Number.isSafeInteger(qty) || qty <= 0) return { valid: false, reason: '請輸入有效股數' };
    const stock = this._getStock(stockId);
    if (!stock) return { valid: false, reason: '無效標的' };
    const lockInfo = this.getLimitLockStatus(stockId);
    if (lockInfo.lock === 'up_locked') {
      return {
        valid: false,
        locked: 'up_locked',
        reason: `🔒 漲停鎖死中（委買高掛 ${lockInfo.lots.toLocaleString()} 張），暫時無法當沖做多`,
      };
    }
    const price = this.state.prices[stockId];
    if (!Number.isFinite(price) || price <= 0) return { valid: false, reason: '目前無有效報價' };
    const subtotal = Math.round(price * qty);
    if (!Number.isFinite(subtotal) || subtotal <= 0 || subtotal > MAX_SAFE_DEBT) {
      return { valid: false, reason: '金額超出安全上限' };
    }
    const fee = Math.max(MIN_FEE, Math.round(subtotal * FEE_RATE));
    const taxRate = getAssetSellTaxRate(stock, true);
    const estCloseTax = Math.round(subtotal * taxRate);
    const estCloseFee = fee;
    const estRoundTripCost = fee + estCloseFee + estCloseTax;
    const costLocked = subtotal + fee;

    const availMargin = this.getShortMarginAvailable();
    if (subtotal > availMargin) {
      return {
        valid: false,
        qty,
        price,
        subtotal,
        fee,
        taxRate,
        estCloseFee,
        estCloseTax,
        estRoundTripCost,
        costLocked,
        reason: `超出當沖信用額度（尚餘可用額度 ${formatCurrency(availMargin)}）`,
      };
    }

    return { valid: true, qty, price, subtotal, fee, taxRate, estCloseFee, estCloseTax, estRoundTripCost, costLocked };
  }

  dayTradeLongBuy(stockId, shares) {
    if (this.state.status !== 'trading') {
      return { ok: false, message: '目前非盤中交易時間（請先開盤）' };
    }
    const preview = this.calculateDayLongPreview(stockId, shares);
    if (!preview.valid) return { ok: false, message: preview.reason };

    const stock = this._getStock(stockId);
    this.state.dayLongs = this.state.dayLongs || {};
    const existing = this.state.dayLongs[stockId] || { shares: 0, avgPrice: 0, costBasisLocked: 0 };
    const newShares = existing.shares + preview.qty;
    const newAvg = (existing.shares * existing.avgPrice + preview.qty * preview.price) / newShares;

    this.state.dayLongs[stockId] = {
      shares: newShares,
      avgPrice: newAvg,
      costBasisLocked: existing.costBasisLocked + preview.costLocked,
    };

    this.state.yearTradesCount += 1;
    this.state.tradeLog.unshift({
      time: `Y${this.state.year}Q${this.state.quarter} M${this.state.monthInQuarter}D${this.state.dayInMonth} ${formatMinuteToClock(this.state.minuteIndex)}`,
      side: 'day_long',
      stockId,
      code: stock.code,
      name: stock.name,
      qty: preview.qty,
      price: preview.price,
      total: preview.costLocked,
      pnl: null,
    });
    if (this.state.tradeLog.length > 80) this.state.tradeLog.pop();

    this._consumeLimitLock(stockId, preview.qty, 'buy');
    this._applyLeekTradeReaction(stockId, 'buy', preview.subtotal);

    const taxTxt = preview.taxRate === 0 ? '免交易稅' : `交易稅 ${(preview.taxRate * 100).toFixed(2).replace(/\.?0+$/, '')}%`;
    return {
      ok: true,
      message: `⚡ 當沖做多 ${stock.name} ${preview.qty.toLocaleString()} 股 @ ${formatTwsePrice(preview.price)}（${taxTxt}，需於 13:30 前平倉）`,
    };
  }

  _closeDayLongPosition(stockId, shares, forcedAtClose = false, deferBankruptcy = false) {
    this.state.dayLongs = this.state.dayLongs || {};
    const pos = this.state.dayLongs[stockId];
    const qty = Math.floor(Number(shares));
    if (!pos || pos.shares <= 0 || !Number.isSafeInteger(qty) || qty <= 0) {
      return { ok: false, message: '目前沒有對應的當沖多單部位' };
    }
    if (!forcedAtClose && this.getLimitLockStatus(stockId).lock === 'down_locked') {
      return { ok: false, message: '🔒 跌停鎖死中，暫時無法平倉賣出（請等待敲開或收盤系統處理）' };
    }
    const closeQty = Math.min(pos.shares, qty);
    const stock = this._getStock(stockId);
    if (!stock) return { ok: false, message: '無效標的' };
    const price = this.state.prices[stockId];
    const sellSubtotal = Math.round(price * closeQty);
    const sellFee = Math.max(MIN_FEE, Math.round(sellSubtotal * FEE_RATE));
    const dayTax = Math.round(sellSubtotal * getAssetSellTaxRate(stock, true));
    const forcePenalty = forcedAtClose ? Math.round(sellSubtotal * 0.002) : 0;
    const netProceeds = Math.max(0, sellSubtotal - sellFee - dayTax - forcePenalty);

    const fraction = closeQty / pos.shares;
    const releasedCost = Math.round(pos.costBasisLocked * fraction);
    const realized = netProceeds - releasedCost;

    this.state.cash += realized;
    if (this.state.cash < 0) {
      const shortfall = -this.state.cash;
      this.state.cash = 0;
      this.state.debt += shortfall;
    }

    this.state.realizedPnL += realized;
    this.state.yearTradesCount += 1;
    this.state.yearTotalSells += 1;
    if (realized > 0) this.state.yearWinningSells += 1;
    this.state.yearStockPnL[stockId] = (this.state.yearStockPnL[stockId] || 0) + realized;

    pos.shares -= closeQty;
    pos.costBasisLocked -= releasedCost;
    if (pos.shares <= 0) delete this.state.dayLongs[stockId];

    this.state.tradeLog.unshift({
      time: `Y${this.state.year}Q${this.state.quarter} M${this.state.monthInQuarter}D${this.state.dayInMonth} ${formatMinuteToClock(this.state.minuteIndex)}`,
      side: 'day_long_sell',
      stockId,
      code: stock.code,
      name: stock.name,
      qty: closeQty,
      price,
      total: netProceeds,
      pnl: realized,
    });
    if (this.state.tradeLog.length > 80) this.state.tradeLog.pop();

    if (!forcedAtClose) {
      this._consumeLimitLock(stockId, closeQty, 'sell');
      this._applyLeekTradeReaction(stockId, 'sell', sellSubtotal);
    }

    if (!deferBankruptcy) {
      this.checkBankruptcy('當沖多單平倉虧損過大，總淨資產歸零或為負數，破產出場！');
    }
    return {
      ok: true,
      realized,
      closeQty,
      price,
      forcePenalty,
      message: `⚡ 當沖多單平倉 ${stock.name} ${closeQty.toLocaleString()} 股 @ ${formatTwsePrice(price)}，實現損益 ${realized >= 0 ? '+' : ''}${formatCurrency(realized)}`,
    };
  }

  dayTradeLongSell(stockId, shares) {
    if (this.state.status !== 'trading') return { ok: false, message: '目前非盤中交易時間' };
    return this._closeDayLongPosition(stockId, shares, false, false);
  }

  // ---------------- NPC 券商：借券（僅限整張）、當沖放空（免借券）、借券放空（留倉） ----------------

  borrowSharesFromBroker(stockId, shares) {
    if (this.state.status === 'bankrupt') return { ok: false, message: '帳戶已破產清算' };
    if (this.state.status === 'annual_settlement') return { ok: false, message: '年度結算畫面暫停借券作業' };
    const qty = Math.floor(Number(shares));
    if (!Number.isSafeInteger(qty) || qty < 1000 || qty % 1000 !== 0) {
      return { ok: false, message: '券商借券僅受理整張（1,000 股倍數），不受理零股借券' };
    }
    const stock = this._getStock(stockId);
    if (!stock) return { ok: false, message: '無效標的' };

    const price = this.state.prices[stockId];
    if (!Number.isFinite(price) || price <= 0) return { ok: false, message: '目前無有效報價' };
    const notional = Math.round(price * qty);
    if (!Number.isFinite(notional) || notional <= 0 || notional > MAX_SAFE_DEBT) {
      return { ok: false, message: '借券市值超出安全上限' };
    }
    const feeMult = this.getCurrentBrokerFeeMult();
    const setupFee = Math.max(MIN_FEE, Math.round(notional * BORROW_SETUP_FEE_RATE * feeMult));
    if (setupFee > this.state.cash) {
      return { ok: false, message: `現金不足以支付借券手續費 ${formatCurrency(setupFee)}` };
    }

    if (!this.isUnlimitedMode()) {
      const capMult = this.getCurrentBrokerCapMult();
      const currentPoolNotional = Object.entries(this.state.borrowedPool || {}).reduce(
        (acc, [id, sh]) => acc + sh * (this.state.prices[id] || 0),
        0
      );
      const maxBorrowNotional = Math.max(0, Math.round(this.getNetAssets() * capMult));
      if (currentPoolNotional + this.getTotalShortNotional() + this.getTotalDayLongNotional() + notional > maxBorrowNotional) {
        return {
          ok: false,
          message: `超出券商目前借券擔保額度（淨資產 ${capMult} 倍上限：${formatCurrency(maxBorrowNotional)}）`,
        };
      }
    }

    this.state.cash -= setupFee;
    this.state.totalBrokerFeePaid += setupFee;
    this.state.yearBrokerFeePaid += setupFee;
    this.state.borrowedPool[stockId] = (this.state.borrowedPool[stockId] || 0) + qty;
    this.checkBankruptcy('支付借券手續費後淨資產歸零！');
    const lots = Math.round(qty / 1000);
    return {
      ok: true,
      message: `已向大發證券借入 ${stock.name} ${lots} 張（${qty.toLocaleString()} 股，手續費 ${formatCurrency(setupFee)}，可進行波段借券放空）`,
    };
  }

  returnUnusedBorrowedShares(stockId, shares) {
    if (this.state.status === 'bankrupt') return { ok: false, message: '帳戶已破產清算' };
    if (this.state.status === 'annual_settlement') return { ok: false, message: '年度結算畫面暫停還券作業' };
    const avail = this.state.borrowedPool[stockId] || 0;
    const req = Math.floor(Number(shares));
    if (!Number.isSafeInteger(req) || req <= 0) return { ok: false, message: '請輸入有效還券股數' };
    const qty = Math.min(avail, req);
    if (qty <= 0) return { ok: false, message: '沒有可歸還的未放空借券庫存' };
    const stock = this._getStock(stockId);
    this.state.borrowedPool[stockId] = avail - qty;
    if (this.state.borrowedPool[stockId] <= 0) delete this.state.borrowedPool[stockId];
    return {
      ok: true,
      message: `已歸還未動用借券 ${stock ? stock.name : stockId} ${qty.toLocaleString()} 股，不再計收每日借券費`,
    };
  }

  calculateShortPreview(stockId, shares, mode = 'day') {
    const qty = Math.floor(Number(shares));
    if (!Number.isSafeInteger(qty) || qty <= 0) return { valid: false, reason: '請輸入有效股數' };
    const stock = this._getStock(stockId);
    if (!stock) return { valid: false, reason: '無效標的' };
    const lockInfo = this.getLimitLockStatus(stockId);
    if (lockInfo.lock === 'down_locked') {
      return {
        valid: false,
        locked: 'down_locked',
        reason: `🔒 跌停鎖死中（委賣高掛 ${lockInfo.lots.toLocaleString()} 張），暫時無法放空賣出`,
      };
    }
    const price = this.state.prices[stockId];
    if (!Number.isFinite(price) || price <= 0) return { valid: false, reason: '目前無有效報價' };
    const subtotal = Math.round(price * qty);
    if (!Number.isFinite(subtotal) || subtotal <= 0 || subtotal > MAX_SAFE_DEBT) {
      return { valid: false, reason: '放空金額超出安全上限' };
    }
    const fee = Math.max(MIN_FEE, Math.round(subtotal * FEE_RATE));
    const taxRate = getAssetSellTaxRate(stock, mode === 'day');
    const tax = Math.round(subtotal * taxRate);
    const estCoverFee = fee;
    const estRoundTripCost = fee + tax + estCoverFee;
    const lockedProceeds = Math.max(0, subtotal - fee - tax);

    if (mode === 'borrow') {
      const avail = this.state.borrowedPool[stockId] || 0;
      if (avail < qty) {
        return {
          valid: false,
          qty,
          price,
          subtotal,
          fee,
          tax,
          taxRate,
          estCoverFee,
          estRoundTripCost,
          lockedProceeds,
          reason: `借券庫存不足（目前僅借得 ${avail.toLocaleString()} 股，請先至「NPC 券商」申請整張借券）`,
        };
      }
    }

    const availMargin = this.getShortMarginAvailable();
    if (subtotal > availMargin) {
      return {
        valid: false,
        qty,
        price,
        subtotal,
        fee,
        tax,
        taxRate,
        estCoverFee,
        estRoundTripCost,
        lockedProceeds,
        reason: `超出放空保證金額度（尚餘可空市值 ${formatCurrency(availMargin)}）`,
      };
    }

    return { valid: true, qty, price, subtotal, fee, tax, taxRate, estCoverFee, estRoundTripCost, lockedProceeds };
  }

  dayTradeShortSell(stockId, shares) {
    if (this.state.status !== 'trading') {
      return { ok: false, message: '目前非盤中交易時間（請先開盤）' };
    }
    const preview = this.calculateShortPreview(stockId, shares, 'day');
    if (!preview.valid) return { ok: false, message: preview.reason };

    const stock = this._getStock(stockId);
    const existing = this.state.dayShorts[stockId] || { shares: 0, avgPrice: 0, proceedsLocked: 0 };
    const newShares = existing.shares + preview.qty;
    const newAvg = (existing.shares * existing.avgPrice + preview.qty * preview.price) / newShares;

    this.state.dayShorts[stockId] = {
      shares: newShares,
      avgPrice: newAvg,
      proceedsLocked: existing.proceedsLocked + preview.lockedProceeds,
    };

    this.state.yearTradesCount += 1;
    this.state.tradeLog.unshift({
      time: `Y${this.state.year}Q${this.state.quarter} M${this.state.monthInQuarter}D${this.state.dayInMonth} ${formatMinuteToClock(this.state.minuteIndex)}`,
      side: 'day_short',
      stockId,
      code: stock.code,
      name: stock.name,
      qty: preview.qty,
      price: preview.price,
      total: preview.lockedProceeds,
      pnl: null,
    });
    if (this.state.tradeLog.length > 80) this.state.tradeLog.pop();

    this._consumeLimitLock(stockId, preview.qty, 'sell');
    this._applyLeekTradeReaction(stockId, 'sell', preview.subtotal);

    return {
      ok: true,
      message: `⚡ 當沖放空 ${stock.name} ${preview.qty.toLocaleString()} 股 @ ${formatTwsePrice(preview.price)}（免借券，需於 13:30 前回補）`,
    };
  }

  borrowShortSell(stockId, shares) {
    if (this.state.status !== 'trading') {
      return { ok: false, message: '目前非盤中交易時間（請先開盤）' };
    }
    const preview = this.calculateShortPreview(stockId, shares, 'borrow');
    if (!preview.valid) return { ok: false, message: preview.reason };

    const stock = this._getStock(stockId);
    this.state.borrowedPool[stockId] -= preview.qty;
    if (this.state.borrowedPool[stockId] <= 0) delete this.state.borrowedPool[stockId];

    const existing = this.state.borrowShorts[stockId] || { shares: 0, avgPrice: 0, proceedsLocked: 0 };
    const newShares = existing.shares + preview.qty;
    const newAvg = (existing.shares * existing.avgPrice + preview.qty * preview.price) / newShares;

    this.state.borrowShorts[stockId] = {
      shares: newShares,
      avgPrice: newAvg,
      proceedsLocked: existing.proceedsLocked + preview.lockedProceeds,
    };

    this.state.yearTradesCount += 1;
    this.state.tradeLog.unshift({
      time: `Y${this.state.year}Q${this.state.quarter} M${this.state.monthInQuarter}D${this.state.dayInMonth} ${formatMinuteToClock(this.state.minuteIndex)}`,
      side: 'borrow_short',
      stockId,
      code: stock.code,
      name: stock.name,
      qty: preview.qty,
      price: preview.price,
      total: preview.lockedProceeds,
      pnl: null,
    });
    if (this.state.tradeLog.length > 80) this.state.tradeLog.pop();

    this._consumeLimitLock(stockId, preview.qty, 'sell');
    this._applyLeekTradeReaction(stockId, 'sell', preview.subtotal);

    return {
      ok: true,
      message: `🔻 借券放空 ${stock.name} ${preview.qty.toLocaleString()} 股 @ ${formatTwsePrice(preview.price)}（可波段留倉過夜）`,
    };
  }

  _coverShortPosition(stockId, shares, mode, forcedAtClose = false, deferBankruptcy = false) {
    const map = mode === 'day' ? this.state.dayShorts : this.state.borrowShorts;
    const pos = map[stockId];
    const qty = Math.floor(Number(shares));
    if (!pos || pos.shares <= 0 || !Number.isSafeInteger(qty) || qty <= 0) {
      return { ok: false, message: '目前沒有對應的空單倉位' };
    }
    if (!forcedAtClose && this.getLimitLockStatus(stockId).lock === 'up_locked') {
      return { ok: false, message: '🔒 漲停鎖死中，暫時無法買進回補（請等待敲開或收盤系統處理）' };
    }
    const coverQty = Math.min(pos.shares, qty);
    const stock = this._getStock(stockId);
    if (!stock) return { ok: false, message: '無效標的' };
    const price = this.state.prices[stockId];
    const buySubtotal = Math.round(price * coverQty);
    const buyFee = Math.max(MIN_FEE, Math.round(buySubtotal * FEE_RATE));
    const forcePenalty = forcedAtClose ? Math.round(buySubtotal * 0.002) : 0; // 收盤未沖掉強制改借標借費 0.2%
    const buyTotalCost = buySubtotal + buyFee + forcePenalty;

    const fraction = coverQty / pos.shares;
    const releasedProceeds = Math.round(pos.proceedsLocked * fraction);
    const realized = releasedProceeds - buyTotalCost;

    // 結算損益回現金；若虧損大於可用現金且總淨值仍 > 0，差額自動轉入銀行借款避免負現金
    this.state.cash += realized;
    if (this.state.cash < 0) {
      const shortfall = -this.state.cash;
      this.state.cash = 0;
      this.state.debt += shortfall;
    }

    this.state.realizedPnL += realized;
    this.state.yearTradesCount += 1;
    this.state.yearTotalSells += 1;
    if (realized > 0) this.state.yearWinningSells += 1;
    this.state.yearStockPnL[stockId] = (this.state.yearStockPnL[stockId] || 0) + realized;

    pos.shares -= coverQty;
    pos.proceedsLocked -= releasedProceeds;
    if (pos.shares <= 0) delete map[stockId];

    this.state.tradeLog.unshift({
      time: `Y${this.state.year}Q${this.state.quarter} M${this.state.monthInQuarter}D${this.state.dayInMonth} ${formatMinuteToClock(this.state.minuteIndex)}`,
      side: mode === 'day' ? 'day_cover' : 'borrow_cover',
      stockId,
      code: stock.code,
      name: stock.name,
      qty: coverQty,
      price,
      total: buyTotalCost,
      pnl: realized,
    });
    if (this.state.tradeLog.length > 80) this.state.tradeLog.pop();

    if (!forcedAtClose) {
      this._consumeLimitLock(stockId, coverQty, 'buy');
      this._applyLeekTradeReaction(stockId, 'buy', buySubtotal);
    }

    if (!deferBankruptcy) {
      this.checkBankruptcy('空單回補結算虧損過大，總淨資產歸零或為負數，破產出場！');
    }
    return {
      ok: true,
      realized,
      coverQty,
      price,
      forcePenalty,
      message: `${mode === 'day' ? '⚡ 當沖回補' : '🔻 借券買回還券'} ${stock.name} ${coverQty.toLocaleString()} 股 @ ${formatTwsePrice(price)}，實現損益 ${realized >= 0 ? '+' : ''}${formatCurrency(realized)}`,
    };
  }

  dayTradeCover(stockId, shares) {
    if (this.state.status !== 'trading') return { ok: false, message: '目前非盤中交易時間' };
    return this._coverShortPosition(stockId, shares, 'day', false, false);
  }

  borrowShortCover(stockId, shares) {
    if (this.state.status !== 'trading') return { ok: false, message: '目前非盤中交易時間' };
    return this._coverShortPosition(stockId, shares, 'borrow', false, false);
  }

  // ---------------- NPC 銀行借貸（常態 5 倍淨資產上限・隨機 10x / 2x 與升降息事件・韭留美模式無上限） ----------------

  borrowFromBank(amount) {
    if (this.state.status === 'bankrupt') return { ok: false, message: '帳戶已破產清算' };
    if (this.state.status === 'annual_settlement') return { ok: false, message: '年度結算畫面暫停借款作業' };
    const amt = Math.floor(Number(amount));
    if (!Number.isSafeInteger(amt) || amt <= 0) {
      return { ok: false, message: '請輸入大於 0 的借款金額' };
    }
    if (this.state.debt + amt > MAX_SAFE_DEBT || this.state.cash + amt > MAX_SAFE_DEBT) {
      return { ok: false, message: '累計借貸金額已達系統安全上限' };
    }
    if (!this.isUnlimitedMode()) {
      const remaining = this.getRemainingBorrowLimit();
      if (amt > remaining) {
        return {
          ok: false,
          message: `超出富貴商銀目前授信額度（淨資產 ${this.getCurrentLoanCapMult()} 倍，尚餘可借 ${formatCurrency(remaining)}）`,
        };
      }
    }
    this.state.cash += amt;
    this.state.debt += amt;
    const rateStr = `${(this.getCurrentLoanRate() * 100).toFixed(1).replace(/\.0$/, '')}%`;
    const capStr = this.isUnlimitedMode() ? '無額度上限' : `目前上限 ${this.getCurrentLoanCapMult()}x`;
    return {
      ok: true,
      message: `已向富貴商銀借入 ${formatCurrency(amt)}（${capStr}，目前季利率 ${rateStr}）`,
    };
  }

  repayBank(amount) {
    if (this.state.status === 'bankrupt') return { ok: false, message: '帳戶已破產清算' };
    if (this.state.status === 'annual_settlement') return { ok: false, message: '年度結算畫面暫停還款作業' };
    const amt = Math.floor(Number(amount));
    if (!Number.isSafeInteger(amt) || amt <= 0) return { ok: false, message: '請輸入有效還款金額' };
    if (this.state.debt <= 0) return { ok: false, message: '目前沒有銀行負債' };
    const actualPay = Math.min(amt, this.state.cash, this.state.debt);
    if (actualPay <= 0) return { ok: false, message: '可用現金不足以還款' };

    this.state.cash -= actualPay;
    this.state.debt -= actualPay;

    // 若銀行負債全數清償，解除所有持股之「借款買股 -15% 強制平倉」監控
    if (this.state.debt <= 0) {
      Object.values(this.state.holdings || {}).forEach((pos) => {
        if (pos) {
          pos.loanShares = 0;
          pos.loanAvgCost = 0;
        }
      });
    }

    return {
      ok: true,
      message: `已償還銀行借款 ${formatCurrency(actualPay)}，剩餘負債 ${formatCurrency(this.state.debt)}`,
    };
  }

  // ---------------- 獨立 NPC「房地產（富邸地產）」：成屋收租與預售屋槓桿交易 ----------------

  buyRealEstate(catalogId, count = 1) {
    if (this.state.status === 'bankrupt') return { ok: false, message: '帳戶已破產清算' };
    if (this.state.status === 'annual_settlement') return { ok: false, message: '年度結算畫面暫停購屋作業' };
    const rawCount = count === undefined ? 1 : Number(count);
    const qty = Math.floor(rawCount);
    if (!Number.isSafeInteger(qty) || qty <= 0) return { ok: false, message: '請輸入有效購買戶數' };

    const item = this._getCatalogItem(catalogId);
    if (!item) return { ok: false, message: '找不到該房地產標的' };

    const currentPrice = (this.state.realEstatePrices || {})[item.id] || item.basePrice;
    const isPresale = item.type === 'presale';
    const unitDownPayment = isPresale ? Math.round(currentPrice * item.downPaymentRatio) : currentPrice;
    const unitBuyFee = isPresale ? 0 : Math.round(currentPrice * RE_BUY_FEE_RATE);
    const unitCashOut = unitDownPayment + unitBuyFee;
    const totalDownPayment = unitDownPayment * qty;
    const totalCashOut = unitCashOut * qty;

    if (!Number.isFinite(totalCashOut) || totalCashOut <= 0 || totalCashOut > this.state.cash) {
      const maxUnits = Math.floor(this.state.cash / unitCashOut);
      return {
        ok: false,
        message: `可用現金不足（買 ${qty} 戶需 ${formatCurrency(totalCashOut)}，目前現金最多可買 ${maxUnits} 戶，可先至銀行融資）`,
      };
    }

    this.state.cash -= totalCashOut;
    this.state.realEstateOwned = this.state.realEstateOwned || [];

    // 同標的且同到期日（所有成屋皆為 0，同日買進之預售屋亦相同）直接合併為單一部位，避免清單無限堆疊
    const targetDelivery = isPresale ? item.deliveryDays : 0;
    let prop = this.state.realEstateOwned.find(
      (p) => p.catalogId === item.id && (p.deliveryDaysLeft || 0) === targetDelivery
    );
    if (prop) {
      const oldQty = Math.max(1, Math.floor(Number(prop.qty) || 1));
      const newQty = oldQty + qty;
      prop.purchasePrice = (prop.purchasePrice * oldQty + currentPrice * qty) / newQty;
      prop.currentPrice = currentPrice;
      prop.downPayment = (prop.downPayment || 0) + totalDownPayment;
      prop.totalCost = (prop.totalCost || 0) + totalCashOut;
      // 成屋合併時按持有戶數加權折算當月累計持有天數，防止月底當日大買白領滿月租金
      if (!isPresale) {
        prop.daysHeld = Math.round(((prop.daysHeld || 0) * oldQty) / newQty);
      }
      prop.qty = newQty;
    } else {
      prop = {
        uid: `re_${this.state.realEstateUidCounter++}`,
        catalogId: item.id,
        name: item.name,
        area: item.area,
        type: item.type,
        qty,
        purchasePrice: currentPrice,
        currentPrice,
        downPayment: totalDownPayment,
        totalCost: totalCashOut,
        monthlyRentRate: item.monthlyRentRate || 0,
        daysHeld: 0,
        deliveryDaysLeft: targetDelivery,
        totalRentCollected: 0,
        boughtAt: `Y${this.state.year}Q${this.state.quarter} M${this.state.monthInQuarter}D${this.state.dayInMonth}`,
      };
      this.state.realEstateOwned.unshift(prop);
    }

    // 韭留美模式收割期：進場買房同樣寫入隱藏修正壓力，避免成為避開收割的漏洞
    if (this.state.gameMode === 'leek' && this.state.leekState && this.state.leekState.phase === 'harvest') {
      this.state.leekState.housingTrapDays = Math.max(
        this.state.leekState.housingTrapDays || 0,
        10 + Math.floor(Math.random() * 8)
      );
    }

    this.state.yearTradesCount += 1;

    this.state.tradeLog.unshift({
      time: `Y${this.state.year}Q${this.state.quarter} M${this.state.monthInQuarter}D${this.state.dayInMonth} ${formatMinuteToClock(this.state.minuteIndex)}`,
      side: 're_buy',
      stockId: item.id,
      code: isPresale ? '預售屋' : '成屋',
      name: item.name,
      qty,
      price: currentPrice,
      total: totalCashOut,
      pnl: null,
    });
    if (this.state.tradeLog.length > 80) this.state.tradeLog.pop();

    return {
      ok: true,
      qty,
      property: prop,
      message: isPresale
        ? `🏗️ 已簽約預售屋【${item.name}】× ${qty} 戶（單價 ${formatCurrency(currentPrice)}，付 20% 自備款共 ${formatCurrency(totalDownPayment)}，${item.deliveryDays} 日後完工交屋）`
        : `🏠 已購入成屋【${item.name}】× ${qty} 戶（含 1.5% 規費共 ${formatCurrency(totalCashOut)}，每月自動收租）`,
    };
  }

  _settleRealEstateLotSlice(lot, takeQty) {
    const lotQty = Math.max(1, Math.floor(Number(lot.qty) || 1));
    const idx = this.state.realEstateOwned.indexOf(lot);
    if (takeQty >= lotQty) {
      const val = this.getRealEstatePropertyValuation(lot);
      if (idx >= 0) this.state.realEstateOwned.splice(idx, 1);
      return { netValue: val.netValue, costBasis: val.costBasis, realized: val.pnl };
    }
    const fraction = takeQty / lotQty;
    const releasedDown = Math.round((lot.downPayment || 0) * fraction);
    const releasedTotalCost = Math.round((lot.totalCost || 0) * fraction);
    const releasedRent = Math.round((lot.totalRentCollected || 0) * fraction);
    const sliceVal = this.getRealEstatePropertyValuation({
      ...lot,
      qty: takeQty,
      downPayment: releasedDown,
      totalCost: releasedTotalCost,
    });
    lot.qty = lotQty - takeQty;
    lot.downPayment = Math.max(0, (lot.downPayment || 0) - releasedDown);
    lot.totalCost = Math.max(0, (lot.totalCost || 0) - releasedTotalCost);
    lot.totalRentCollected = Math.max(0, (lot.totalRentCollected || 0) - releasedRent);
    return { netValue: sliceVal.netValue, costBasis: sliceVal.costBasis, realized: sliceVal.pnl };
  }

  _applyRealEstateCashSettlement(netValue) {
    // 完整 5 倍追索結算：若預售屋暴跌逾 20% 致結算淨值為負，先自現金扣除，不足額自動轉入銀行負債
    this.state.cash += netValue;
    if (this.state.cash < 0) {
      const shortfall = -this.state.cash;
      this.state.cash = 0;
      this.state.debt += shortfall;
    }
  }

  sellRealEstate(uid, autoDelivery = false, count = null, deferBankruptcy = false) {
    if (this.state.status === 'bankrupt') return { ok: false, message: '帳戶已破產清算' };
    if (!autoDelivery && this.state.status === 'annual_settlement') {
      return { ok: false, message: '年度結算畫面暫停處分房產' };
    }
    this.state.realEstateOwned = this.state.realEstateOwned || [];
    const prop = this.state.realEstateOwned.find((p) => p.uid === uid);
    if (!prop) return { ok: false, message: '找不到該筆持有房產' };

    const propQty = Math.max(1, Math.floor(Number(prop.qty) || 1));
    let sellQty = propQty;
    if (count !== null && count !== undefined) {
      const req = Math.floor(Number(count));
      if (!Number.isSafeInteger(req) || req <= 0) return { ok: false, message: '請輸入有效賣出戶數' };
      sellQty = Math.min(propQty, req);
    }

    const { netValue, costBasis, realized } = this._settleRealEstateLotSlice(prop, sellQty);
    this._applyRealEstateCashSettlement(netValue);
    this.state.realizedPnL += realized;
    this.state.yearTradesCount += 1;
    this.state.yearTotalSells += 1;
    if (realized > 0) this.state.yearWinningSells += 1;

    const livePrice = (this.state.realEstatePrices || {})[prop.catalogId] || prop.currentPrice;
    this.state.tradeLog.unshift({
      time: `Y${this.state.year}Q${this.state.quarter} M${this.state.monthInQuarter}D${this.state.dayInMonth} ${formatMinuteToClock(this.state.minuteIndex)}`,
      side: autoDelivery ? 're_deliver' : 're_sell',
      stockId: prop.catalogId,
      code: prop.type === 'presale' ? '預售屋' : '成屋',
      name: prop.name,
      qty: sellQty,
      price: livePrice,
      total: netValue,
      pnl: realized,
    });
    if (this.state.tradeLog.length > 80) this.state.tradeLog.pop();

    if (!deferBankruptcy) {
      this.checkBankruptcy('房產處分結算後已實現淨資產歸零或為負數，破產出場！');
    }
    const actionTxt = autoDelivery
      ? '完工交屋結算'
      : prop.type === 'presale'
      ? '換約轉售'
      : '售出成屋';
    const qtyTag = sellQty > 1 ? ` × ${sellQty} 戶` : '';
    const netLabel = netValue < 0 ? `補繳差額 ${formatCurrency(-netValue)}` : `實收 ${formatCurrency(netValue)}`;
    return {
      ok: true,
      qty: sellQty,
      realized,
      netValue,
      costBasis,
      message: `🏠 ${actionTxt}【${prop.name}】${qtyTag}${netLabel}，實現損益 ${realized >= 0 ? '+' : ''}${formatCurrency(realized)}`,
    };
  }

  // 依標的批次出售（預售屋優先出清最快到期批次），回傳彙總實收與損益
  sellRealEstateByCatalog(catalogId, count = 1) {
    if (this.state.status === 'bankrupt') return { ok: false, message: '帳戶已破產清算' };
    if (this.state.status === 'annual_settlement') return { ok: false, message: '年度結算畫面暫停處分房產' };
    const rawCount = count === undefined ? 1 : Number(count);
    const reqQty = Math.floor(rawCount);
    if (!Number.isSafeInteger(reqQty) || reqQty <= 0) return { ok: false, message: '請輸入有效賣出戶數' };

    this.state.realEstateOwned = this.state.realEstateOwned || [];
    const matching = this.state.realEstateOwned
      .filter((p) => p.catalogId === catalogId)
      .sort((a, b) => (a.deliveryDaysLeft || 0) - (b.deliveryDaysLeft || 0));
    if (matching.length === 0) return { ok: false, message: '目前未持有該房地產標的' };

    const totalAvail = matching.reduce((acc, p) => acc + Math.max(1, Math.floor(Number(p.qty) || 1)), 0);
    let remaining = Math.min(totalAvail, reqQty);
    let soldQty = 0;
    let totalNetValue = 0;
    let totalRealized = 0;
    const sample = matching[0];

    for (const lot of matching) {
      if (remaining <= 0) break;
      const lotQty = Math.max(1, Math.floor(Number(lot.qty) || 1));
      const take = Math.min(lotQty, remaining);
      const { netValue, realized } = this._settleRealEstateLotSlice(lot, take);
      totalNetValue += netValue;
      totalRealized += realized;
      soldQty += take;
      remaining -= take;
    }

    this._applyRealEstateCashSettlement(totalNetValue);
    this.state.realizedPnL += totalRealized;
    this.state.yearTradesCount += 1;
    this.state.yearTotalSells += 1;
    if (totalRealized > 0) this.state.yearWinningSells += 1;

    this.state.tradeLog.unshift({
      time: `Y${this.state.year}Q${this.state.quarter} M${this.state.monthInQuarter}D${this.state.dayInMonth} ${formatMinuteToClock(this.state.minuteIndex)}`,
      side: 're_sell',
      stockId: catalogId,
      code: sample.type === 'presale' ? '預售屋' : '成屋',
      name: sample.name,
      qty: soldQty,
      price: (this.state.realEstatePrices || {})[catalogId] || sample.currentPrice,
      total: totalNetValue,
      pnl: totalRealized,
    });
    if (this.state.tradeLog.length > 80) this.state.tradeLog.pop();

    this.checkBankruptcy('房產處分結算後已實現淨資產歸零或為負數，破產出場！');
    const actionTxt = sample.type === 'presale' ? '換約轉售' : '售出成屋';
    const netLabel = totalNetValue < 0 ? `補繳差額 ${formatCurrency(-totalNetValue)}` : `實收 ${formatCurrency(totalNetValue)}`;
    return {
      ok: true,
      qty: soldQty,
      netValue: totalNetValue,
      realized: totalRealized,
      message: `🏠 ${actionTxt}【${sample.name}】× ${soldQty} 戶，${netLabel}，實現損益 ${totalRealized >= 0 ? '+' : ''}${formatCurrency(totalRealized)}`,
    };
  }

  _updateDailyRealEstateAndPolicies(events, isMonthEnd) {
    let rentEarned = 0;
    const presaleSettled = [];
    const policyEvents = [];

    // 1) 更新全台房價指數（HPI）與各成屋／預售屋報價（移除保證上漲漂移，納入估值均值回歸、大盤連動、利率衝擊與房市多空循環）
    const bp = this.state.bankPolicy || {};
    const he = this.state.housingEvent || null;
    const conPrev = this.state.prevCloses.construction || 1;
    const conRet = conPrev > 0 ? ((this.state.prices.construction || conPrev) - conPrev) / conPrev : 0;
    const taiexPrev = this.state.taiexPrevClose || 1;
    const taiexRet = taiexPrev > 0 ? ((this.state.taiex || taiexPrev) - taiexPrev) / taiexPrev : 0;
    const curHpi = this.state.housePriceIndex || 100;

    // 房市多空估值均值回歸（對稱區間：HPI > 112 浮現過熱修正引力，HPI < 88 浮現低檔支撐）
    let valuationPull = 0;
    if (curHpi > 112) valuationPull = -Math.min(0.0035, (curHpi - 112) * 0.00018);
    else if (curHpi < 88) valuationPull = Math.min(0.0035, (88 - curHpi) * 0.00018);

    // 韭留美模式收割期房市陷阱拖累
    let leekHousingDrag = 0;
    if (
      this.state.gameMode === 'leek' &&
      this.state.leekState &&
      this.state.leekState.phase === 'harvest' &&
      (this.state.leekState.housingTrapDays || 0) > 0
    ) {
      leekHousingDrag = -0.0075;
      this.state.leekState.housingTrapDays -= 1;
    }

    const hpiRet = clamp(
      valuationPull +
        leekHousingDrag +
        (bp.biasDaysLeft > 0 ? bp.houseDailyBias || 0 : 0) +
        (he ? he.dailyHpiBias || 0 : 0) +
        taiexRet * 0.14 +
        conRet * 0.12 +
        gaussianRandom() * 0.0038,
      -0.025,
      0.025
    );
    this.state.housePriceIndex = Math.max(52, Number((curHpi * (1 + hpiRet)).toFixed(2)));
    this.state.housePriceHistory = this.state.housePriceHistory || [];
    this.state.housePriceHistory.push(this.state.housePriceIndex);
    if (this.state.housePriceHistory.length > 120) this.state.housePriceHistory.shift();

    this.state.realEstatePrices = this.state.realEstatePrices || {};
    const catalog = this.data.REAL_ESTATE_CATALOG || [];
    catalog.forEach((item) => {
      const prevP = this.state.realEstatePrices[item.id] || item.basePrice;
      const eventPart = he
        ? (he.dailyHpiBias * (item.eventSensitivity - item.hpiSensitivity) +
            (item.type === 'presale' ? he.presaleBonusBias || 0 : 0))
        : 0;
      const noise = gaussianRandom() * (item.type === 'presale' ? 0.0068 : 0.0032);
      const itemRet = clamp(hpiRet * item.hpiSensitivity + eventPart + noise, -0.046, 0.046);
      const rawNext = prevP * (1 + itemRet);
      const rounded = Math.max(Math.round(item.basePrice * 0.40), Math.round(rawNext / 10000) * 10000);
      this.state.realEstatePrices[item.id] = rounded;
    });

    // 同步持有房產報價：第一階段先更新報價與發放所有成屋月底房租，第二階段再批次結算全部到期預售屋（延後統一破產判定）
    const ownedSnapshot = (this.state.realEstateOwned || []).slice();
    const duePresales = [];
    ownedSnapshot.forEach((prop) => {
      const qty = Math.max(1, Math.floor(Number(prop.qty) || 1));
      prop.currentPrice = this.state.realEstatePrices[prop.catalogId] || prop.currentPrice;
      prop.daysHeld = (prop.daysHeld || 0) + 1;

      if (prop.type === 'existing' && isMonthEnd && prop.monthlyRentRate > 0) {
        const ratio = Math.max(0.15, Math.min(1, prop.daysHeld / TRADING_DAYS_PER_MONTH));
        const rent = Math.round(prop.currentPrice * prop.monthlyRentRate * ratio * qty);
        if (rent > 0) {
          this.state.cash += rent;
          prop.totalRentCollected = (prop.totalRentCollected || 0) + rent;
          this.state.totalRentIncome = (this.state.totalRentIncome || 0) + rent;
          this.state.yearRentIncome = (this.state.yearRentIncome || 0) + rent;
          rentEarned += rent;
        }
      }

      if (prop.type === 'presale') {
        prop.deliveryDaysLeft = Math.max(0, (prop.deliveryDaysLeft || 1) - 1);
        if (prop.deliveryDaysLeft <= 0) {
          duePresales.push({ uid: prop.uid, name: prop.name, qty });
        }
      }
    });

    duePresales.forEach((due) => {
      const res = this.sellRealEstate(due.uid, true, null, true);
      if (res.ok) {
        presaleSettled.push({ name: due.name, qty: res.qty || due.qty, netValue: res.netValue, realized: res.realized });
        events.push({ type: 'realestate_delivery', text: res.message });
      }
    });

    if (rentEarned > 0) {
      events.push({
        type: 'rent',
        amount: rentEarned,
        text: `🏠 本月房租入帳：成屋租金共收得 ${formatCurrency(rentEarned)}！`,
      });
    }

    // 2) NPC 銀行政策事件倒數與隨機觸發（額度 10x / 2x、央行降息 1.5% / 升息 5.5%）
    if (this.state.bankPolicy) {
      if (this.state.bankPolicy.biasDaysLeft > 0) {
        this.state.bankPolicy.biasDaysLeft -= 1;
      }
      if (this.state.bankPolicy.code !== 'normal') {
        this.state.bankPolicy.daysLeft = Math.max(0, (this.state.bankPolicy.daysLeft || 1) - 1);
        if (this.state.bankPolicy.daysLeft <= 0) {
          this.state.bankPolicy = {
            code: 'normal',
            label: this.isUnlimitedMode() ? '常態授信（無上限・季息 3%）' : '常態授信（5x・季息 3%）',
            banner: null,
            capMult: DEFAULT_BANK_LOAN_CAP_MULT,
            rate: QUARTERLY_LOAN_RATE,
            daysLeft: 0,
            stockDailyBias: 0,
            bondDailyBias: 0,
            goldDailyBias: 0,
            houseDailyBias: 0,
            biasDaysLeft: 0,
            tone: 'info',
          };
          this.state.bankPolicyCooldown = 12 + Math.floor(Math.random() * 10);
          const msg = '🏦 富貴商銀利率與授信政策已恢復常態基準。';
          events.push({ type: 'bank_policy', text: msg });
          policyEvents.push(msg);
        }
      } else {
        this.state.bankPolicyCooldown = Math.max(0, (this.state.bankPolicyCooldown || 0) - 1);
        if (this.state.bankPolicyCooldown <= 0 && Math.random() < 0.24) {
          const allBankEvents = this.data.BANK_POLICY_EVENTS || [];
          const pool = this.isUnlimitedMode()
            ? allBankEvents.filter((e) => e.code === 'rate_cut' || e.code === 'rate_hike')
            : allBankEvents;
          if (pool.length > 0) {
            const ev = pool[Math.floor(Math.random() * pool.length)];
            const dur = ev.minDays + Math.floor(Math.random() * (ev.maxDays - ev.minDays + 1));
            this.state.bankPolicy = {
              code: ev.code,
              label: this.isUnlimitedMode()
                ? `${ev.code === 'rate_cut' ? '央行降息（無上限・季息 1.5%）' : '央行升息（無上限・季息 5.5%）'}`
                : ev.label,
              banner: ev.banner,
              capMult: ev.capMult,
              rate: ev.rate,
              daysLeft: dur,
              stockDailyBias: ev.stockDailyBias,
              bondDailyBias: ev.bondDailyBias,
              goldDailyBias: ev.goldDailyBias,
              houseDailyBias: ev.houseDailyBias,
              biasDaysLeft: Math.min(dur, 10),
              tone: ev.tone,
            };
            events.push({ type: 'bank_policy', text: ev.banner });
            policyEvents.push(ev.banner);
            this._pushTickAlert(ev.banner, ev.tone === 'up' ? 'success' : 'warn');
          }
        }
      }
    }

    // 3) NPC 券商政策事件倒數與隨機觸發（放寬借券 6x 費減半 / 收緊借券 1.2x 費調高）
    if (this.state.brokerPolicy) {
      if (this.state.brokerPolicy.code !== 'normal') {
        this.state.brokerPolicy.daysLeft = Math.max(0, (this.state.brokerPolicy.daysLeft || 1) - 1);
        if (this.state.brokerPolicy.daysLeft <= 0) {
          this.state.brokerPolicy = {
            code: 'normal',
            label: this.isUnlimitedMode() ? '常態券源（無上限）' : '常態券源（3x）',
            banner: null,
            capMult: SHORT_LEVERAGE_CAP,
            feeMult: 1.0,
            daysLeft: 0,
            tone: 'info',
          };
          this.state.brokerPolicyCooldown = 14 + Math.floor(Math.random() * 10);
          const msg = '📊 大發證券借券額度與費率已恢復常態基準。';
          events.push({ type: 'broker_policy', text: msg });
          policyEvents.push(msg);
        }
      } else {
        this.state.brokerPolicyCooldown = Math.max(0, (this.state.brokerPolicyCooldown || 0) - 1);
        if (this.state.brokerPolicyCooldown <= 0 && Math.random() < 0.22) {
          const pool = this.data.BROKER_POLICY_EVENTS || [];
          if (pool.length > 0) {
            const ev = pool[Math.floor(Math.random() * pool.length)];
            const dur = ev.minDays + Math.floor(Math.random() * (ev.maxDays - ev.minDays + 1));
            const bannerTxt = this.isUnlimitedMode()
              ? ev.code === 'loose'
                ? '📊 券商快訊：大發證券機構券源大增，借券手續費限時 5 折優惠！'
                : '📊 券商快訊：市場融券需求升溫，大發證券短期調升借券費率！'
              : ev.banner;
            this.state.brokerPolicy = {
              code: ev.code,
              label: this.isUnlimitedMode()
                ? ev.code === 'loose'
                  ? '券源充裕（無上限・費減半）'
                  : '融券熱絡（無上限・費調高）'
                : ev.label,
              banner: bannerTxt,
              capMult: ev.capMult,
              feeMult: ev.feeMult,
              daysLeft: dur,
              tone: ev.tone,
            };
            events.push({ type: 'broker_policy', text: bannerTxt });
            policyEvents.push(bannerTxt);
            this._pushTickAlert(bannerTxt, ev.tone === 'up' ? 'success' : 'warn');
          }
        }
      }
    }

    // 4) 獨立房市事件倒數與隨機觸發（多空事件積極輪動，反映真實房市景氣循環）
    if (this.state.housingEvent) {
      this.state.housingEvent.daysLeft = Math.max(0, (this.state.housingEvent.daysLeft || 1) - 1);
      if (this.state.housingEvent.daysLeft <= 0) {
        this.state.housingEvent = null;
        this.state.housingEventCooldown = 5 + Math.floor(Math.random() * 7);
      }
    } else {
      this.state.housingEventCooldown = Math.max(0, (this.state.housingEventCooldown || 0) - 1);
      if (this.state.housingEventCooldown <= 0 && Math.random() < 0.36) {
        const pool = this.data.REAL_ESTATE_EVENTS || [];
        if (pool.length > 0) {
          let chosenPool = pool;
          // 韭留美模式收割期持有房產時，顯著提高利空打房／建商事件機率
          if (
            this.state.gameMode === 'leek' &&
            this.state.leekState &&
            this.state.leekState.phase === 'harvest' &&
            this.getTotalRealEstateUnits() > 0 &&
            Math.random() < 0.85
          ) {
            const bearPool = pool.filter((e) => e.tone === 'down');
            if (bearPool.length > 0) chosenPool = bearPool;
          }
          const ev = chosenPool[Math.floor(Math.random() * chosenPool.length)];
          const dur = ev.minDays + Math.floor(Math.random() * (ev.maxDays - ev.minDays + 1));
          this.state.housingEvent = {
            ...ev,
            daysLeft: dur,
          };
          const msg = `${ev.title}：${ev.desc}`;
          events.push({ type: 'housing_event', text: msg });
          policyEvents.push(msg);
          this._pushTickAlert(msg, ev.tone === 'up' ? 'success' : 'warn');
        }
      }
    }

    return { rentEarned, presaleSettled, policyEvents };
  }

  // ---------------- 警察工作系統（一個月 7 萬 = 20 天 × 3,500） ----------------

  // 執勤單一交易日（無借款且無條件單且盤前時走快速日結路徑；否則逐分推進觸發條件單與 15% 借貸強平；全日執勤領 3,500）
  workPoliceSingleDay() {
    if (this.state.status === 'bankrupt' || this.state.status === 'annual_settlement') {
      return { ok: false, stopped: true, salaryEarned: 0, events: [] };
    }
    const canFastTrackNext =
      this.state.debt <= 0 &&
      (!this.state.conditionalOrders || this.state.conditionalOrders.length === 0) &&
      Object.keys(this.state.dayLongs || {}).length === 0 &&
      Object.keys(this.state.dayShorts || {}).length === 0;

    if (this.state.status === 'postmarket') {
      this.advanceToNextDay(canFastTrackNext);
      if (this.state.status === 'bankrupt' || this.state.status === 'annual_settlement') {
        return { ok: false, stopped: true, salaryEarned: 0, events: [] };
      }
    }

    const startedPremarket = this.state.status === 'premarket';
    const startMinuteBefore = startedPremarket ? 0 : this.state.minuteIndex;
    const canFastPath = startedPremarket && canFastTrackNext;

    if (canFastPath) {
      // 快速日結路徑：無借款、無條件單、無當沖時直接套用當日收盤價並合成合理盤中高／低與成交量
      const dayPlan = this.state.currentDayPlan;
      this.state.status = 'trading';
      this.state.taiex = dayPlan.taiexTargetClose;
      this.data.TW_STOCKS_BASE.forEach((s) => {
        const sp = dayPlan.stocks[s.id];
        const openP = sp.targetOpen;
        const closeP = sp.targetClose;
        const hi = clamp(roundTwseTick(Math.max(openP, closeP) * (1 + Math.random() * 0.009)), sp.limits.down, sp.limits.up);
        const lo = clamp(roundTwseTick(Math.min(openP, closeP) * (1 - Math.random() * 0.009)), sp.limits.down, sp.limits.up);
        this.state.todayOpen[s.id] = openP;
        this.state.todayHigh[s.id] = hi;
        this.state.todayLow[s.id] = lo;
        this.state.prices[s.id] = closeP;
        this.state.todayVolume[s.id] = Math.max(100, Math.round((sp.baseVolume || 1000) * (0.85 + Math.random() * 0.3)));
        this.state.limitLockState[s.id] = null;
        this.state.limitLockVolume[s.id] = 0;
      });
      this.state.minuteIndex = MINUTES_PER_DAY;
    } else {
      if (!this.state.currentIntraday && this.state.currentDayPlan) {
        this.state.currentIntraday = generateIntradayData(this.data, this.state.currentDayPlan);
      }
      // 執行今日市場逐分演進（期間條件單與借貸 -15% 強平仍會照常生效）
      let startMin = this.state.minuteIndex + 1;
      if (this.state.status === 'premarket') {
        this.state.status = 'trading';
        this._applyMinuteTick(0);
        startMin = 1;
      }
      for (let m = startMin; m <= MINUTES_PER_DAY; m++) {
        if (this.state.status !== 'trading') break;
        this._applyMinuteTick(m);
      }
    }

    if (this.state.status === 'bankrupt') {
      return {
        ok: true,
        stopped: true,
        salaryEarned: 0,
        events: [{ type: 'bankrupt', text: this.state.bankruptReason }],
        netAssets: this.getNetAssets(),
        taiex: this.state.taiex,
        dateLabel: `Y${this.state.year} Q${this.state.quarter} M${this.state.monthInQuarter} D${this.state.dayInMonth}`,
      };
    }

    // 領取警察當日薪資（盤前完整執勤領滿 3,500；盤中中途轉去執勤則依剩餘交易時間比例折算，防止 13:29 白領全薪）
    const salaryEarned = startedPremarket
      ? DAILY_POLICE_SALARY
      : Math.max(100, Math.round((DAILY_POLICE_SALARY * Math.max(0, MINUTES_PER_DAY - startMinuteBefore)) / MINUTES_PER_DAY / 100) * 100);
    this.state.cash += salaryEarned;
    this.state.totalPoliceIncome += salaryEarned;
    this.state.yearPoliceIncome += salaryEarned;
    this.state.policeDaysWorked += 1;

    const events = this._finalizeTradingDay();
    const stopped = this.state.status === 'bankrupt' || this.state.status === 'annual_settlement';
    return {
      ok: true,
      stopped,
      salaryEarned,
      events,
      netAssets: this.getNetAssets(),
      taiex: this.state.taiex,
      dateLabel: `Y${this.state.year} Q${this.state.quarter} M${this.state.monthInQuarter} D${this.state.dayInMonth}`,
    };
  }

  // ---------------- 收盤與月/季/年結算邏輯 ----------------

  _finalizeTradingDay() {
    const events = [];
    const label = `Q${this.state.quarter}M${this.state.monthInQuarter}D${this.state.dayInMonth}`;

    // 1) 寫入 K 線歷史
    this.data.TW_STOCKS_BASE.forEach((s) => {
      const hist = this.state.stockHistory[s.id];
      hist.push({
        label,
        open: this.state.todayOpen[s.id],
        high: this.state.todayHigh[s.id],
        low: this.state.todayLow[s.id],
        close: this.state.prices[s.id],
        volume: this.state.todayVolume[s.id],
      });
      if (hist.length > 120) hist.shift();
    });

    if (this.state.currentIntraday && Array.isArray(this.state.currentIntraday.taiexRel) && this.state.currentIntraday.taiexRel.length > 0) {
      const tRel = this.state.currentIntraday.taiexRel;
      let tHigh = this.state.taiexPrevClose * tRel[0];
      let tLow = tHigh;
      for (let i = 1; i < tRel.length; i++) {
        const v = this.state.taiexPrevClose * tRel[i];
        if (v > tHigh) tHigh = v;
        if (v < tLow) tLow = v;
      }
      this.state.taiexHistory.push({
        label,
        open: Number((this.state.taiexPrevClose * tRel[0]).toFixed(2)),
        high: Number(tHigh.toFixed(2)),
        low: Number(tLow.toFixed(2)),
        close: this.state.taiex,
      });
    } else {
      const tOpen = this.state.taiexPrevClose;
      const tClose = this.state.taiex;
      this.state.taiexHistory.push({
        label,
        open: Number(tOpen.toFixed(2)),
        high: Number((Math.max(tOpen, tClose) * (1 + Math.random() * 0.004)).toFixed(2)),
        low: Number((Math.min(tOpen, tClose) * (1 - Math.random() * 0.004)).toFixed(2)),
        close: tClose,
      });
    }
    if (this.state.taiexHistory.length > 260) this.state.taiexHistory.shift();

    this.state.totalDaysElapsed += 1;

    // 記錄收盤平倉前的空單名目規模，供階段轉換評估使用
    const preCloseShortNotional = this.getTotalShortNotional();

    // 1.4) 13:30 收盤原子結算所有「當沖做多」與「當沖放空」倉位（先全部結算完畢再統一判定破產，避免對沖帳戶被順序誤判破產）
    const autoClosedDayLongs = [];
    for (const stockId of Object.keys(this.state.dayLongs || {})) {
      const pos = this.state.dayLongs[stockId];
      if (pos && pos.shares > 0) {
        const s = this._getStock(stockId);
        const res = this._closeDayLongPosition(stockId, pos.shares, true, true);
        if (res.ok && s) {
          autoClosedDayLongs.push({
            name: s.name,
            code: s.code,
            qty: res.closeQty,
            price: res.price,
            realized: res.realized,
            forcePenalty: res.forcePenalty,
          });
          events.push({
            type: 'day_long_force_close',
            text: `⚡ 13:30 當沖多單強制沖銷：【${s.name}】${res.closeQty.toLocaleString()}股 @ ${formatTwsePrice(res.price)}（損益 ${res.realized >= 0 ? '+' : ''}${formatCurrency(res.realized)}）`,
          });
        }
      }
    }

    // 1.5) 13:30 收盤自動強制回補未平倉之「當沖放空」倉位（當沖不可留倉）
    const autoCoveredDayShorts = [];
    for (const stockId of Object.keys(this.state.dayShorts || {})) {
      const pos = this.state.dayShorts[stockId];
      if (pos && pos.shares > 0) {
        const s = this._getStock(stockId);
        const res = this._coverShortPosition(stockId, pos.shares, 'day', true, true);
        if (res.ok && s) {
          autoCoveredDayShorts.push({
            name: s.name,
            code: s.code,
            qty: res.coverQty,
            price: res.price,
            realized: res.realized,
            forcePenalty: res.forcePenalty,
          });
          events.push({
            type: 'day_short_force_cover',
            text: `⚡ 13:30 當沖空單強制回補：【${s.name}】${res.coverQty.toLocaleString()}股 @ ${formatTwsePrice(res.price)}（損益 ${res.realized >= 0 ? '+' : ''}${formatCurrency(res.realized)}）`,
          });
        }
      }
    }

    // 1.6) 扣除「借券」每日借券費（0.02%/日，涵蓋尚未放空與已放空留倉之借券）
    const dailyBorrowFeeCharged = this.getEstimatedDailyBorrowFee();
    if (dailyBorrowFeeCharged > 0) {
      if (this.state.cash >= dailyBorrowFeeCharged) {
        this.state.cash -= dailyBorrowFeeCharged;
      } else {
        const unpaid = dailyBorrowFeeCharged - this.state.cash;
        this.state.cash = 0;
        this.state.debt += unpaid;
      }
      this.state.totalBrokerFeePaid += dailyBorrowFeeCharged;
      this.state.yearBrokerFeePaid += dailyBorrowFeeCharged;
    }

    // 2) 月底／季底／年底判斷 + 房地產收租／預售交屋與銀行／券商／房市政策更新（全部原子入帳後統一檢查破產）
    const isMonthEnd = this.state.dayInMonth === TRADING_DAYS_PER_MONTH;
    const isQuarterEnd = isMonthEnd && this.state.monthInQuarter === MONTHS_PER_QUARTER;
    const isYearEnd = isQuarterEnd && this.state.quarter === QUARTERS_PER_YEAR;

    const { rentEarned, presaleSettled, policyEvents } = this._updateDailyRealEstateAndPolicies(events, isMonthEnd);

    // 2.5) 全部收盤平倉、借券費、月租與預售交屋完成後統一檢查盤後破產
    if (this.checkBankruptcy('今日收盤結算後，已實現淨資產歸零或為負數，破產出場！')) {
      events.push({ type: 'bankrupt', text: this.state.bankruptReason });
      return events;
    }

    if (isMonthEnd) {
      const qSched = this._getCurrentQuarterSchedule();
      const plannedMSum = qSched.monthlySummaries[this.state.monthInQuarter - 1];
      // 以本月實際期初與收盤計算真實報酬率，避免利率事件後與實際盤勢脫節
      const mStartT = this.state.monthStartTaiex || 0;
      const actualMonthMarketRet =
        mStartT > 0 ? (this.state.taiex - mStartT) / mStartT : plannedMSum.marketReturn;
      const actualMonthStockRets = {};
      this.data.TW_STOCKS_BASE.forEach((s) => {
        const p0 = (this.state.monthStartPrices || {})[s.id];
        actualMonthStockRets[s.id] =
          p0 > 0 ? (this.state.prices[s.id] - p0) / p0 : (plannedMSum.stockReturns[s.id] || 0);
      });
      const actualMSum = { marketReturn: actualMonthMarketRet, stockReturns: actualMonthStockRets };
      this._verifyMonthlyRumors(this.state.year, this.state.quarter, this.state.monthInQuarter, actualMSum);
      events.push({
        type: 'month_end',
        text: `第 ${this.state.year} 年 Q${this.state.quarter} 第 ${this.state.monthInQuarter} 月結束（單月大盤 ${(actualMonthMarketRet * 100 >= 0 ? '+' : '')}${(actualMonthMarketRet * 100).toFixed(1)}%）`,
      });
    }

    // 4) 季底檢查（每 3 個月為一季）：依當前銀行季利率扣除借款利息 + 紀錄真實季成績
    let quarterInterestCharged = 0;
    if (isQuarterEnd) {
      const qSched = this._getCurrentQuarterSchedule();
      const qStartT = this.state.quarterStartTaiex || 0;
      const actualQuarterRet =
        qStartT > 0 ? (this.state.taiex - qStartT) / qStartT : qSched.quarterMarketReturn;
      this._verifyQuarterlyRumors(this.state.year, this.state.quarter, actualQuarterRet);

      if (this.state.debt > 0) {
        const curRate = this.getCurrentLoanRate();
        const ratePctStr = `${(curRate * 100).toFixed(1).replace(/\.0$/, '')}%`;
        quarterInterestCharged = Math.round(this.state.debt * curRate);
        if (this.state.cash >= quarterInterestCharged) {
          this.state.cash -= quarterInterestCharged;
        } else {
          const unpaid = quarterInterestCharged - this.state.cash;
          this.state.cash = 0;
          this.state.debt += unpaid;
        }
        this.state.totalInterestPaid += quarterInterestCharged;
        this.state.yearInterestPaid += quarterInterestCharged;
        events.push({
          type: 'interest',
          amount: quarterInterestCharged,
          text: `🏦 季底結算：富貴商銀扣除本季 ${ratePctStr} 借款利息 ${formatCurrency(quarterInterestCharged)}`,
        });
      }

      const hq = qSched.historicalQuarter;
      this.state.quarterSnapshots.push({
        quarter: this.state.quarter,
        historicalQuarter: {
          id: hq.id,
          year: hq.year,
          quarterLabel: hq.quarterLabel,
          eraTitle: hq.eraTitle,
          summary: hq.summary,
          regime: hq.regime,
        },
        actualTaiexReturn: actualQuarterRet,
        endNetAssets: this.getNetAssets(),
      });

      const ratePctStr = `${(this.getCurrentLoanRate() * 100).toFixed(1).replace(/\.0$/, '')}%`;
      if (this.checkBankruptcy(`季底扣除 ${ratePctStr} 銀行借款利息 ${formatCurrency(quarterInterestCharged)} 後，淨資產歸零破產！`)) {
        events.push({ type: 'bankrupt', text: this.state.bankruptReason });
        return events;
      }
    }

    // 4.5) 檢查特殊模式隱藏階段轉換（靜默執行）
    this._checkLeekHarvestTransition(preCloseShortNotional);

    // 5) 產生下個月／下一季的小道消息（如果不是年終結算前夕）
    const newRumors = [];
    if (isMonthEnd && !isYearEnd) {
      let nextQ = this.state.quarter;
      let nextM = this.state.monthInQuarter + 1;
      if (isQuarterEnd) {
        nextQ = this.state.quarter + 1;
        nextM = 1;
      }
      const nextQSched = this.state.yearSchedule.quarters[nextQ - 1];
      const rumorTrueProb = this._getRumorTrueProb();
      const mRumor = generateMonthlyRumor(
        this.data,
        this.state.year,
        nextQ,
        nextM,
        nextQSched.monthlySummaries[nextM - 1],
        this.state.rumorCounter++,
        false,
        rumorTrueProb
      );
      this.state.rumors.unshift(mRumor);
      newRumors.push(mRumor);
      events.push({ type: 'rumor', scope: 'month', text: `🤫 收到下個月小道消息（來自 ${mRumor.source}）` });

      if (isQuarterEnd) {
        const qRumor = generateQuarterlyRumor(
          this.data,
          this.state.year,
          nextQ,
          nextQSched,
          this.state.rumorCounter++,
          false,
          rumorTrueProb
        );
        this.state.rumors.unshift(qRumor);
        newRumors.push(qRumor);
        events.push({ type: 'rumor', scope: 'quarter', text: `🤫 收到下一季機密情報（來自 ${qRumor.source}）` });
      }
      this.state.unreadRumors += newRumors.length;
      this._pruneRumors();
    }

    // 紀錄年度資產曲線
    const dayInYear = (this.state.quarter - 1) * DAYS_PER_QUARTER + this._getDayIndexInQuarter() + 1;
    if (dayInYear % 4 === 0 || isMonthEnd || isYearEnd) {
      this.state.yearEquityCurve.push({
        day: dayInYear,
        netAssets: this.getNetAssets(),
        taiex: this.state.taiex,
      });
    }

    // 6) 建立今日盤後新聞快報（純客觀報導當日事實，僅保留必要欄位減少存檔膨脹）
    const movers = this.data.TW_STOCKS_BASE.map((s) => ({
      stock: { id: s.id, code: s.code, name: s.name, sector: s.sector },
      ret: (this.state.prices[s.id] - this.state.prevCloses[s.id]) / this.state.prevCloses[s.id],
      price: this.state.prices[s.id],
    })).sort((a, b) => b.ret - a.ret);

    const plannedStocks = (this.state.currentDayPlan && this.state.currentDayPlan.stocks) || {};
    this.state.lastDayDebrief = {
      source: this.state.morningPaper.source,
      dateLabel: this.state.morningPaper.dateLabel,
      taiexClose: this.state.taiex,
      taiexChangePct: ((this.state.taiex - this.state.taiexPrevClose) / this.state.taiexPrevClose) * 100,
      netAssets: this.getNetAssets(),
      topGainer: movers[0],
      topLoser: movers[movers.length - 1],
      macroPostNews: this.state.morningPaper.macro.postNews,
      stockPostNews: this.state.morningPaper.stockBriefs.map((b) => {
        const actualRetPct =
          ((this.state.prices[b.stockId] - this.state.prevCloses[b.stockId]) /
            this.state.prevCloses[b.stockId]) *
          100;
        const plannedRet = (plannedStocks[b.stockId] && plannedStocks[b.stockId].actualRet) || 0;
        // 若盤中發生劇烈反轉導致實際漲跌方向與盤前預期相反，自動替換為符合收盤事實的客觀新聞摘要
        const flipped =
          (plannedRet > 0.008 && actualRetPct < -1.5) || (plannedRet < -0.008 && actualRetPct > 1.5);
        const newsText = flipped
          ? actualRetPct >= 0
            ? `盤中買盤湧入逆轉早盤走勢，${b.name}尾盤收紅 ${actualRetPct.toFixed(1)}%，市場資金態度轉趨積極。`
            : `盤中賣壓急遽出籠反轉原本格局，${b.name}終場收跌 ${Math.abs(actualRetPct).toFixed(1)}%，籌碼面出現鬆動跡象。`
          : b.postNews;
        return {
          name: b.name,
          code: b.code,
          sector: b.sector,
          tag: b.tag,
          news: newsText,
          actualRetPct,
        };
      }),
      autoClosedDayLongs,
      autoCoveredDayShorts,
      forcedLiquidations: (this.state.todayForcedLiquidations || []).slice(),
      dailyBorrowFeeCharged,
      quarterInterestCharged,
      rentEarned,
      presaleSettled,
      policyEvents,
      newRumors,
      isMonthEnd,
      isQuarterEnd,
      isYearEnd,
      events,
    };

    // 7) 若滿一年（第 4 季第 3 月第 20 日）直接生成年度結算報告！
    if (isYearEnd) {
      this._buildAnnualReport();
      this.state.status = 'annual_settlement';
      events.push({ type: 'year_end', text: `🏆 第 ${this.state.year} 年度交易結束！進入年度成績結算` });
    } else {
      this.state.status = 'postmarket';
    }

    return events;
  }

  _verifyMonthlyRumors(year, quarter, monthInQuarter, monthSummary) {
    this.state.rumors.forEach((r) => {
      if (
        !r.verified &&
        r.scope === 'month' &&
        r.targetYear === year &&
        r.targetQuarter === quarter &&
        r.targetMonthInQuarter === monthInQuarter
      ) {
        r.verified = true;
        if (r.subjectType === 'stock') {
          const s = this._getStock(r.stockId);
          const actualRet = (monthSummary.stockReturns[r.stockId] || 0) * 100;
          r.actualSummary = `【${s ? s.name : r.stockId}】當月實際表現 ${actualRet >= 0 ? '+' : ''}${actualRet.toFixed(1)}%（${r.isTrue ? '消息屬實' : '事後證實為假消息！'}）`;
        } else {
          const actualRet = monthSummary.marketReturn * 100;
          r.actualSummary = `台股大盤當月實際 ${actualRet >= 0 ? '+' : ''}${actualRet.toFixed(1)}%（${r.isTrue ? '消息屬實' : '事後證實為假消息！'}）`;
        }
      }
    });
  }

  _verifyQuarterlyRumors(year, quarter, actualQuarterRet) {
    this.state.rumors.forEach((r) => {
      if (!r.verified && r.scope === 'quarter' && r.targetYear === year && r.targetQuarter === quarter) {
        r.verified = true;
        const actualRet = actualQuarterRet * 100;
        r.actualSummary = `該季大盤實際 ${actualRet >= 0 ? '+' : ''}${actualRet.toFixed(1)}%（${r.isTrue ? '季度線報屬實' : '事後證實為假消息！'}）`;
      }
    });
  }

  _buildAnnualReport() {
    const endNet = this.getNetAssets();
    const startNet = this.state.yearStartNetAssets;
    // 若跨年初期淨資產為負或極小，以 Math.max(INITIAL_CASH, |startNet|) 為基準分母避免除以 1 產生數千萬％異常報酬
    const denom = startNet >= 100000 ? startNet : Math.max(INITIAL_CASH, Math.abs(startNet));
    const returnPct = ((endNet - startNet) / denom) * 100;
    const taiexReturnPct = ((this.state.taiex - this.state.yearStartTaiex) / Math.max(1, this.state.yearStartTaiex)) * 100;
    const alphaPct = returnPct - taiexReturnPct;
    const rank = this.data.getInvestorRank(returnPct, alphaPct, this.state.yearPoliceIncome, this.state.yearTradesCount);

    let bestStock = null;
    let worstStock = null;
    Object.entries(this.state.yearStockPnL).forEach(([id, pnl]) => {
      const s = this._getStock(id);
      if (!s) return;
      if (!bestStock || pnl > bestStock.pnl) bestStock = { name: s.name, code: s.code, pnl };
      if (!worstStock || pnl < worstStock.pnl) worstStock = { name: s.name, code: s.code, pnl };
    });

    const verifiedRumors = this.state.rumors.filter((r) => r.verified && r.targetYear === this.state.year);
    const trueRumorCount = verifiedRumors.filter((r) => r.isTrue).length;

    this.state.annualReport = {
      year: this.state.year,
      startNetAssets: this.state.yearStartNetAssets,
      endNetAssets: endNet,
      profitAmount: endNet - this.state.yearStartNetAssets,
      returnPct,
      taiexReturnPct,
      alphaPct,
      rank,
      tradesCount: this.state.yearTradesCount,
      winRate: this.state.yearTotalSells > 0 ? (this.state.yearWinningSells / this.state.yearTotalSells) * 100 : null,
      bestStock,
      worstStock,
      interestPaid: this.state.yearInterestPaid,
      brokerFeePaid: this.state.yearBrokerFeePaid || 0,
      policeIncome: this.state.yearPoliceIncome,
      rentIncome: this.state.yearRentIncome || 0,
      rumorStats: { total: verifiedRumors.length, trueCount: trueRumorCount },
      revealedQuarters: this.state.quarterSnapshots.map((qs) => ({
        quarter: qs.quarter,
        quarterLabel: qs.historicalQuarter.quarterLabel,
        eraTitle: qs.historicalQuarter.eraTitle,
        summary: qs.historicalQuarter.summary,
        taiexRetPct: qs.actualTaiexReturn * 100,
        endNetAssets: qs.endNetAssets,
      })),
      equityCurve: this.state.yearEquityCurve.slice(),
    };
  }

  advanceToNextDay(skipIntraday = false) {
    if (this.state.status !== 'postmarket') return;

    if (this.state.dayInMonth < TRADING_DAYS_PER_MONTH) {
      this.state.dayInMonth += 1;
    } else if (this.state.monthInQuarter < MONTHS_PER_QUARTER) {
      this.state.dayInMonth = 1;
      this.state.monthInQuarter += 1;
    } else if (this.state.quarter < QUARTERS_PER_YEAR) {
      this.state.dayInMonth = 1;
      this.state.monthInQuarter = 1;
      this.state.quarter += 1;
    } else {
      return;
    }

    this._prepareCurrentDay(skipIntraday);
  }

  continueToNextYear() {
    if (this.state.status !== 'annual_settlement') return;
    if (this.checkBankruptcy('資產不足無法進入下一年度')) return;

    const nextYear = this.state.year + 1;
    // 累加歷史已用季度 ID 避免短期重複，直到新鮮池不足 8 季自動重置循環
    const accumulatedIds = Array.isArray(this.state.usedQuarterIds) ? this.state.usedQuarterIds.slice() : [];
    const totalPoolCount = (this.data.HISTORICAL_QUARTERS || []).length;
    const excludeIds = totalPoolCount - accumulatedIds.length >= 8 ? accumulatedIds : accumulatedIds.slice(-4);
    // 以前一年度最終收盤股價與收盤點數為基準，僅複製新年度打亂歷史季度的漲跌比例
    const newSched = buildYearSchedule(this.data, this.state.prices, this.state.taiex, excludeIds, this.state.gameMode, nextYear);

    const newIds = newSched.quarters.map((q) => q.historicalQuarter.id);
    this.state.year = nextYear;
    this.state.quarter = 1;
    this.state.monthInQuarter = 1;
    this.state.dayInMonth = 1;
    this.state.yearSchedule = newSched;
    this.state.usedQuarterIds = totalPoolCount - accumulatedIds.length >= 8 ? accumulatedIds.concat(newIds) : newIds;

    const curNet = this.getNetAssets();
    this.state.yearStartNetAssets = curNet;
    this.state.yearStartTaiex = this.state.taiex;
    this.state.quarterStartTaiex = this.state.taiex;
    this.state.quarterStartPrices = { ...this.state.prices };
    this.state.monthStartTaiex = this.state.taiex;
    this.state.monthStartPrices = { ...this.state.prices };
    this.state.yearTradesCount = 0;
    this.state.yearWinningSells = 0;
    this.state.yearTotalSells = 0;
    this.state.yearInterestPaid = 0;
    this.state.yearBrokerFeePaid = 0;
    this.state.yearPoliceIncome = 0;
    this.state.yearRentIncome = 0;
    this.state.yearStockPnL = {};
    this.state.yearEquityCurve = [{ day: 0, netAssets: curNet, taiex: this.state.taiex }];
    this.state.quarterSnapshots = [];
    this.state.annualReport = null;

    const rumorTrueProb = this._getRumorTrueProb();
    const q1Sched = newSched.quarters[0];
    const qRumor = generateQuarterlyRumor(this.data, nextYear, 1, q1Sched, this.state.rumorCounter++, true, rumorTrueProb);
    const mRumor = generateMonthlyRumor(this.data, nextYear, 1, 1, q1Sched.monthlySummaries[0], this.state.rumorCounter++, true, rumorTrueProb);
    this.state.rumors.unshift(mRumor, qRumor);
    this.state.unreadRumors += 2;
    this._pruneRumors();

    this._prepareCurrentDay();
  }

  markRumorsRead() {
    this.state.unreadRumors = 0;
  }

  _compactYearSchedule(yearSchedule) {
    const stocks = this.data.TW_STOCKS_BASE || [];
    const stockIds = stocks.map((s) => s.id);
    const curQIdx = Math.max(0, (this.state.quarter || 1) - 1);
    const curDayIdx = this._getDayIndexInQuarter();

    return {
      _v: 2,
      stockIds,
      startTaiex: yearSchedule.startTaiex,
      endTaiex: yearSchedule.endTaiex,
      endPrices: yearSchedule.endPrices,
      quarters: (yearSchedule.quarters || []).map((q, qi) => {
        const hq = q.historicalQuarter || {};
        const slimHq = {
          id: hq.id,
          year: hq.year,
          quarterLabel: hq.quarterLabel,
          eraTitle: hq.eraTitle,
          summary: hq.summary,
          regime: hq.regime,
        };
        const compactDays =
          qi < curQIdx
            ? []
            : (q.days || []).map((d, di) => {
                if (!d || (qi === curQIdx && di < curDayIdx)) return null;
                const stockRows = stockIds.map((sid) => {
                  const sp = d.stocks && d.stocks[sid];
                  if (!sp) return null;
                  const ch = sp.chips || {};
                  const patIdx = COMPACT_PATTERNS.indexOf(sp.pattern);
                  const evIdx = COMPACT_EVENTS.indexOf(sp.companyEvent || null);
                  const tagIdx = COMPACT_CHIP_TAGS.indexOf(ch.chipTag || '籌碼中性');
                  return [
                    sp.prevClose,
                    sp.targetOpen,
                    sp.targetClose,
                    Math.round((sp.actualRet || 0) * 100000) / 100000,
                    Math.round((sp.yesterdayRet || 0) * 100000) / 100000,
                    patIdx >= 0 ? patIdx : 7,
                    sp.overnightTrap ? 1 : 0,
                    evIdx >= 0 ? evIdx : 0,
                    sp.baseVolume || 1000,
                    ch.foreignNet || 0,
                    ch.trustNet || 0,
                    ch.dealerNet || 0,
                    ch.marginChange || 0,
                    ch.overnightScore ?? 15,
                    tagIdx >= 0 ? tagIdx : 0,
                  ];
                });
                return [
                  d.dayInQuarter,
                  d.monthInQuarter,
                  d.dayInMonth,
                  Math.round((d.marketRet || 0) * 100000) / 100000,
                  d.taiexPrevClose,
                  d.taiexTargetClose,
                  stockRows,
                ];
              });

        return {
          historicalQuarter: slimHq,
          days: compactDays,
          startTaiex: q.startTaiex,
          endTaiex: q.endTaiex,
          endPrices: q.endPrices,
          monthlySummaries: (q.monthlySummaries || []).map((ms) => ({
            monthInQuarter: ms.monthInQuarter,
            marketReturn: Math.round((ms.marketReturn || 0) * 100000) / 100000,
            stockReturns: Object.fromEntries(
              Object.entries(ms.stockReturns || {}).map(([k, v]) => [k, Math.round((v || 0) * 100000) / 100000])
            ),
          })),
          quarterMarketReturn: Math.round((q.quarterMarketReturn || 0) * 100000) / 100000,
          quarterStockReturns: Object.fromEntries(
            Object.entries(q.quarterStockReturns || {}).map(([k, v]) => [k, Math.round((v || 0) * 100000) / 100000])
          ),
        };
      }),
    };
  }

  _expandYearSchedule(ys) {
    if (!ys || ys._v !== 2 || !Array.isArray(ys.quarters)) return ys;
    const stockIds = Array.isArray(ys.stockIds) ? ys.stockIds : (this.data.TW_STOCKS_BASE || []).map((s) => s.id);
    return {
      startTaiex: ys.startTaiex,
      endTaiex: ys.endTaiex,
      endPrices: ys.endPrices,
      quarters: ys.quarters.map((q) => ({
        historicalQuarter: q.historicalQuarter,
        startTaiex: q.startTaiex,
        endTaiex: q.endTaiex,
        endPrices: q.endPrices,
        monthlySummaries: q.monthlySummaries || [],
        quarterMarketReturn: q.quarterMarketReturn || 0,
        quarterStockReturns: q.quarterStockReturns || {},
        days: (q.days || []).map((row) => {
          if (!Array.isArray(row)) return row;
          const [dayInQuarter, monthInQuarter, dayInMonth, marketRet, taiexPrevClose, taiexTargetClose, stockRows] = row;
          const stocksObj = {};
          stockIds.forEach((sid, idx) => {
            const r = Array.isArray(stockRows) ? stockRows[idx] : null;
            if (!Array.isArray(r)) return;
            const prevClose = r[0];
            stocksObj[sid] = {
              prevClose,
              targetOpen: r[1],
              targetClose: r[2],
              limits: getDailyLimits(prevClose),
              actualRet: r[3],
              yesterdayRet: r[4],
              pattern: COMPACT_PATTERNS[r[5]] || 'choppy',
              overnightTrap: r[6] === 1,
              companyEvent: COMPACT_EVENTS[r[7]] || null,
              baseVolume: r[8] || 1000,
              chips: {
                foreignNet: r[9] || 0,
                trustNet: r[10] || 0,
                dealerNet: r[11] || 0,
                marginChange: r[12] || 0,
                overnightScore: r[13] ?? 15,
                chipTag: COMPACT_CHIP_TAGS[r[14]] || '籌碼中性',
              },
            };
          });
          return {
            dayInQuarter,
            monthInQuarter,
            dayInMonth,
            marketRet,
            taiexPrevClose,
            taiexTargetClose,
            stocks: stocksObj,
          };
        }),
      })),
    };
  }

  exportSaveData() {
    // 壓縮年度排程、已過期天數與非盤中逐分陣列，將單槽存檔由 ~1.5 MB 大幅縮減至 ~100–220 KB（仍完整保留盤中無縫續玩能力）
    this._pruneRumors();
    const out = {
      ...this.state,
      _saveVersion: 2,
      yearSchedule: this._compactYearSchedule(this.state.yearSchedule),
      currentIntraday: this.state.status === 'trading' ? this.state.currentIntraday : null,
      leekState: this.state.gameMode === 'leek' ? this.state.leekState : null,
    };
    return JSON.stringify(out);
  }

  importSaveData(jsonStr) {
    try {
      const parsed = JSON.parse(jsonStr);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
      if (!parsed.yearSchedule || !Array.isArray(parsed.yearSchedule.quarters) || parsed.yearSchedule.quarters.length !== QUARTERS_PER_YEAR) {
        return false;
      }
      if (!parsed.prices || typeof parsed.prices !== 'object' || Array.isArray(parsed.prices)) return false;

      const validStatuses = new Set(['premarket', 'trading', 'postmarket', 'annual_settlement', 'bankrupt']);
      if (!validStatuses.has(parsed.status)) return false;

      // 驗證關鍵數值皆為有限值（避免 JSON 將 NaN/Infinity 序列化為 null 後靜默載入損毀狀態）
      if (
        !Number.isFinite(parsed.cash) ||
        !Number.isFinite(parsed.debt) ||
        !Number.isFinite(parsed.taiex) ||
        !Number.isSafeInteger(parsed.year) ||
        parsed.year < 1 ||
        !Number.isSafeInteger(parsed.quarter) ||
        parsed.quarter < 1 ||
        parsed.quarter > QUARTERS_PER_YEAR ||
        !Number.isSafeInteger(parsed.monthInQuarter) ||
        parsed.monthInQuarter < 1 ||
        parsed.monthInQuarter > MONTHS_PER_QUARTER ||
        !Number.isSafeInteger(parsed.dayInMonth) ||
        parsed.dayInMonth < 1 ||
        parsed.dayInMonth > TRADING_DAYS_PER_MONTH
      ) {
        return false;
      }

      this._tickAlerts = [];
      parsed.minuteIndex = clamp(Math.floor(Number(parsed.minuteIndex) || 0), 0, MINUTES_PER_DAY);
      parsed.totalDaysElapsed = Math.max(0, Math.floor(Number(parsed.totalDaysElapsed) || 0));
      parsed.runId =
        typeof parsed.runId === 'string' && parsed.runId
          ? parsed.runId
          : `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

      // 還原 v2 壓縮年度排程（完全向下相容 v1 舊存檔）
      parsed.yearSchedule = this._expandYearSchedule(parsed.yearSchedule);

      // 向下相容舊存檔與子物件深合併預設值
      parsed.gameMode = parsed.gameMode === 'leek' ? 'leek' : 'normal';
      parsed.leekState =
        parsed.gameMode === 'leek'
          ? {
              phase: 'fatten',
              peakNetAssets: INITIAL_CASH,
              harvestTriggeredDay: null,
              stockTraps: {},
              dailyReactionCount: {},
              ...(parsed.leekState && typeof parsed.leekState === 'object' ? parsed.leekState : {}),
            }
          : null;

      parsed.holdings = parsed.holdings && typeof parsed.holdings === 'object' ? parsed.holdings : {};
      parsed.dayLongs = parsed.dayLongs && typeof parsed.dayLongs === 'object' ? parsed.dayLongs : {};
      parsed.borrowedPool = parsed.borrowedPool && typeof parsed.borrowedPool === 'object' ? parsed.borrowedPool : {};
      parsed.borrowShorts = parsed.borrowShorts && typeof parsed.borrowShorts === 'object' ? parsed.borrowShorts : {};
      parsed.dayShorts = parsed.dayShorts && typeof parsed.dayShorts === 'object' ? parsed.dayShorts : {};
      parsed.conditionalOrders = Array.isArray(parsed.conditionalOrders) ? parsed.conditionalOrders : [];
      const maxCondId = parsed.conditionalOrders.reduce((m, o) => {
        const n = Number(String((o && o.id) || '').replace(/^cond_/, '')) || 0;
        return Math.max(m, n);
      }, 0);
      parsed.conditionalOrderCounter = Math.max(Number(parsed.conditionalOrderCounter) || 1, maxCondId + 1);
      parsed.todayForcedLiquidations = Array.isArray(parsed.todayForcedLiquidations) ? parsed.todayForcedLiquidations : [];
      parsed.intradayFlashLog = Array.isArray(parsed.intradayFlashLog) ? parsed.intradayFlashLog : [];
      parsed.tradeLog = Array.isArray(parsed.tradeLog) ? parsed.tradeLog : [];
      parsed.rumors = Array.isArray(parsed.rumors) ? parsed.rumors : [];
      parsed.rumorCounter = Math.max(Number(parsed.rumorCounter) || 1, parsed.rumors.length + 1);
      parsed.unreadRumors = Math.max(0, Math.floor(Number(parsed.unreadRumors) || 0));
      parsed.yearStockPnL = parsed.yearStockPnL && typeof parsed.yearStockPnL === 'object' ? parsed.yearStockPnL : {};
      parsed.yearEquityCurve = Array.isArray(parsed.yearEquityCurve) ? parsed.yearEquityCurve : [];
      parsed.quarterSnapshots = Array.isArray(parsed.quarterSnapshots) ? parsed.quarterSnapshots : [];
      parsed.usedQuarterIds = Array.isArray(parsed.usedQuarterIds)
        ? parsed.usedQuarterIds
        : parsed.yearSchedule.quarters.map((q) => q.historicalQuarter && q.historicalQuarter.id).filter(Boolean);

      parsed.realizedPnL = Number(parsed.realizedPnL) || 0;
      parsed.totalInterestPaid = Number(parsed.totalInterestPaid) || 0;
      parsed.totalBrokerFeePaid = Number(parsed.totalBrokerFeePaid) || 0;
      parsed.totalPoliceIncome = Number(parsed.totalPoliceIncome) || 0;
      parsed.policeDaysWorked = Number(parsed.policeDaysWorked) || 0;
      parsed.yearStartNetAssets = Number.isFinite(parsed.yearStartNetAssets) ? parsed.yearStartNetAssets : INITIAL_CASH;
      parsed.yearStartTaiex = Number.isFinite(parsed.yearStartTaiex) ? parsed.yearStartTaiex : parsed.taiex;
      parsed.taiexPrevClose = Number.isFinite(parsed.taiexPrevClose) ? parsed.taiexPrevClose : parsed.taiex;
      parsed.quarterStartTaiex = Number.isFinite(parsed.quarterStartTaiex) ? parsed.quarterStartTaiex : parsed.taiex;
      parsed.monthStartTaiex = Number.isFinite(parsed.monthStartTaiex) ? parsed.monthStartTaiex : parsed.taiex;
      parsed.yearTradesCount = Number(parsed.yearTradesCount) || 0;
      parsed.yearWinningSells = Number(parsed.yearWinningSells) || 0;
      parsed.yearTotalSells = Number(parsed.yearTotalSells) || 0;
      parsed.yearInterestPaid = Number(parsed.yearInterestPaid) || 0;
      parsed.yearBrokerFeePaid = Number(parsed.yearBrokerFeePaid) || 0;
      parsed.yearPoliceIncome = Number(parsed.yearPoliceIncome) || 0;
      parsed.limitLockState = parsed.limitLockState && typeof parsed.limitLockState === 'object' ? parsed.limitLockState : {};
      parsed.limitLockVolume = parsed.limitLockVolume && typeof parsed.limitLockVolume === 'object' ? parsed.limitLockVolume : {};
      parsed.limitLockCooldown = parsed.limitLockCooldown && typeof parsed.limitLockCooldown === 'object' ? parsed.limitLockCooldown : {};

      parsed.prevCloses = parsed.prevCloses && typeof parsed.prevCloses === 'object' ? parsed.prevCloses : { ...parsed.prices };
      parsed.todayOpen = parsed.todayOpen && typeof parsed.todayOpen === 'object' ? parsed.todayOpen : { ...parsed.prices };
      parsed.todayHigh = parsed.todayHigh && typeof parsed.todayHigh === 'object' ? parsed.todayHigh : { ...parsed.prices };
      parsed.todayLow = parsed.todayLow && typeof parsed.todayLow === 'object' ? parsed.todayLow : { ...parsed.prices };
      parsed.todayVolume = parsed.todayVolume && typeof parsed.todayVolume === 'object' ? parsed.todayVolume : {};
      parsed.stockHistory = parsed.stockHistory && typeof parsed.stockHistory === 'object' ? parsed.stockHistory : {};
      parsed.taiexHistory = Array.isArray(parsed.taiexHistory) ? parsed.taiexHistory : [];

      // 補齊房地產與銀行／券商隨機政策狀態
      parsed.housePriceIndex = Number.isFinite(parsed.housePriceIndex) ? parsed.housePriceIndex : 100.0;
      parsed.housePriceHistory = Array.isArray(parsed.housePriceHistory) ? parsed.housePriceHistory : [100.0];
      parsed.realEstatePrices = parsed.realEstatePrices && typeof parsed.realEstatePrices === 'object' ? parsed.realEstatePrices : {};
      (this.data.REAL_ESTATE_CATALOG || []).forEach((item) => {
        if (!Number.isFinite(parsed.realEstatePrices[item.id]) || parsed.realEstatePrices[item.id] <= 0) {
          parsed.realEstatePrices[item.id] = item.basePrice;
        }
      });
      parsed.realEstateOwned = Array.isArray(parsed.realEstateOwned) ? parsed.realEstateOwned : [];
      const maxReUid = parsed.realEstateOwned.reduce((m, p) => {
        const n = Number(String((p && p.uid) || '').replace(/^re_/, '')) || 0;
        return Math.max(m, n);
      }, 0);
      parsed.realEstateUidCounter = Math.max(Number(parsed.realEstateUidCounter) || 1, maxReUid + 1);
      parsed.totalRentIncome = Number(parsed.totalRentIncome) || 0;
      parsed.yearRentIncome = Number(parsed.yearRentIncome) || 0;
      if (parsed.housingEvent === undefined) parsed.housingEvent = null;
      if (!Number.isFinite(parsed.housingEventCooldown)) parsed.housingEventCooldown = 10;

      const defaultBankPolicy = {
        code: 'normal',
        label: parsed.gameMode === 'leek' ? '常態授信（無上限・季息 3%）' : '常態授信（5x・季息 3%）',
        banner: null,
        capMult: DEFAULT_BANK_LOAN_CAP_MULT,
        rate: QUARTERLY_LOAN_RATE,
        daysLeft: 0,
        stockDailyBias: 0,
        bondDailyBias: 0,
        goldDailyBias: 0,
        houseDailyBias: 0,
        biasDaysLeft: 0,
        tone: 'info',
      };
      parsed.bankPolicy = {
        ...defaultBankPolicy,
        ...(parsed.bankPolicy && typeof parsed.bankPolicy === 'object' ? parsed.bankPolicy : {}),
      };
      if (!Number.isFinite(parsed.bankPolicy.capMult) || parsed.bankPolicy.capMult <= 0) parsed.bankPolicy.capMult = DEFAULT_BANK_LOAN_CAP_MULT;
      if (!Number.isFinite(parsed.bankPolicy.rate) || parsed.bankPolicy.rate < 0) parsed.bankPolicy.rate = QUARTERLY_LOAN_RATE;
      if (!Number.isFinite(parsed.bankPolicyCooldown)) parsed.bankPolicyCooldown = 12;

      const defaultBrokerPolicy = {
        code: 'normal',
        label: parsed.gameMode === 'leek' ? '常態券源（無上限）' : '常態券源（3x）',
        banner: null,
        capMult: SHORT_LEVERAGE_CAP,
        feeMult: 1.0,
        daysLeft: 0,
        tone: 'info',
      };
      parsed.brokerPolicy = {
        ...defaultBrokerPolicy,
        ...(parsed.brokerPolicy && typeof parsed.brokerPolicy === 'object' ? parsed.brokerPolicy : {}),
      };
      if (!Number.isFinite(parsed.brokerPolicy.capMult) || parsed.brokerPolicy.capMult <= 0) parsed.brokerPolicy.capMult = SHORT_LEVERAGE_CAP;
      if (!Number.isFinite(parsed.brokerPolicy.feeMult) || parsed.brokerPolicy.feeMult <= 0) parsed.brokerPolicy.feeMult = 1.0;
      if (!Number.isFinite(parsed.brokerPolicyCooldown)) parsed.brokerPolicyCooldown = 14;

      // 若為舊版 12 檔存檔，原位補齊新增的 ETF、黃金、美債標的（保留原 status 與 minuteIndex，絕不復活已破產或覆寫盤中進度）
      const missingAssets = [];
      this.data.TW_STOCKS_BASE.forEach((s) => {
        if (!Number.isFinite(parsed.prices[s.id]) || parsed.prices[s.id] <= 0) {
          parsed.prices[s.id] = s.basePrice;
          parsed.prevCloses[s.id] = s.basePrice;
          parsed.todayOpen[s.id] = s.basePrice;
          parsed.todayHigh[s.id] = s.basePrice;
          parsed.todayLow[s.id] = s.basePrice;
          parsed.todayVolume[s.id] = 0;
          parsed.stockHistory[s.id] = this._generatePreGameHistory(s);
          missingAssets.push(s);
        } else if (!Array.isArray(parsed.stockHistory[s.id])) {
          parsed.stockHistory[s.id] = this._generatePreGameHistory(s);
        }
      });

      parsed.quarterStartPrices =
        parsed.quarterStartPrices && typeof parsed.quarterStartPrices === 'object'
          ? parsed.quarterStartPrices
          : { ...parsed.prices };
      parsed.monthStartPrices =
        parsed.monthStartPrices && typeof parsed.monthStartPrices === 'object'
          ? parsed.monthStartPrices
          : { ...parsed.prices };

      Object.values(parsed.holdings || {}).forEach((pos) => {
        if (pos) {
          if (typeof pos.loanShares !== 'number') pos.loanShares = 0;
          if (typeof pos.loanAvgCost !== 'number') pos.loanAvgCost = 0;
        }
      });

      const makeBackfillDayStock = (s, baseP) => ({
        prevClose: baseP,
        targetOpen: baseP,
        targetClose: baseP,
        limits: getDailyLimits(baseP),
        actualRet: 0,
        yesterdayRet: 0,
        pattern: 'choppy',
        overnightTrap: false,
        companyEvent: null,
        baseVolume: Math.max(800, Math.round(6000 / Math.max(20, baseP))),
        chips: { foreignNet: 0, trustNet: 0, dealerNet: 0, marginChange: 0, overnightScore: 15, chipTag: '籌碼中性' },
      });

      this.state = parsed;
      if (missingAssets.length > 0) {
        (this.state.yearSchedule.quarters || []).forEach((q) => {
          (q.days || []).forEach((d) => {
            if (!d || !d.stocks) return;
            missingAssets.forEach((s) => {
              if (!d.stocks[s.id]) {
                d.stocks[s.id] = makeBackfillDayStock(s, parsed.prices[s.id] || s.basePrice);
              }
            });
          });
          (q.monthlySummaries || []).forEach((ms) => {
            if (!ms || !ms.stockReturns) return;
            missingAssets.forEach((s) => {
              if (ms.stockReturns[s.id] === undefined) ms.stockReturns[s.id] = 0;
            });
          });
          if (q.quarterStockReturns) {
            missingAssets.forEach((s) => {
              if (q.quarterStockReturns[s.id] === undefined) q.quarterStockReturns[s.id] = 0;
            });
          }
          if (q.endPrices) {
            missingAssets.forEach((s) => {
              if (q.endPrices[s.id] === undefined) q.endPrices[s.id] = s.basePrice;
            });
          }
        });

        // 原位補齊 currentDayPlan 與 currentIntraday，完整保留原 status（例如 bankrupt / annual_settlement / trading）
        if (this.state.currentDayPlan && this.state.currentDayPlan.stocks) {
          missingAssets.forEach((s) => {
            if (!this.state.currentDayPlan.stocks[s.id]) {
              this.state.currentDayPlan.stocks[s.id] = makeBackfillDayStock(s, parsed.prices[s.id] || s.basePrice);
            }
          });
        }
        if (this.state.currentIntraday && this.state.currentIntraday.series) {
          missingAssets.forEach((s) => {
            if (!this.state.currentIntraday.series[s.id]) {
              const baseP = parsed.prices[s.id] || s.basePrice;
              this.state.currentIntraday.series[s.id] = {
                prices: new Array(MINUTES_PER_DAY + 1).fill(baseP),
                volumes: new Array(MINUTES_PER_DAY + 1).fill(10),
              };
            }
          });
        } else if (this.state.status === 'premarket' && !this.state.currentDayPlan) {
          this._prepareCurrentDay();
        }
      }

      if (!this.state.currentIntraday && this.state.currentDayPlan && (this.state.status === 'premarket' || this.state.status === 'trading')) {
        this.state.currentIntraday = generateIntradayData(this.data, this.state.currentDayPlan);
      }
      return true;
    } catch {
      return false;
    }
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    TRADING_DAYS_PER_MONTH,
    MONTHS_PER_QUARTER,
    QUARTERS_PER_YEAR,
    DAYS_PER_QUARTER,
    DAYS_PER_YEAR,
    MINUTES_PER_DAY,
    REAL_SECONDS_PER_DAY,
    INITIAL_CASH,
    QUARTERLY_LOAN_RATE,
    DEFAULT_BANK_LOAN_CAP_MULT,
    MONTHLY_POLICE_SALARY,
    DAILY_POLICE_SALARY,
    FEE_RATE,
    MIN_FEE,
    SELL_TAX_RATE,
    DAY_TRADE_TAX_RATE,
    BORROW_SETUP_FEE_RATE,
    DAILY_BORROW_FEE_RATE,
    SHORT_LEVERAGE_CAP,
    LOAN_FORCE_LIQUIDATION_DROP,
    RUMOR_TRUE_PROB,
    RE_BUY_FEE_RATE,
    RE_SELL_FEE_RATE,
    RE_PRESALE_TRANSFER_FEE,
    MAX_SAFE_DEBT,
    getAssetSellTaxRate,
    isEquityStock,
    getTwseTick,
    roundTwseTick,
    floorTwseTick,
    ceilTwseTick,
    getDailyLimits,
    formatTwsePrice,
    formatCurrency,
    formatMinuteToClock,
    buildOrderBook,
    TwStockGameEngine,
  };
}
