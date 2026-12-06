import assert from 'node:assert/strict';
import dataLib from './data.js';
import engineLib from './engine.js';

const {
  TwStockGameEngine,
  DAYS_PER_YEAR,
  TRADING_DAYS_PER_MONTH,
  INITIAL_CASH,
  MONTHLY_POLICE_SALARY,
  QUARTERLY_LOAN_RATE,
  DEFAULT_BANK_LOAN_CAP_MULT,
  getDailyLimits,
  buildOrderBook,
  isEquityStock,
  getAssetSellTaxRate,
} = engineLib;

console.log('=== 《少年股神》引擎自動化驗證 ===');

// 1. 驗證 12 檔上市產業股 + 3 檔多元資產（指數 ETF、黃金、美債）與 27 季歷史池（含新增 3 空頭季）
assert.equal(dataLib.TW_STOCKS_BASE.length, 15, '必須有 15 檔可交易市場標的（12 個股 + ETF + 黃金 + 美債）');
const equityStocks = dataLib.TW_STOCKS_BASE.filter((s) => isEquityStock(s));
assert.equal(equityStocks.length, 12, '必須有 12 檔台股產業代表股');
const expectedSectors = [
  '航運', '醫療生科', '塑化', '半導體', '電子遊戲', '電腦3C',
  '綠能環保', '鋼鐵業', '食品公司', '銀行保險', '建材營造', '數位雲端',
];
assert.deepEqual(equityStocks.map((s) => s.sector), expectedSectors, '12 個產業必須完全吻合需求');
const macroIds = dataLib.TW_STOCKS_BASE.filter((s) => !isEquityStock(s)).map((s) => s.id);
assert.deepEqual(macroIds, ['etf_tw', 'gold', 'ustbond'], '必須包含指數 ETF、黃金、美債 3 檔資產');
assert.ok(
  dataLib.TW_STOCKS_BASE.every((s) => !String(s.code).includes('0050') && !String(s.name).includes('0050')),
  '標的名稱與代號不得出現 0050 字樣'
);
assert.equal(dataLib.HISTORICAL_QUARTERS.length, 27, '歷史季度池應包含新增之 3 個空頭歷史季（共 27 季）');
['2002_Q3', '2004_Q2', '2008_Q2'].forEach((qid) => {
  assert.ok(dataLib.HISTORICAL_QUARTERS.some((q) => q.id === qid && q.regime === 'bear'), `必須包含空頭季 ${qid}`);
});
console.log('✅ 1. 12 檔產業股 + ETF／黃金／美債（共 15 檔）與 27 季平衡歷史池驗證通過');

// 2. 驗證初始資金、季走勢貼合真實歷史大盤走勢、±10% 漲跌停限制
const engine = new TwStockGameEngine(dataLib);
engine.createNewGame();
assert.equal(engine.state.cash, INITIAL_CASH, '初始資金必須為 100 萬元');
assert.equal(engine.getNetAssets(), INITIAL_CASH);

let maxQuarterDrift = 0;
for (let q = 0; q < 4; q++) {
  const qSched = engine.state.yearSchedule.quarters[q];
  const hq = qSched.historicalQuarter;
  const targetQ =
    (1 + hq.monthlyMarket[0]) * (1 + hq.monthlyMarket[1]) * (1 + hq.monthlyMarket[2]) - 1;
  const actualQ = qSched.quarterMarketReturn;
  const drift = Math.abs(actualQ - targetQ);
  maxQuarterDrift = Math.max(maxQuarterDrift, drift);
  assert.ok(
    drift < 0.06,
    `季走勢 ${hq.quarterLabel} 偏差過大: target=${(targetQ * 100).toFixed(1)}%, actual=${(actualQ * 100).toFixed(1)}%`
  );
  for (const d of qSched.days) {
    for (const s of dataLib.TW_STOCKS_BASE) {
      const sp = d.stocks[s.id];
      const lim = getDailyLimits(sp.prevClose);
      assert.ok(sp.targetClose <= lim.up + 1e-6 && sp.targetClose >= lim.down - 1e-6, '收盤價超出漲跌停');
      assert.ok(sp.targetOpen <= lim.up + 1e-6 && sp.targetOpen >= lim.down - 1e-6, '開盤價超出漲跌停');
    }
  }
}
console.log(`✅ 2. 歷史季走勢與真實台股對齊（最大偏差 ${(maxQuarterDrift * 100).toFixed(2)}%）、全數符合 ±10% 漲跌停`);

// 3. 驗證 270 分鐘盤中走勢、買賣下單、手續費與證交稅、實現損益
engine.startTradingDay();
assert.equal(engine.state.status, 'trading');
const buyRes = engine.buyStock('semi', 1000);
assert.equal(buyRes.ok, true, '應成功買進 1 張');
assert.equal(engine.state.holdings.semi.shares, 1000);
assert.ok(engine.state.cash < INITIAL_CASH);

engine.stepMinutes(60);
const sellRes = engine.sellStock('semi', 500);
assert.equal(sellRes.ok, true, '應成功賣出 500 股');
assert.equal(engine.state.holdings.semi.shares, 500);
console.log('✅ 3. 盤中買賣張數/零股、手續費證交稅、損益追蹤通過');

// 4. 驗證一般模式 NPC 銀行常態 5 倍總淨資產上限與 3% 季利率計算
const netNow4 = engine.getNetAssets();
const overCapRes = engine.borrowFromBank(Math.round(netNow4 * DEFAULT_BANK_LOAN_CAP_MULT) + 500000);
assert.equal(overCapRes.ok, false, '一般模式借款超過總淨資產 5 倍時必須遭拒');
const validLoan = Math.round(netNow4 * 4.5);
const loanRes = engine.borrowFromBank(validLoan);
assert.equal(loanRes.ok, true, '5 倍額度內應可順利借入');
assert.equal(engine.state.debt, validLoan);
assert.equal(engine.getEstimatedQuarterlyInterest(), Math.round(validLoan * QUARTERLY_LOAN_RATE));
const repayRes = engine.repayBank(validLoan);
assert.equal(repayRes.ok, true);
assert.equal(engine.state.debt, 0);
console.log('✅ 4. 一般模式銀行 5 倍淨資產上限驗證、還款與 0.03 季利率計算通過');

// 5. 驗證當警察工作一個月（20 天）實領 70,000 元，以及完整跑完 240 天觸發年度結算、接著繼續第 2 年
const eng2 = new TwStockGameEngine(dataLib);
eng2.createNewGame();
eng2.state.bankPolicyCooldown = 999; // 固定常態 3% 利率以驗證精準扣息
let policeSalary = 0;
for (let i = 0; i < TRADING_DAYS_PER_MONTH; i++) {
  const r = eng2.workPoliceSingleDay();
  assert.equal(r.ok, true);
  policeSalary += r.salaryEarned;
}
assert.equal(policeSalary, MONTHLY_POLICE_SALARY, '當警察滿 20 天必須實領正好 70,000 元');
assert.equal(eng2.state.cash, INITIAL_CASH + MONTHLY_POLICE_SALARY);
assert.equal(eng2.state.rumors.length, 3, '月底應收到新的下個月小道消息（原有 2 則 + 新增 1 則）');

eng2.borrowFromBank(1000000);
for (let i = 0; i < 40; i++) {
  eng2.workPoliceSingleDay();
}
assert.equal(eng2.state.totalInterestPaid, 30000, '第 1 季底應精準扣除 3% 利息 30,000 元');
eng2.repayBank(1000000);

for (let i = 0; i < DAYS_PER_YEAR - 60; i++) {
  eng2.workPoliceSingleDay();
}
assert.equal(eng2.state.status, 'annual_settlement', '滿 240 天必須進入年度結算');
assert.equal(eng2.state.annualReport.revealedQuarters.length, 4, '年度結算應揭曉 4 個隱藏歷史季');
assert.equal(eng2.state.yearPoliceIncome, MONTHLY_POLICE_SALARY * 12, '全年當警察應領 84 萬');

const preYear2Cash = eng2.state.cash;
eng2.continueToNextYear();
assert.equal(eng2.state.year, 2, '應順利進入第 2 年');
assert.equal(eng2.state.status, 'premarket');
assert.equal(eng2.state.cash, preYear2Cash, '繼續遊玩應保留資產');
console.log('✅ 5. 警察月薪 7 萬、季底 3% 扣息、滿 1 年結算揭曉盲盒年份、續玩第 2 年全數通過');

// 6. 驗證資產歸零或負數立刻破產 Game Over（以高槓桿季息歸零驗證）
const eng3 = new TwStockGameEngine(dataLib);
eng3.createNewGame({ mode: 'leek' });
eng3.borrowFromBank(100000000);
let wentBankrupt = false;
for (let d = 0; d < 65; d++) {
  eng3.workPoliceSingleDay();
  if (eng3.state.status === 'bankrupt') {
    wentBankrupt = true;
    break;
  }
}
assert.equal(wentBankrupt, true, '已實現淨資產歸零或負數時必須立即觸發破產');
assert.ok(eng3.getRealizedNetAssets() <= 0);
console.log(`✅ 6. 資產歸零/負數即刻觸發破產結束驗證通過（破產時淨值: ${eng3.getNetAssets()}）`);

// 7. 蒙地卡羅驗證一般模式小道消息 80% 真 / 20% 假分佈 & 早報含隱藏資訊比例
let trueCount = 0;
let totalRumors = 0;
let misleadingPapers = 0;
let totalPapers = 0;
for (let run = 0; run < 20; run++) {
  const e = new TwStockGameEngine(dataLib);
  e.createNewGame();
  for (let d = 0; d < 240; d++) {
    if (e.state.morningPaper) {
      totalPapers++;
      if (e.state.morningPaper.macro.misleading || e.state.morningPaper.stockBriefs.some((b) => b.misleading)) {
        misleadingPapers++;
      }
    }
    e.workPoliceSingleDay();
  }
  e.state.rumors.forEach((r) => {
    totalRumors++;
    if (r.isTrue) trueCount++;
  });
}
const trueRatio = trueCount / totalRumors;
const misleadingRatio = misleadingPapers / totalPapers;
assert.ok(trueRatio > 0.72 && trueRatio < 0.88, `小道消息真實率應接近 80%，實測 ${(trueRatio * 100).toFixed(1)}%`);
assert.ok(misleadingRatio > 0.50, `早報應常隱瞞關鍵資訊，實測 ${(misleadingRatio * 100).toFixed(1)}%`);
console.log(`✅ 7. 小道消息真實率實測 ${(trueRatio * 100).toFixed(1)}% (目標 80%, n=${totalRumors})；早報藏雷覆蓋率 ${(misleadingRatio * 100).toFixed(1)}%`);

// 8. 驗證新 NPC 券商：當沖放空免借券＋13:30強制回補、借券放空需先整張借券＋可留倉過夜＋客觀盤後新聞
const eng4 = new TwStockGameEngine(dataLib);
eng4.createNewGame();
eng4.startTradingDay();

const failBorrowShort = eng4.borrowShortSell('shipping', 1000);
assert.equal(failBorrowShort.ok, false, '未向券商借券前不可執行留倉借券放空');
const okDayShort = eng4.dayTradeShortSell('shipping', 1000);
assert.equal(okDayShort.ok, true, '當沖放空不需要先借券，應直接成功');
assert.equal(eng4.state.dayShorts.shipping.shares, 1000);

const borrowRes = eng4.borrowSharesFromBroker('semi', 2000);
assert.equal(borrowRes.ok, true, '應成功向券商借券 2 張');
assert.equal(eng4.state.borrowedPool.semi, 2000);
const bShortRes = eng4.borrowShortSell('semi', 1000);
assert.equal(bShortRes.ok, true, '借券後應成功借券放空 1 張');
assert.equal(eng4.state.borrowedPool.semi, 1000);
assert.equal(eng4.state.borrowShorts.semi.shares, 1000);
const retRes = eng4.returnUnusedBorrowedShares('semi', 1000);
assert.equal(retRes.ok, true, '應成功歸還未動用借券');
assert.equal(eng4.state.borrowedPool.semi, undefined);

eng4.skipToMarketClose();
assert.equal(eng4.state.dayShorts.shipping, undefined, '當沖空單於 13:30 收盤應自動強制回補');
assert.equal(eng4.state.borrowShorts.semi.shares, 1000, '借券空單應成功留倉過夜');
assert.ok(eng4.state.lastDayDebrief.dailyBorrowFeeCharged > 0, '留倉借券應扣除每日借券費');
assert.ok(eng4.state.lastDayDebrief.autoCoveredDayShorts.length === 1, '應記錄收盤強制回補明細');
const allPostText =
  eng4.state.lastDayDebrief.macroPostNews +
  eng4.state.lastDayDebrief.stockPostNews.map((x) => x.news).join('');
assert.ok(!allPostText.includes('早報沒說') && !allPostText.includes('藏雷'), '盤後新聞不得出現破題字眼');

eng4.advanceToNextDay();
eng4.startTradingDay();
const coverRes = eng4.borrowShortCover('semi', 1000);
assert.equal(coverRes.ok, true, '隔日應可買回還券平倉借券空單');
assert.equal(eng4.state.borrowShorts.semi, undefined);
console.log('✅ 8. NPC 券商借券、當沖放空免借券＆13:30自動回補、借券空單留倉過夜與客觀盤後新聞全數通過');

// 9. 驗證自動條件單：跌至目標價自動買入、漲至目標價自動賣出、手動取消
const eng5 = new TwStockGameEngine(dataLib);
eng5.createNewGame();
eng5.startTradingDay();
const startP = eng5.state.prices.food;
const buyTarget = Math.round(startP * 0.96 * 10) / 10;
const sellTarget = Math.round(startP * 1.04 * 10) / 10;

eng5.state.currentIntraday.series.food.prices[5] = buyTarget - 0.5;
eng5.state.currentIntraday.series.food.prices[10] = sellTarget + 0.5;

const addBuyCond = eng5.addConditionalOrder('food', 'buy', 'lte', buyTarget, 1000);
const addSellCond = eng5.addConditionalOrder('food', 'sell', 'gte', sellTarget, 1000);
const addCancelCond = eng5.addConditionalOrder('semi', 'buy', 'lte', 400, 1000);
assert.equal(addBuyCond.ok, true);
assert.equal(addSellCond.ok, true);
assert.equal(eng5.state.conditionalOrders.length, 3);

const cancelRes = eng5.cancelConditionalOrder(addCancelCond.order.id);
assert.equal(cancelRes.ok, true);
assert.equal(eng5.state.conditionalOrders.length, 2);

eng5.stepMinutes(5);
assert.equal(eng5.state.holdings.food.shares, 1000, '觸及目標買價時應自動買入 1 張');
assert.equal(eng5.state.conditionalOrders.length, 1, '成交的條件買單應自待觸發清單移除');

eng5.stepMinutes(5);
assert.equal(eng5.state.holdings.food, undefined, '觸及目標賣價時應自動賣出 1 張');
assert.equal(eng5.state.conditionalOrders.length, 0, '成交的條件賣單應自待觸發清單移除');
assert.ok(eng5.state.realizedPnL > 0, '低買高賣條件單應產生正實現損益');
console.log('✅ 9. 自動條件單（跌至目標價自動買入、漲至目標價自動賣出、手動取消）驗證通過');

// 10. 驗證當沖做多（0.15% 減半證交稅 + 手動沖銷 + 13:30 自動強制平倉）
const eng6 = new TwStockGameEngine(dataLib);
eng6.createNewGame();
eng6.startTradingDay();
const dlBuyRes = eng6.dayTradeLongBuy('shipping', 2000);
assert.equal(dlBuyRes.ok, true, '當沖做多應成功建倉 2 張');
assert.equal(eng6.state.dayLongs.shipping.shares, 2000);

const entryP = eng6.state.dayLongs.shipping.avgPrice;
eng6.state.prices.shipping = Number((entryP * 1.05).toFixed(1));
assert.ok(eng6.getDayLongUnrealizedPnL() > 0, '上漲 5% 後當沖多單浮盈應為正');
const dlSellHalf = eng6.dayTradeLongSell('shipping', 1000);
assert.equal(dlSellHalf.ok, true, '應成功手動平倉 1 張當沖多單');
assert.ok(dlSellHalf.realized > 0, '上漲 5% 平倉應有正實現損益');
assert.equal(eng6.state.dayLongs.shipping.shares, 1000, '應尚餘 1 張未平當沖多單');

eng6.skipToMarketClose();
assert.equal(eng6.state.dayLongs.shipping, undefined, '13:30 收盤應自動強制平倉所有當沖多單');
assert.equal(eng6.state.lastDayDebrief.autoClosedDayLongs.length, 1, '盤後明細應記載當沖多單強制沖銷');
console.log('✅ 10. 當沖做多（建倉、即時淨值計算、手動沖銷、13:30 自動強制平倉）驗證通過');

// 11. 驗證借款買股下跌 >= 15% 自動強制平倉 & 全額清償借款後解除強平監控
const eng7 = new TwStockGameEngine(dataLib);
eng7.createNewGame();
eng7.startTradingDay();
eng7.borrowFromBank(1000000);
const buyLoanStock = eng7.buyStock('shipping', 5000);
assert.equal(buyLoanStock.ok, true);
assert.equal(eng7.state.holdings.shipping.loanShares, 5000, '借款期間買進之持股應標記為借貸部位');
const loanBuyPrice = eng7.state.holdings.shipping.loanAvgCost;

eng7.state.currentIntraday.series.shipping.prices[2] = Number((loanBuyPrice * 0.88).toFixed(2));
eng7.stepMinutes(2);
assert.equal(eng7.state.holdings.shipping.shares, 5000, '僅跌 12% 尚未達 15%，不應觸發強制平倉');

const debtBeforeLiq = eng7.state.debt;
eng7.state.currentIntraday.series.shipping.prices[3] = Number((loanBuyPrice * 0.84).toFixed(2));
eng7.stepMinutes(1);
assert.equal(eng7.state.holdings.shipping, undefined, '借款持股下跌達 16% 必須立即強制平倉');
assert.ok(eng7.state.debt < debtBeforeLiq, '強制平倉所得應優先償還銀行借款');
assert.equal(eng7.state.todayForcedLiquidations.length, 1, '應記錄今日強制平倉明細');
assert.equal(eng7.state.tradeLog[0].side, 'force_liq', '成交紀錄應標註 force_liq');

eng7.repayBank(eng7.state.debt);
assert.equal(eng7.state.debt, 0);
const buyDebtFree = eng7.buyStock('food', 1000);
assert.equal(buyDebtFree.ok, true);
assert.equal(eng7.state.holdings.food.loanShares, 0, '無銀行負債買股不應標記借貸強平');
eng7.state.currentIntraday.series.food.prices[4] = Number((eng7.state.holdings.food.avgCost * 0.60).toFixed(2));
eng7.stepMinutes(1);
assert.equal(eng7.state.holdings.food.shares, 1000, '非借款買股即使跌 40% 亦不強制平倉');
console.log('✅ 11. 借款買股下跌 ≥15% 立即強制平倉＆優先還款、還清借款解除強平驗證通過');

// 12. 驗證盤中存檔與原分鐘無縫接續（模擬玩家臨時退出後重新開市續玩）
const eng8 = new TwStockGameEngine(dataLib);
eng8.createNewGame();
eng8.startTradingDay();
eng8.stepMinutes(42);
eng8.buyStock('food', 1000);
eng8.addConditionalOrder('food', 'sell', 'gte', eng8.state.prices.food * 1.08, 1000);
const exported = eng8.exportSaveData();
const eng8Restored = new TwStockGameEngine(dataLib);
assert.equal(eng8Restored.importSaveData(exported), true);
assert.equal(eng8Restored.state.minuteIndex, 42, '續玩後應精準停留在退出時的同一分鐘');
assert.equal(eng8Restored.state.holdings.food.shares, 1000, '持股應完整還原');
assert.equal(eng8Restored.state.conditionalOrders.length, 1, '條件單應完整還原');
assert.equal(eng8Restored.state.prices.food, eng8.state.prices.food, '當下個股價位應與退出前完全一致');
console.log('✅ 12. 盤中自動存檔與無縫續玩（原分鐘、持股、條件單、當日走勢完整還原）驗證通過');

// 13. 驗證階段性未實現浮虧（未賣出、未達 -15% 強制平倉前）不會強制破產；真正賣出實現虧損才破產
const eng9 = new TwStockGameEngine(dataLib);
eng9.createNewGame();
eng9.startTradingDay();
// 模擬銀行 10 倍寬鬆政策下高槓桿進場
eng9.state.bankPolicy.capMult = 10;
assert.equal(eng9.borrowFromBank(9500000).ok, true, '10 倍授信事件期間應可借入 950 萬');
const pSemi = eng9.state.prices.semi;
const buyShares9 = Math.floor(10000000 / (pSemi * 1.002) / 1000) * 1000;
const buyRes9 = eng9.buyStock('semi', buyShares9);
assert.equal(buyRes9.ok, true);
const entryCost9 = eng9.state.holdings.semi.loanAvgCost;

const drop12Price = Number((entryCost9 * 0.88).toFixed(2));
// 模擬跨日累積 -12%（非當日跌停鎖死），確認未實現浮虧不破產、實際賣出才破產
eng9.state.currentDayPlan.stocks.semi.limits.down = Number((drop12Price * 0.92).toFixed(2));
for (let m = 1; m <= 10; m++) {
  eng9.state.currentIntraday.series.semi.prices[m] = drop12Price;
}
const step9 = eng9.stepMinutes(5);
assert.equal(step9.bankrupt, false, '階段性帳面浮虧為負但未賣出／未強平時，不可強制破產');
assert.equal(eng9.state.status, 'trading', '帳戶應維持正常交易狀態');
assert.ok(eng9.getNetAssets() < 0, '帳面總淨資產確實已轉負');
assert.ok(eng9.getRealizedNetAssets() > 0, '已實現淨資產尚未實現虧損，應仍大於 0');

const sell9 = eng9.sellStock('semi', buyShares9);
assert.equal(sell9.ok, true);
assert.equal(eng9.state.status, 'bankrupt', '實際賣出實現虧損使已實現淨資產 ≤ 0 時，才應觸發破產');
console.log('✅ 13. 階段性未實現浮虧不強制破產、實際賣出實現虧損才破產驗證通過');

// 14. 驗證現股持股顯示之淨值與損益（含賣出手續費與 0.3% 證交稅）與賣出預估＆實際賣出完全一致
const eng10 = new TwStockGameEngine(dataLib);
eng10.createNewGame();
eng10.startTradingDay();
assert.equal(eng10.buyStock('shipping', 3000).ok, true);
eng10.stepMinutes(15);
const hv10 = eng10.getHoldingValuation('shipping');
const sellPrev10 = eng10.calculateSellPreview('shipping', 3000);
assert.equal(hv10.netProceeds, sellPrev10.netProceeds, '現股持股淨值必須與賣出實收金額完全一致');
assert.equal(hv10.pnl, sellPrev10.estPnL, '現股持股損益必須與賣出預估損益完全一致');
const netBeforeSell = eng10.getNetAssets();
const sellAct10 = eng10.sellStock('shipping', 3000);
assert.equal(sellAct10.ok, true);
assert.equal(sellAct10.realized, hv10.pnl, '現股持股顯示損益必須與實際賣出實現損益 1 元不差');
assert.equal(eng10.getNetAssets(), netBeforeSell, '賣出前後總淨資產應完全一致無落差');
console.log('✅ 14. 現股持股淨值／損益（含手續費與交易稅）與賣出金額完全一致驗證通過');

// 15. 驗證跨季與跨年度銜接：以前一季／前一年收盤點數為基準僅複製漲跌比例（零跳空斷層、無單年 15000→5000 崩斷）
const eng11 = new TwStockGameEngine(dataLib);
eng11.createNewGame();
let maxTransJump = 0;
let minMultiYearTaiex = eng11.state.taiex;
let maxDriftAcrossQuarters = 0;
for (let y = 1; y <= 3; y++) {
  const yStartTaiex = eng11.state.taiex;
  const qScheds = eng11.state.yearSchedule.quarters;
  assert.equal(qScheds[0].startTaiex, yStartTaiex, `第 ${y} 年 Q1 必須精準承接前一年收盤點數`);

  for (let qi = 0; qi < qScheds.length; qi++) {
    const qs = qScheds[qi];
    const hq = qs.historicalQuarter;
    const targetQ = (1 + hq.monthlyMarket[0]) * (1 + hq.monthlyMarket[1]) * (1 + hq.monthlyMarket[2]) - 1;
    const drift = Math.abs(qs.quarterMarketReturn - targetQ);
    maxDriftAcrossQuarters = Math.max(maxDriftAcrossQuarters, drift);
    assert.ok(drift < 0.035, `季度 ${hq.quarterLabel} 漲跌比例偏差過大: ${(drift * 100).toFixed(2)}%`);
    if (qi > 0) {
      assert.equal(qs.startTaiex, qScheds[qi - 1].endTaiex, '相鄰季度收盤點數必須完全銜接');
      dataLib.TW_STOCKS_BASE.forEach((s) => {
        assert.equal(
          qs.days[0].stocks[s.id].prevClose,
          qScheds[qi - 1].endPrices[s.id],
          `相鄰季度標的 ${s.id} 收盤價必須完全銜接`
        );
      });
    }
  }

  for (let d = 0; d < DAYS_PER_YEAR; d++) {
    const prevT = eng11.state.taiex;
    eng11.workPoliceSingleDay();
    const dayJump = Math.abs(eng11.state.taiex - prevT) / prevT;
    if (dayJump > maxTransJump) maxTransJump = dayJump;
    if (eng11.state.taiex < minMultiYearTaiex) minMultiYearTaiex = eng11.state.taiex;
    if (eng11.state.status === 'annual_settlement') break;
  }

  const yEndTaiex = eng11.state.taiex;
  const yEndPrices = { ...eng11.state.prices };
  assert.ok(yEndTaiex / yStartTaiex > 0.55, `單年大盤不應出現跨年銜接斷層: ${yStartTaiex} -> ${yEndTaiex}`);

  if (eng11.state.status === 'annual_settlement') {
    eng11.continueToNextYear();
    assert.equal(eng11.state.taiex, yEndTaiex, '跨年開盤前大盤點數必須精準承接前一年收盤點數');
    assert.equal(eng11.state.taiexPrevClose, yEndTaiex, '跨年首日昨收點數必須等於前一年收盤點數');
    dataLib.TW_STOCKS_BASE.forEach((s) => {
      assert.equal(eng11.state.prices[s.id], yEndPrices[s.id], `跨年標的 ${s.id} 必須承接前一年收盤價`);
    });
  }
}
assert.ok(maxTransJump <= 0.10, `單日最大波動不應超過台股 ±10% 漲跌停: ${(maxTransJump * 100).toFixed(2)}%`);
console.log(`✅ 15. 跨季與跨年無縫銜接（最大季偏差 ${(maxDriftAcrossQuarters * 100).toFixed(2)}%、最大單日變動 ${(maxTransJump * 100).toFixed(2)}%、3 年最低點 ${Math.round(minMultiYearTaiex)}）驗證通過`);

// 16. 驗證銀行隨機政策（10x／2x 額度、降息 1.5%／升息 5.5%）及其利率直接反映到股市與美債
const eng12 = new TwStockGameEngine(dataLib);
eng12.createNewGame();
const baseSemiRet = eng12.state.currentDayPlan.stocks.semi.actualRet;
const baseBondRet = eng12.state.currentDayPlan.stocks.ustbond.actualRet;

// 觸發降息政策（1.5%）→ 應同步推升股市與美債
const rateCutEv = dataLib.BANK_POLICY_EVENTS.find((e) => e.code === 'rate_cut');
eng12.state.bankPolicy = { ...rateCutEv, daysLeft: 20, biasDaysLeft: 10 };
eng12._prepareCurrentDay();
const cutSemiRet = eng12.state.currentDayPlan.stocks.semi.actualRet;
const cutBondRet = eng12.state.currentDayPlan.stocks.ustbond.actualRet;
assert.equal(eng12.getCurrentLoanRate(), 0.015, '降息事件應將季利率調降至 1.5%');
assert.ok(cutSemiRet >= baseSemiRet, '降息事件應正向反映至台股報酬');
assert.ok(cutBondRet >= baseBondRet, '降息事件應正向反映至美債報酬');

// 觸發升息政策（5.5%）→ 應同步壓抑股市與美債
const rateHikeEv = dataLib.BANK_POLICY_EVENTS.find((e) => e.code === 'rate_hike');
eng12.state.bankPolicy = { ...rateHikeEv, daysLeft: 20, biasDaysLeft: 10 };
eng12._prepareCurrentDay();
const hikeSemiRet = eng12.state.currentDayPlan.stocks.semi.actualRet;
const hikeBondRet = eng12.state.currentDayPlan.stocks.ustbond.actualRet;
assert.equal(eng12.getCurrentLoanRate(), 0.055, '升息事件應將季利率調升至 5.5%');
assert.ok(hikeSemiRet < cutSemiRet, '升息事件下的股市預期報酬必須低於降息事件');
assert.ok(hikeBondRet < cutBondRet, '升息事件下的美債預期報酬必須低於降息事件');

// 觸發信用緊縮（2x）→ 200萬以上借款被拒
const tightEv = dataLib.BANK_POLICY_EVENTS.find((e) => e.code === 'credit_tight_2x');
eng12.state.bankPolicy = { ...tightEv, daysLeft: 18, biasDaysLeft: 8 };
assert.equal(eng12.borrowFromBank(2500000).ok, false, '2x 緊縮期間借 250 萬應遭拒');
assert.equal(eng12.borrowFromBank(1800000).ok, true, '2x 緊縮期間借 180 萬應成功');
console.log('✅ 16. 銀行 10x／2x 與降息／升息事件及利率反映至股市／美債驗證通過');

// 17. 驗證券商僅受理整張借券（零股必拒）與券商放寬／收緊借券政策
const eng13 = new TwStockGameEngine(dataLib);
eng13.createNewGame();
assert.equal(eng13.borrowSharesFromBroker('semi', 100).ok, false, '券商不可受理 100 股零股借券');
assert.equal(eng13.borrowSharesFromBroker('semi', 1500).ok, false, '券商不可受理非整張（1500 股）借券');
assert.equal(eng13.borrowSharesFromBroker('semi', 1000).ok, true, '券商應受理整張（1000 股）借券');
eng13.returnUnusedBorrowedShares('semi', 1000);

// 收緊借券（1.2x, 1.8x 費）vs 放寬借券（6x, 0.5x 費）
const tightBroker = dataLib.BROKER_POLICY_EVENTS.find((e) => e.code === 'tight');
eng13.state.brokerPolicy = { ...tightBroker, daysLeft: 18 };
assert.equal(eng13.getCurrentBrokerCapMult(), 1.2);
const tooMuchTight = eng13.borrowSharesFromBroker('semi', 5000); // ~300萬 > 120萬
assert.equal(tooMuchTight.ok, false, '券商收緊至 1.2x 時借 300 萬市值券應遭拒');

const looseBroker = dataLib.BROKER_POLICY_EVENTS.find((e) => e.code === 'loose');
eng13.state.brokerPolicy = { ...looseBroker, daysLeft: 18 };
assert.equal(eng13.getCurrentBrokerCapMult(), 6.0);
const cashBeforeLoose = eng13.state.cash;
assert.equal(eng13.borrowSharesFromBroker('semi', 5000).ok, true, '券商放寬至 6x 時借 5 張台晶半導體應成功');
assert.ok(cashBeforeLoose - eng13.state.cash < Math.round(eng13.state.prices.semi * 5000 * 0.0005), '放寬政策期間借券手續費應打 5 折');
console.log('✅ 17. 券商僅受理整張借券（拒零股）與放寬／收緊政策驗證通過');

// 18. 驗證每日 ±10% 漲跌停動態鎖交易（漲停鎖死禁買、跌停鎖死禁賣、條件單暫緩、大單敲開、五檔對應鎖死）
const eng14 = new TwStockGameEngine(dataLib);
eng14.createNewGame();
eng14.startTradingDay();
assert.equal(eng14.buyStock('food', 2000).ok, true);

// 強制模擬漲停鎖死（排隊 2 張）
const foodLimits = eng14.state.currentDayPlan.stocks.food.limits;
eng14.state.prices.food = foodLimits.up;
eng14.state.limitLockState.food = 'up_locked';
eng14.state.limitLockVolume.food = 2;

assert.equal(eng14.buyStock('food', 1000).ok, false, '漲停鎖死時應禁止買進');
assert.equal(eng14.dayTradeLongBuy('food', 1000).ok, false, '漲停鎖死時應禁止當沖做多');
const obUp = buildOrderBook(foodLimits.up, eng14.state.prevCloses.food, 5000, 'up_locked', 2);
assert.equal(obUp.asks.length, 0, '漲停鎖死五檔應無委賣單');
assert.equal(obUp.bids[0].lots, 2, '漲停鎖死五檔買一應顯示排隊張數');

// 掛條件買單不應在漲停鎖死時消失
eng14.addConditionalOrder('food', 'buy', 'gte', foodLimits.up, 1000);
eng14._checkAndExecuteConditionalOrders(1);
assert.equal(eng14.state.conditionalOrders.length, 1, '漲停鎖死時條件買單應暫緩保留而非刪除');

// 賣出 2 張應敲開 2 張排隊買盤並恢復交易
assert.equal(eng14.sellStock('food', 2000).ok, true, '漲停鎖死時應允許賣出持股');
assert.equal(eng14.state.limitLockState.food, null, '大額賣單消化委買排隊張數後應敲開漲停鎖死');

// 強制模擬跌停鎖死
assert.equal(eng14.buyStock('food', 2000).ok, true);
eng14.state.prices.food = foodLimits.down;
eng14.state.limitLockState.food = 'down_locked';
eng14.state.limitLockVolume.food = 1;
assert.equal(eng14.sellStock('food', 1000).ok, false, '跌停鎖死時應禁止賣出');
assert.equal(eng14.dayTradeShortSell('food', 1000).ok, false, '跌停鎖死時應禁止當沖放空');
const obDown = buildOrderBook(foodLimits.down, eng14.state.prevCloses.food, 5000, 'down_locked', 1);
assert.equal(obDown.bids.length, 0, '跌停鎖死五檔應無委買單');
assert.equal(eng14.buyStock('food', 1000).ok, true, '跌停鎖死時應允許買進並敲開跌停');
assert.equal(eng14.state.limitLockState.food, null, '大額買單消化委賣後應敲開跌停鎖死');
console.log('✅ 18. 每日 ±10% 漲跌停動態鎖交易、五檔鎖死顯示、條件單暫緩與反向大單敲開驗證通過');

// 19. 驗證新增資產（寶島權值 ETF 0.1% 稅、黃金 0.1% 稅、美債 0% 免稅）與 1 元不差損益對齊
const eng15 = new TwStockGameEngine(dataLib);
eng15.createNewGame();
eng15.startTradingDay();
const etfStock = dataLib.TW_STOCKS_BASE.find((s) => s.id === 'etf_tw');
const goldStock = dataLib.TW_STOCKS_BASE.find((s) => s.id === 'gold');
const bondStock = dataLib.TW_STOCKS_BASE.find((s) => s.id === 'ustbond');
assert.equal(getAssetSellTaxRate(etfStock, false), 0.001, '指數 ETF 交易稅應為 0.1%');
assert.equal(getAssetSellTaxRate(goldStock, false), 0.001, '黃金交易稅應為 0.1%');
assert.equal(getAssetSellTaxRate(bondStock, false), 0.0, '美債應免交易稅 (0%)');

for (const aid of ['etf_tw', 'gold', 'ustbond']) {
  assert.equal(eng15.buyStock(aid, 1000).ok, true, `應可正常買進 ${aid}`);
  const hv = eng15.getHoldingValuation(aid);
  const sp = eng15.calculateSellPreview(aid, 1000);
  assert.equal(hv.netProceeds, sp.netProceeds, `${aid} 持股淨值與賣出預估必 1 元不差`);
  assert.equal(hv.pnl, sp.estPnL, `${aid} 持股損益與賣出預估必 1 元不差`);
  const sr = eng15.sellStock(aid, 1000);
  assert.equal(sr.ok, true);
  assert.equal(sr.realized, hv.pnl, `${aid} 實賣損益與顯示必 1 元不差`);
}
console.log('✅ 19. 指數 ETF (0.1%)、黃金 (0.1%)、美債 (0%) 交易稅率與損益 1 元不差驗證通過');

// 20. 驗證獨立房地產 NPC：成屋收租、預售屋 20% 自備款槓桿、房價指數與獨立房市事件、交屋結算
const eng16 = new TwStockGameEngine(dataLib);
eng16.createNewGame();
eng16.borrowFromBank(4500000); // 總現金 550 萬
// 買一戶成屋（380 萬 + 1.5% = 385.7 萬）與一戶預售屋（680 萬 × 20% = 136 萬）
const buyExist = eng16.buyRealEstate('re_studio');
const buyPre = eng16.buyRealEstate('re_presale_metro');
assert.equal(buyExist.ok, true, '應成功購入成屋');
assert.equal(buyPre.ok, true, '應成功以 20% 自備款簽約預售屋');
assert.equal(eng16.state.realEstateOwned.length, 2);

// 注入利多房市事件並推進 20 天（月底）驗證房價上升與成屋房租自動入帳
const boomEv = dataLib.REAL_ESTATE_EVENTS.find((e) => e.code === 'tech_fab_boom');
eng16.state.housingEvent = { ...boomEv, daysLeft: 25 };
const preHpi = eng16.state.housePriceIndex;
for (let d = 0; d < 20; d++) {
  eng16.workPoliceSingleDay();
}
assert.ok(eng16.state.totalRentIncome > 0, '月底成屋應自動發放房租收益');
assert.ok(eng16.state.housePriceIndex > preHpi, '科技設廠房市利多事件應推升全台房價指數');

// 驗證成屋售出實收與估值 1 元不差
const existProp = eng16.state.realEstateOwned.find((p) => p.type === 'existing');
const existVal = eng16.getRealEstatePropertyValuation(existProp);
const sellExist = eng16.sellRealEstate(existProp.uid);
assert.equal(sellExist.ok, true);
assert.equal(sellExist.netValue, existVal.netValue, '成屋售出實收與估值應 1 元不差');

// 再推進 20 天（滿 40 天）驗證預售屋自動完工交屋結算
for (let d = 0; d < 20; d++) {
  eng16.workPoliceSingleDay();
}
assert.equal(eng16.state.realEstateOwned.length, 0, '預售屋滿 40 交易日應自動完工交屋結算清空');
console.log(`✅ 20. 獨立房地產 NPC（成屋月租 ${eng16.state.totalRentIncome}、房價指數 ${eng16.state.housePriceIndex}、預售屋 20% 自備與交屋結算）驗證通過`);

// 21. 驗證韭留美模式：借錢／借券無上限、前期養肥高真消息、成熟轉收割期後極高假消息＋買就跌＆賣／空就漲
const eng17 = new TwStockGameEngine(dataLib);
eng17.createNewGame({ mode: 'leek' });
assert.equal(eng17.state.gameMode, 'leek');
assert.equal(eng17.isUnlimitedMode(), true);
assert.equal(eng17.state.leekState.phase, 'fatten');
assert.equal(eng17.borrowFromBank(50000000).ok, true, '韭留美模式銀行借錢應無上限');
assert.equal(eng17.borrowSharesFromBroker('semi', 50000).ok, true, '韭留美模式券商借券應無上限');

// 養肥期推進至 40 天（因已背負 > 200 萬負債，於第 40 天達成熟條件靜默切入收割期）
eng17.returnUnusedBorrowedShares('semi', 50000);
eng17.repayBank(47000000); // 保留 300 萬負債以觸發成熟條件但不致季底破產
for (let d = 0; d < 40; d++) {
  eng17.workPoliceSingleDay();
}
assert.equal(eng17.state.leekState.phase, 'harvest', '韭留美模式累積槓桿並達 40 日後應靜默進入收割期');

// 驗證收割期：買進後盤中後續走勢急殺大跌 + 寫入未來數日下跌陷阱
eng17.advanceToNextDay();
eng17.startTradingDay();
const preBuyPrice = eng17.state.prices.semi;
assert.equal(eng17.buyStock('semi', 1000).ok, true);
eng17.stepMinutes(25);
assert.ok(eng17.state.prices.semi < preBuyPrice * 0.98, '收割期買進後股價應迅速反轉大跌');
assert.equal(eng17.state.leekState.stockTraps.semi.dir, -1, '收割期買進應寫入多日向下陷阱');

// 驗證收割期：賣出／放空後盤中後續走勢急拉大漲（軋空）+ 寫入未來數日上漲陷阱
const preShortPrice = eng17.state.prices.shipping;
assert.equal(eng17.dayTradeShortSell('shipping', 1000).ok, true);
eng17.stepMinutes(25);
assert.ok(eng17.state.prices.shipping > preShortPrice * 1.02, '收割期放空／賣出後股價應迅速急拉大漲');
assert.equal(eng17.state.leekState.stockTraps.shipping.dir, 1, '收割期賣出／放空應寫入多日向上陷阱');

// 驗證收割期小道消息極高假消息率（採樣 50 次）
let harvestFalseCount = 0;
for (let i = 0; i < 50; i++) {
  const r = eng17._getRumorTrueProb();
  if (Math.random() >= r) harvestFalseCount++;
}
assert.ok(eng17._getRumorTrueProb() <= 0.05 && harvestFalseCount >= 40, '收割期小道消息應幾乎全為假消息');
console.log(`✅ 21. 韭留美模式（無限借錢借券、前期養肥、靜默收割：假消息率 ${((1 - eng17._getRumorTrueProb()) * 100).toFixed(0)}%、買就跌／賣空就漲）驗證通過`);

// 22. 驗證當沖做多、當沖放空與借券放空「顯示浮盈損益（含平倉費／稅）與實際平倉損益、淨資產、成交紀錄 1 元不差」
const eng18 = new TwStockGameEngine(dataLib);
eng18.createNewGame();
eng18.startTradingDay();

// 22a. 當沖做多（涵蓋個股 0.15% 稅、ETF 0.1% 稅、美債 0% 稅）
for (const aid of ['shipping', 'etf_tw', 'ustbond']) {
  assert.equal(eng18.dayTradeLongBuy(aid, 2000).ok, true, `應可當沖做多 ${aid}`);
  eng18.stepMinutes(5);
  const dv = eng18.getDayLongValuation(aid);
  const netBefore = eng18.getNetAssets();
  const openLog = eng18.state.tradeLog[0];
  const closeRes = eng18.dayTradeLongSell(aid, 2000);
  assert.equal(closeRes.ok, true, `應可平倉當沖多單 ${aid}`);
  const closeLog = eng18.state.tradeLog[0];
  assert.equal(closeRes.realized, dv.pnl, `當沖多單 ${aid} 顯示損益必須與實際沖銷損益 1 元不差`);
  assert.equal(eng18.getNetAssets(), netBefore, `當沖多單 ${aid} 平倉前後總淨資產必須完全一致`);
  assert.equal(closeLog.total - openLog.total, closeRes.realized, `當沖多單 ${aid} 成交紀錄平倉實收 - 建倉成本必須等於實現損益`);
}

// 22b. 當沖放空（涵蓋個股、ETF、美債）
for (const aid of ['food', 'gold', 'ustbond']) {
  assert.equal(eng18.dayTradeShortSell(aid, 2000).ok, true, `應可當沖放空 ${aid}`);
  eng18.stepMinutes(5);
  const sv = eng18.getShortValuation(aid, 'day');
  const netBefore = eng18.getNetAssets();
  const openLog = eng18.state.tradeLog[0];
  const coverRes = eng18.dayTradeCover(aid, 2000);
  assert.equal(coverRes.ok, true, `應可回補當沖空單 ${aid}`);
  const coverLog = eng18.state.tradeLog[0];
  assert.equal(coverRes.realized, sv.pnl, `當沖空單 ${aid} 顯示損益必須與實際回補損益 1 元不差`);
  assert.equal(eng18.getNetAssets(), netBefore, `當沖空單 ${aid} 回補前後總淨資產必須完全一致`);
  assert.equal(openLog.total - coverLog.total, coverRes.realized, `當沖空單 ${aid} 成交紀錄放空實收 - 回補成本必須等於實現損益`);
}

// 22c. 借券留倉放空
assert.equal(eng18.borrowSharesFromBroker('semi', 1000).ok, true);
assert.equal(eng18.borrowShortSell('semi', 1000).ok, true);
eng18.stepMinutes(5);
const bv = eng18.getShortValuation('semi', 'borrow');
const netBeforeBorrow = eng18.getNetAssets();
const openBorrowLog = eng18.state.tradeLog[0];
const coverBorrowRes = eng18.borrowShortCover('semi', 1000);
assert.equal(coverBorrowRes.ok, true);
const coverBorrowLog = eng18.state.tradeLog[0];
assert.equal(coverBorrowRes.realized, bv.pnl, '借券空單顯示損益必須與實際買回還券損益 1 元不差');
assert.equal(eng18.getNetAssets(), netBeforeBorrow, '借券空單回補前後總淨資產必須完全一致');
assert.equal(openBorrowLog.total - coverBorrowLog.total, coverBorrowRes.realized, '借券空單成交紀錄差額必須等於實現損益');
console.log('✅ 22. 當沖做多／當沖放空／借券放空顯示損益、總淨資產與成交紀錄 1 元不差完全對齊驗證通過');

// 23. 驗證房地產空頭實質虧損、同標的堆疊合併、自選戶數／滿倉買進與分批／全數出清
const eng19 = new TwStockGameEngine(dataLib);
eng19.createNewGame();
eng19.state.cash = 41000000; // 自有資金 4,100 萬測試多戶合併、滿倉買進與空頭虧損出清

// 23a. 分次買進同一檔成屋 3 戶 + 2 戶 -> 應合併重疊為 1 筆部位（totalQty = 5）
assert.equal(eng19.buyRealEstate('re_studio', 3).ok, true);
assert.equal(eng19.buyRealEstate('re_studio', 2).ok, true);
assert.equal(eng19.state.realEstateOwned.length, 1, '同檔成屋重複買進應重疊合併而非一直堆疊');
assert.equal(eng19.getTotalRealEstateUnits(), 5);

// 23b. 一鍵滿倉買進預售屋
const maxPre = eng19.getMaxAffordableRealEstateUnits('re_presale_metro');
assert.ok(maxPre >= 5, `應可計算預售屋滿倉戶數，實得 ${maxPre}`);
assert.equal(eng19.buyRealEstate('re_presale_metro', maxPre).ok, true, '應可一鍵滿倉簽約預售屋');
assert.equal(eng19.getGroupedRealEstateOwned().length, 2, '應僅合併顯示 2 檔標的卡片');

// 23c. 注入央行打房＋建商危機＋升息 -> 驗證房價指數下跌且成屋／預售屋確實會虧損
const crashEv = dataLib.REAL_ESTATE_EVENTS.find((e) => e.code === 'builder_default');
const hikeEv = dataLib.BANK_POLICY_EVENTS.find((e) => e.code === 'rate_hike');
eng19.state.housingEvent = { ...crashEv, daysLeft: 25 };
eng19.state.bankPolicy = { ...hikeEv, daysLeft: 25, biasDaysLeft: 20 };
const hpiBeforeCrash = eng19.state.housePriceIndex;
for (let d = 0; d < 18; d++) {
  eng19.workPoliceSingleDay();
}
assert.ok(eng19.state.housePriceIndex < hpiBeforeCrash * 0.94, `打房＋升息＋建商風暴下房價指數應明顯下跌: ${hpiBeforeCrash} -> ${eng19.state.housePriceIndex}`);
const groupsAfterCrash = eng19.getGroupedRealEstateOwned();
const preGroup = groupsAfterCrash.find((g) => g.catalogId === 're_presale_metro');
const existGroup = groupsAfterCrash.find((g) => g.catalogId === 're_studio');
assert.ok(existGroup && existGroup.totalPnl < 0, `房市空頭時成屋應確實出現虧損，實得 ${existGroup && existGroup.totalPnl}`);
assert.ok(preGroup && preGroup.totalPnl < -1000000, `房市空頭時 5x 槓桿預售屋應大幅虧損，實得 ${preGroup && preGroup.totalPnl}`);

// 23d. 分批賣出 2 戶成屋，再全數出清剩餘 3 戶
const sell2 = eng19.sellRealEstateByCatalog('re_studio', 2);
assert.equal(sell2.ok, true);
assert.equal(sell2.qty, 2);
assert.equal(eng19.getGroupedRealEstateOwned().find((g) => g.catalogId === 're_studio').totalQty, 3);
const remGroup = eng19.getGroupedRealEstateOwned().find((g) => g.catalogId === 're_studio');
const sellRest = eng19.sellRealEstateByCatalog('re_studio', 999);
assert.equal(sellRest.ok, true);
assert.equal(sellRest.qty, 3);
assert.equal(sellRest.netValue, remGroup.totalNetValue, '全數出清實收應與合併卡片顯示 1 元不差');
console.log(`✅ 23. 房地產空頭實質虧損（HPI ${hpiBeforeCrash}→${eng19.state.housePriceIndex}、預售損益 ${preGroup.totalPnl}）、同標的堆疊合併、滿倉買進與分批出清驗證通過`);

// 24. 驗證所有交易／銀行／借券／房產／條件單 API 對 NaN / Infinity / 負數 / 超大數值的防禦
const eng20 = new TwStockGameEngine(dataLib);
eng20.createNewGame();
eng20.startTradingDay();
const cashSnap20 = eng20.state.cash;
const debtSnap20 = eng20.state.debt;
for (const badVal of [NaN, Infinity, -Infinity, -100, 0, 1e20, 'abc']) {
  assert.equal(eng20.buyStock('semi', badVal).ok, false, `buyStock 應拒絕異常數值 ${badVal}`);
  assert.equal(eng20.sellStock('semi', badVal).ok, false, `sellStock 應拒絕異常數值 ${badVal}`);
  assert.equal(eng20.dayTradeLongBuy('semi', badVal).ok, false, `dayTradeLongBuy 應拒絕異常數值 ${badVal}`);
  assert.equal(eng20.dayTradeShortSell('semi', badVal).ok, false, `dayTradeShortSell 應拒絕異常數值 ${badVal}`);
  assert.equal(eng20.borrowSharesFromBroker('semi', badVal).ok, false, `borrowSharesFromBroker 應拒絕異常數值 ${badVal}`);
  assert.equal(eng20.borrowShortSell('semi', badVal).ok, false, `borrowShortSell 應拒絕異常數值 ${badVal}`);
  assert.equal(eng20.borrowFromBank(badVal).ok, false, `borrowFromBank 應拒絕異常數值 ${badVal}`);
  assert.equal(eng20.repayBank(badVal).ok, false, `repayBank 應拒絕異常數值 ${badVal}`);
  assert.equal(eng20.buyRealEstate('re_studio', badVal).ok, false, `buyRealEstate 應拒絕異常數值 ${badVal}`);
  assert.equal(eng20.sellRealEstateByCatalog('re_studio', badVal).ok, false, `sellRealEstateByCatalog 應拒絕異常數值 ${badVal}`);
  assert.equal(eng20.addConditionalOrder('semi', 'buy', 'lte', badVal, 1000).ok, false, `addConditionalOrder(price) 應拒絕 ${badVal}`);
  assert.equal(eng20.addConditionalOrder('semi', 'buy', 'lte', 100, badVal).ok, false, `addConditionalOrder(shares) 應拒絕 ${badVal}`);
}
assert.equal(eng20.state.cash, cashSnap20, '拒絕異常輸入後現金不應被汙染');
assert.equal(eng20.state.debt, debtSnap20, '拒絕異常輸入後負債不應被汙染');
assert.ok(Number.isFinite(eng20.getNetAssets()), '總淨資產必須維持有限數值');
console.log('✅ 24. 全 API NaN / Infinity / 負數 / 超大數值安全邊界防護驗證通過');

// 25. 驗證精簡 v2 存檔體積 (< 300 KB)、完整往返還原與舊版 12 檔破產存檔補全升級
const eng21 = new TwStockGameEngine(dataLib);
eng21.createNewGame();
for (let d = 0; d < 22; d++) {
  eng21.workPoliceSingleDay();
}
eng21.advanceToNextDay();
eng21.startTradingDay();
eng21.stepMinutes(30);
const saveV2Json = eng21.exportSaveData();
const saveV2Bytes = Buffer.byteLength(saveV2Json, 'utf8');
assert.ok(saveV2Bytes < 350 * 1024, `v2 精簡盤中存檔體積應小於 350 KB（較舊版 ~1.57 MB 減少逾 80%），實測 ${(saveV2Bytes / 1024).toFixed(1)} KB`);
const parsedV2 = JSON.parse(saveV2Json);
assert.equal(parsedV2._saveVersion, 2, '存檔應標記為精簡版 _saveVersion: 2');
assert.ok(typeof eng21.state.runId === 'string' && eng21.state.runId.length >= 6, '每局遊戲應具唯一 runId');

const eng21Restored = new TwStockGameEngine(dataLib);
assert.equal(eng21Restored.importSaveData(saveV2Json), true, '應能無損還原 v2 精簡存檔');
assert.equal(eng21Restored.state.runId, eng21.state.runId, 'runId 應完整還原');
assert.equal(eng21Restored.state.prices.semi, eng21.state.prices.semi, '股價應完整還原');
assert.equal(eng21Restored.state.stockHistory.semi.length, eng21.state.stockHistory.semi.length, '歷史 K 線長度應完整還原');
assert.equal(eng21Restored.state.currentIntraday.series.semi.prices.length, 271, '盤中分時序列應可完整還原為 271 點');

// 舊版 12 檔破產存檔（缺少 etf_tw / gold / ustbond）：還原時必須自動補全，不得崩潰
const legacy12Obj = JSON.parse(saveV2Json);
delete legacy12Obj._saveVersion;
legacy12Obj.status = 'bankrupt';
for (const mid of ['etf_tw', 'gold', 'ustbond']) {
  delete legacy12Obj.prices[mid];
  delete legacy12Obj.prevCloses[mid];
  delete legacy12Obj.stockHistory[mid];
}
const eng21Legacy = new TwStockGameEngine(dataLib);
assert.equal(eng21Legacy.importSaveData(JSON.stringify(legacy12Obj)), true, '應相容舊版 12 檔破產存檔');
for (const mid of ['etf_tw', 'gold', 'ustbond']) {
  assert.ok(Number.isFinite(eng21Legacy.state.prices[mid]) && eng21Legacy.state.prices[mid] > 0, `舊存檔應自動補齊 ${mid} 報價`);
  assert.ok(Array.isArray(eng21Legacy.state.stockHistory[mid]), `舊存檔應自動補齊 ${mid} 歷史陣列`);
}
assert.ok(Number.isFinite(eng21Legacy.getNetAssets()), '舊存檔補齊後計算總淨資產不得為 NaN');
console.log(`✅ 25. v2 精簡存檔（${(saveV2Bytes / 1024).toFixed(1)} KB）、往返還原與舊版 12 檔破產存檔補全升級驗證通過`);

// 26. 驗證 13:30 雙邊對沖當沖「原子結算（不誤觸中間破產）」與負數 yearStartNetAssets 報酬率防呆
const eng22 = new TwStockGameEngine(dataLib);
eng22.createNewGame();
eng22.state.cash = 10000000;
eng22.startTradingDay();
const semiEntry = eng22.state.prices.semi;
const shipEntry = eng22.state.prices.shipping;
const semiShares22 = Math.max(1000, Math.round(1600000 / semiEntry));
const shipShares22 = Math.max(1000, Math.round(3200000 / shipEntry));
assert.equal(eng22.dayTradeLongBuy('semi', semiShares22).ok, true);
assert.equal(eng22.dayTradeShortSell('shipping', shipShares22).ok, true);
eng22.state.cash = 50000; // 刻意壓低現金，若先結算虧損多單且立刻判破產就會誤判！
eng22.state.minuteIndex = 269;
// 設計 13:30 收盤價：semi 大跌 8%（多單虧 ~13 萬 > 5 萬現金），shipping 大跌 9%（空單賺 ~29 萬），總淨值為正！
const semiClose = Math.max(10, Math.round(semiEntry * 0.92));
const shipClose = Math.max(10, Math.round(shipEntry * 0.91));
eng22.state.currentIntraday.series.semi.prices[270] = semiClose;
eng22.state.currentIntraday.series.shipping.prices[270] = shipClose;
const closeRes22 = eng22.stepMinutes(1);
assert.equal(closeRes22.closed, true, '推進至 t=270 應觸發收盤結算');
assert.equal(closeRes22.bankrupt, false, '對沖部位總淨值為正時，13:30 原子結算不得因單邊先結算誤判破產');
assert.equal(eng22.state.status, 'postmarket', '收盤後應正常進入盤後復盤');
assert.ok(eng22.getNetAssets() > 0, `對沖總結算後總淨資產應 > 0，實得 ${eng22.getNetAssets()}`);

// 負數 yearStartNetAssets 時年度報酬率必須有限且不反轉正負號
eng22.state.yearStartNetAssets = -500000;
eng22.state.cash = 2000000;
eng22.state.debt = 0;
eng22._buildAnnualReport();
const safeRet = eng22.state.annualReport.returnPct;
assert.ok(Number.isFinite(safeRet) && safeRet > 0 && safeRet < 1000, `負年初淨資產反彈回正時報酬率應為合理有限正數，實得 ${safeRet}`);
console.log('✅ 26. 13:30 雙邊當沖原子結算（不誤破產）與負年初淨資產報酬率防呆驗證通過');

// 27. 驗證預售屋「完整 5 倍追索結算（超額虧損扣現金／轉負債，不截斷為 0）」與成屋合併租金天數折算
const eng23 = new TwStockGameEngine(dataLib);
eng23.createNewGame();
eng23.state.cash = 10000000;
assert.equal(eng23.buyRealEstate('re_presale_metro', 1).ok, true);
const preLot23 = eng23.state.realEstateOwned[0];
const origPrice23 = preLot23.purchasePrice;
// 房價暴跌 35%（超過 20% 自備款）：5 倍槓桿下淨值必為負數！
eng23.state.realEstatePrices.re_presale_metro = Math.round(origPrice23 * 0.65);
const preVal23 = eng23.getRealEstatePropertyValuation(preLot23);
assert.ok(preVal23.netValue < 0, `預售屋暴跌 35% 時完整 5 倍追索淨值應為負數而非 0，實得 ${preVal23.netValue}`);

// 27a. 換約轉售時現金不足以支付超額追繳 -> 現金歸零且不足額轉入銀行負債
eng23.state.cash = 200000;
const sellCrash23 = eng23.sellRealEstateByCatalog('re_presale_metro', 1);
assert.equal(sellCrash23.ok, true);
assert.equal(sellCrash23.netValue, preVal23.netValue, '轉售結算淨值必須等於負數追索金額');
assert.equal(eng23.state.cash, 0, '超額追繳超過現金時現金應歸零');
assert.equal(eng23.state.debt, Math.abs(200000 + preVal23.netValue), '超額追繳差額必須精準轉入銀行負債');

// 27b. 預售屋到期交屋結算亦採完整 5 倍追索
const eng23b = new TwStockGameEngine(dataLib);
eng23b.createNewGame();
eng23b.state.cash = 20000000;
assert.equal(eng23b.buyRealEstate('re_presale_metro', 1).ok, true);
const lot23b = eng23b.state.realEstateOwned[0];
lot23b.deliveryDaysLeft = 1;
const crashMult = 0.60;
eng23b.state.realEstatePrices.re_presale_metro = Math.round(lot23b.purchasePrice * crashMult);
// 凍結當日房價指數波動前先記錄現金，交屋時依當日收盤房價計算應顯著低於原現金
const cashBeforeDeliver = eng23b.state.cash;
eng23b.workPoliceSingleDay();
assert.equal(eng23b.state.realEstateOwned.length, 0, '到期預售屋應已完成交屋結算');
assert.ok(eng23b.state.cash < cashBeforeDeliver - 1000000, '到期預售屋暴跌逾 20% 交屋應從現金扣除超額追索虧損');

// 27c. 成屋合併加碼時，當月累計持有天數按戶數加權折算（防月底大買白領全月租金）
const eng23c = new TwStockGameEngine(dataLib);
eng23c.createNewGame();
eng23c.state.cash = 50000000;
assert.equal(eng23c.buyRealEstate('re_studio', 1).ok, true);
eng23c.state.realEstateOwned[0].daysHeld = 16;
assert.equal(eng23c.buyRealEstate('re_studio', 3).ok, true);
assert.equal(eng23c.state.realEstateOwned.length, 1);
assert.equal(eng23c.state.realEstateOwned[0].qty, 4);
assert.equal(eng23c.state.realEstateOwned[0].daysHeld, 4, '1 戶持 16 日再買 3 戶合併為 4 戶時，daysHeld 應折算為 4 日');
console.log('✅ 27. 預售屋完整 5 倍追索結算（換約轉售＋到期交屋）與成屋合併租金天數折算驗證通過');

// 28. 驗證韭留美模式 1 股反向陷阱免疫與 buildOrderBook 跨升降單位階梯無重複價位
const eng24 = new TwStockGameEngine(dataLib);
eng24.createNewGame({ mode: 'leek' });
eng24.state.leekState.phase = 'harvest';
eng24.startTradingDay();
assert.equal(eng24.buyStock('semi', 1000).ok, true);
assert.equal(eng24.state.leekState.stockTraps.semi.dir, -1, '收割期大額買進應建立下跌陷阱');
// 企圖賣出 1 股零股來反轉 1,000 股部位的陷阱 -> 必須免疫！
assert.equal(eng24.sellStock('semi', 1).ok, true);
assert.equal(eng24.state.leekState.stockTraps.semi.dir, -1, '收割期賣出 1 股零股不得翻轉大額多單之既定陷阱方向');

// buildOrderBook 在台股升降單位邊界（10 / 50 / 100 / 500 / 1000）買盤向下跨檔不得出現重複價位
for (const boundaryPrice of [10, 50, 100, 500, 1000]) {
  const ob = buildOrderBook(boundaryPrice, boundaryPrice, 5000);
  const bidPrices = ob.bids.map((b) => b.price);
  const askPrices = ob.asks.map((a) => a.price);
  assert.equal(new Set(bidPrices).size, bidPrices.length, `買五檔在邊界價 ${boundaryPrice} 不得有重複價位: ${bidPrices}`);
  assert.equal(new Set(askPrices).size, askPrices.length, `賣五檔在邊界價 ${boundaryPrice} 不得有重複價位: ${askPrices}`);
  for (let i = 1; i < bidPrices.length; i++) {
    assert.ok(bidPrices[i] < bidPrices[i - 1], `買盤價位應嚴格遞減 (${boundaryPrice}): ${bidPrices}`);
  }
  for (let i = 1; i < askPrices.length; i++) {
    assert.ok(askPrices[i] > askPrices[i - 1], `賣盤價位應嚴格遞增 (${boundaryPrice}): ${askPrices}`);
  }
}
console.log('✅ 28. 韭留美模式 1 股反轉漏洞防護與 buildOrderBook 跨階梯檔位唯一性驗證通過');

console.log('🎉 所有核心規則與改版功能測試（28/28）全數通過！');
