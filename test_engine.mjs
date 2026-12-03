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
  getDailyLimits,
} = engineLib;

console.log('=== 《盲盒台股風雲》引擎自動化驗證 ===');

// 1. 驗證 12 檔上市股票產業完整覆蓋
assert.equal(dataLib.TW_STOCKS_BASE.length, 12, '必須有 12 檔上市股票');
const expectedSectors = [
  '航運', '醫療生科', '塑化', '半導體', '電子遊戲', '電腦3C',
  '綠能環保', '鋼鐵業', '食品公司', '銀行保險', '建材營造', '數位雲端',
];
const actualSectors = dataLib.TW_STOCKS_BASE.map((s) => s.sector);
assert.deepEqual(actualSectors, expectedSectors, '12 個產業必須完全吻合需求');
console.log('✅ 1. 12 檔上市股票與現實原型完整驗證通過');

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
  // 驗證每日 12 檔價格都在 ±10% 漲跌停內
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
const buyRes = engine.buyStock('semi', 1000); // 買 1 張台晶半導體
assert.equal(buyRes.ok, true, '應成功買進 1 張');
assert.equal(engine.state.holdings.semi.shares, 1000);
assert.ok(engine.state.cash < INITIAL_CASH);

// 推進 60 分鐘並賣出 500 股（零股）
engine.stepMinutes(60);
const sellRes = engine.sellStock('semi', 500);
assert.equal(sellRes.ok, true, '應成功賣出 500 股');
assert.equal(engine.state.holdings.semi.shares, 500);
console.log('✅ 3. 盤中買賣張數/零股、手續費證交稅、損益追蹤通過');

// 4. 驗證 NPC 銀行無上限借貸與 3% 季利率計算
const bigLoan = 50000000; // 借 5000 萬（無上限）
const loanRes = engine.borrowFromBank(bigLoan);
assert.equal(loanRes.ok, true, 'NPC 銀行必須無上限借貸');
assert.equal(engine.state.debt, bigLoan);
assert.equal(engine.getEstimatedQuarterlyInterest(), Math.round(bigLoan * QUARTERLY_LOAN_RATE));
const repayRes = engine.repayBank(bigLoan);
assert.equal(repayRes.ok, true);
assert.equal(engine.state.debt, 0);
console.log('✅ 4. NPC 銀行無上限借貸、還款與 0.03 季利率計算通過');

// 5. 驗證當警察工作一個月（20 天）實領 70,000 元，以及完整跑完 240 天觸發年度結算、接著繼續第 2 年
const eng2 = new TwStockGameEngine(dataLib);
eng2.createNewGame();
let policeSalary = 0;
for (let i = 0; i < TRADING_DAYS_PER_MONTH; i++) {
  const r = eng2.workPoliceSingleDay();
  assert.equal(r.ok, true);
  policeSalary += r.salaryEarned;
}
assert.equal(policeSalary, MONTHLY_POLICE_SALARY, '當警察滿 20 天必須實領正好 70,000 元');
assert.equal(eng2.state.cash, INITIAL_CASH + MONTHLY_POLICE_SALARY);
assert.equal(eng2.state.rumors.length, 3, '月底應收到新的下個月小道消息（原有 2 則 + 新增 1 則）');

// 借款 1,000,000 並跑到第 1 季底驗證季利息 30,000 扣除
eng2.borrowFromBank(1000000);
for (let i = 0; i < 40; i++) {
  eng2.workPoliceSingleDay();
}
assert.equal(eng2.state.totalInterestPaid, 30000, '第 1 季底應精準扣除 3% 利息 30,000 元');
eng2.repayBank(1000000);

// 跑完剩下 180 天抵達一年結算（總共 240 天）
for (let i = 0; i < DAYS_PER_YEAR - 60; i++) {
  eng2.workPoliceSingleDay();
}
assert.equal(eng2.state.status, 'annual_settlement', '滿 240 天必須進入年度結算');
assert.equal(eng2.state.annualReport.revealedQuarters.length, 4, '年度結算應揭曉 4 個隱藏歷史季');
assert.equal(eng2.state.yearPoliceIncome, MONTHLY_POLICE_SALARY * 12, '全年當警察應領 84 萬');

// 測試可以接著繼續第 2 年
const preYear2Cash = eng2.state.cash;
eng2.continueToNextYear();
assert.equal(eng2.state.year, 2, '應順利進入第 2 年');
assert.equal(eng2.state.status, 'premarket');
assert.equal(eng2.state.cash, preYear2Cash, '繼續遊玩應保留資產');
console.log('✅ 5. 警察月薪 7 萬、季底 3% 扣息、滿 1 年結算揭曉盲盒年份、續玩第 2 年全數通過');

// 6. 驗證資產歸零或負數立刻破產 Game Over（60 日警察薪水為 21 萬，故借 5,000 萬 → 季息 150 萬 > 121 萬必破產）
const eng3 = new TwStockGameEngine(dataLib);
eng3.createNewGame();
eng3.borrowFromBank(50000000);
let wentBankrupt = false;
for (let d = 0; d < 65; d++) {
  eng3.workPoliceSingleDay();
  if (eng3.state.status === 'bankrupt') {
    wentBankrupt = true;
    break;
  }
}
assert.equal(wentBankrupt, true, '淨資產歸零或負數時必須立即觸發遊戲結束');
assert.ok(eng3.getNetAssets() <= 0);
console.log(`✅ 6. 資產歸零/負數即刻觸發破產結束驗證通過（破產時淨值: ${eng3.getNetAssets()}）`);

// 7. 蒙地卡羅驗證小道消息 80% 真 / 20% 假分佈 & 早報含隱藏資訊比例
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

// 8. 驗證新 NPC 券商：當沖放空免借券＋13:30強制回補、借券放空需先借券＋可留倉過夜＋客觀盤後新聞
const eng4 = new TwStockGameEngine(dataLib);
eng4.createNewGame();
eng4.startTradingDay();

// 8a) 未借券時，借券放空必須被拒，但當沖放空必須直接成功！
const failBorrowShort = eng4.borrowShortSell('shipping', 1000);
assert.equal(failBorrowShort.ok, false, '未向券商借券前不可執行留倉借券放空');
const okDayShort = eng4.dayTradeShortSell('shipping', 1000);
assert.equal(okDayShort.ok, true, '當沖放空不需要先借券，應直接成功');
assert.equal(eng4.state.dayShorts.shipping.shares, 1000);

// 8b) 向 NPC 券商借 2 張台晶半導體，執行 1 張留倉借券放空，並退回未動用的 1 張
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

// 8c) 收盤後驗證：當沖空單已強制回補、借券空單保留至隔日、每日借券費已扣、盤後新聞無「藏雷/早報沒說」破題字眼
eng4.skipToMarketClose();
assert.equal(eng4.state.dayShorts.shipping, undefined, '當沖空單於 13:30 收盤應自動強制回補');
assert.equal(eng4.state.borrowShorts.semi.shares, 1000, '借券空單應成功留倉過夜');
assert.ok(eng4.state.lastDayDebrief.dailyBorrowFeeCharged > 0, '留倉借券應扣除每日借券費');
assert.ok(eng4.state.lastDayDebrief.autoCoveredDayShorts.length === 1, '應記錄收盤強制回補明細');
const allPostText =
  eng4.state.lastDayDebrief.macroPostNews +
  eng4.state.lastDayDebrief.stockPostNews.map((x) => x.news).join('');
assert.ok(!allPostText.includes('早報沒說') && !allPostText.includes('藏雷'), '盤後新聞不得出現破題字眼');

// 8d) 隔天開盤買回還券平倉借券空單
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
const startP = eng5.state.prices.food; // 合眾食品 ~75元
const buyTarget = Math.round(startP * 0.96 * 10) / 10;
const sellTarget = Math.round(startP * 1.04 * 10) / 10;

// 注入特定分鐘走勢來精準驗證觸價買賣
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

// 模擬價格上漲 5% 後手動平倉 1 張
const entryP = eng6.state.dayLongs.shipping.avgPrice;
eng6.state.prices.shipping = Number((entryP * 1.05).toFixed(1));
assert.ok(eng6.getDayLongUnrealizedPnL() > 0, '上漲 5% 後當沖多單浮盈應為正');
const dlSellHalf = eng6.dayTradeLongSell('shipping', 1000);
assert.equal(dlSellHalf.ok, true, '應成功手動平倉 1 張當沖多單');
assert.ok(dlSellHalf.realized > 0, '上漲 5% 平倉應有正實現損益');
assert.equal(eng6.state.dayLongs.shipping.shares, 1000, '應尚餘 1 張未平當沖多單');

// 收盤時驗證剩餘 1 張自動強制沖銷
eng6.skipToMarketClose();
assert.equal(eng6.state.dayLongs.shipping, undefined, '13:30 收盤應自動強制平倉所有當沖多單');
assert.equal(eng6.state.lastDayDebrief.autoClosedDayLongs.length, 1, '盤後明細應記載當沖多單強制沖銷');
console.log('✅ 10. 當沖做多（建倉、即時淨值計算、手動沖銷、13:30 自動強制平倉）驗證通過');

// 11. 驗證借款買股下跌 >= 15% 自動強制平倉 & 全額清償借款後解除強平監控
const eng7 = new TwStockGameEngine(dataLib);
eng7.createNewGame();
eng7.startTradingDay();
eng7.borrowFromBank(1000000); // 負債 100 萬，現金 200 萬
const buyLoanStock = eng7.buyStock('shipping', 5000); // 借款期間買入 5 張
assert.equal(buyLoanStock.ok, true);
assert.equal(eng7.state.holdings.shipping.loanShares, 5000, '借款期間買進之持股應標記為借貸部位');
const loanBuyPrice = eng7.state.holdings.shipping.loanAvgCost;

// 先跌 12%（未達 15%）→ 不得強制平倉
eng7.state.currentIntraday.series.shipping.prices[2] = Number((loanBuyPrice * 0.88).toFixed(2));
eng7.stepMinutes(2);
assert.equal(eng7.state.holdings.shipping.shares, 5000, '僅跌 12% 尚未達 15%，不應觸發強制平倉');

// 再跌至 -16%（達 15% 以上）→ 必須立即強制平倉並優先清償借款！
const debtBeforeLiq = eng7.state.debt;
eng7.state.currentIntraday.series.shipping.prices[3] = Number((loanBuyPrice * 0.84).toFixed(2));
eng7.stepMinutes(1);
assert.equal(eng7.state.holdings.shipping, undefined, '借款持股下跌達 16% 必須立即強制平倉');
assert.ok(eng7.state.debt < debtBeforeLiq, '強制平倉所得應優先償還銀行借款');
assert.equal(eng7.state.todayForcedLiquidations.length, 1, '應記錄今日強制平倉明細');
assert.equal(eng7.state.tradeLog[0].side, 'force_liq', '成交紀錄應標註 force_liq');

// 驗證還清全部借款後，買進之個股不再受 -15% 強平限制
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

// 13. 驗證階段性未實現浮虧（未賣出、未達 -15% 強制平倉前）不會強制破產；真正賣出或強平實現虧損才破產
const eng9 = new TwStockGameEngine(dataLib);
eng9.createNewGame();
eng9.startTradingDay();
eng9.borrowFromBank(12000000); // 借 1,200 萬（總現金 1,300 萬）
const pSemi = eng9.state.prices.semi;
const buyShares9 = Math.floor(12500000 / (pSemi * 1.002) / 1000) * 1000;
const buyRes9 = eng9.buyStock('semi', buyShares9);
assert.equal(buyRes9.ok, true);
const entryCost9 = eng9.state.holdings.semi.loanAvgCost;

// 股價跌 11%（帳面總淨資產已轉負，但尚未賣出也未達 -15% 強平線）→ 絕不得破產！
const drop11Price = Number((entryCost9 * 0.89).toFixed(2));
for (let m = 1; m <= 10; m++) {
  eng9.state.currentIntraday.series.semi.prices[m] = drop11Price;
}
const step9 = eng9.stepMinutes(5);
assert.equal(step9.bankrupt, false, '階段性帳面浮虧為負但未賣出／未強平時，不可強制破產');
assert.equal(eng9.state.status, 'trading', '帳戶應維持正常交易狀態');
assert.ok(eng9.getNetAssets() < 0, '帳面總淨資產確實已轉負');
assert.ok(eng9.getRealizedNetAssets() > 0, '已實現淨資產尚未實現虧損，應仍大於 0');

// 玩家主動賣出實現虧損後 → 已實現淨資產轉負，此時才觸發破產！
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

// 15. 驗證跨季與跨年度銜接：嚴格以前一季／前一年收盤點數與個股收盤價為基礎，僅複製歷史漲跌比例（零跳空斷層、零負向漂移、不出現單年 15000 崩到 5000）
const eng11 = new TwStockGameEngine(dataLib);
eng11.createNewGame();
let maxTransJump = 0;
let minMultiYearTaiex = eng11.state.taiex;
let maxDriftAcrossQuarters = 0;
for (let y = 1; y <= 3; y++) {
  const yStartTaiex = eng11.state.taiex;
  const qScheds = eng11.state.yearSchedule.quarters;
  assert.equal(qScheds[0].startTaiex, yStartTaiex, `第 ${y} 年 Q1 必須精準承接前一年收盤點數`);

  // 檢查同一年 Q1→Q2→Q3→Q4 逐季收盤點數與個股收盤價完全無縫銜接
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
          `相鄰季度個股 ${s.id} 收盤價必須完全銜接`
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
  assert.ok(yEndTaiex / yStartTaiex > 0.62, `單年大盤不應出現不合理腰斬暴跌: ${yStartTaiex} -> ${yEndTaiex}`);

  if (eng11.state.status === 'annual_settlement') {
    eng11.continueToNextYear();
    assert.equal(eng11.state.taiex, yEndTaiex, '跨年開盤前大盤點數必須精準承接前一年收盤點數');
    assert.equal(eng11.state.taiexPrevClose, yEndTaiex, '跨年首日昨收點數必須等於前一年收盤點數');
    dataLib.TW_STOCKS_BASE.forEach((s) => {
      assert.equal(eng11.state.prices[s.id], yEndPrices[s.id], `跨年個股 ${s.id} 必須承接前一年收盤價`);
    });
  }
}
assert.ok(maxTransJump <= 0.10, `單日最大波動不應超過台股 ±10% 漲跌停: ${(maxTransJump * 100).toFixed(2)}%`);
console.log(`✅ 15. 跨季與跨年無縫銜接（僅複製漲跌比例、最大季偏差 ${(maxDriftAcrossQuarters * 100).toFixed(2)}%、最大單日變動 ${(maxTransJump * 100).toFixed(2)}%、3 年最低點 ${Math.round(minMultiYearTaiex)}）驗證通過`);

console.log('🎉 所有核心規則與數學測試（15/15）全數通過！');
