// ============================================================================
// 《少年股神》核心資料庫：12 檔上市代表股＋ETF／黃金／美債、房地產、歷史季走勢、早報與小道消息模板
// ============================================================================

const TW_STOCKS_BASE = [
  {
    id: 'shipping',
    code: '2608',
    name: '長盛海運',
    sector: '航運',
    prototype: '長榮海運 (2603)',
    prototypeDesc: '全球貨櫃航運龍頭原型，運價與地緣政治高度連動，當沖與隔日沖主力最愛',
    basePrice: 118.0,
    weight: 0.06,
    beta: 1.25,
    baseVol: 0.032,
    dayTradeAffinity: 0.92, // 極容易吸引隔日沖
  },
  {
    id: 'biotech',
    code: '6448',
    name: '華耀生科',
    sector: '醫療生科',
    prototype: '藥華藥 (6446)',
    prototypeDesc: '新藥研發與生醫指標原型，對 FDA 審查、解盲與防疫題材極為敏感',
    basePrice: 312.0,
    weight: 0.05,
    beta: 0.72,
    baseVol: 0.034,
    dayTradeAffinity: 0.75,
  },
  {
    id: 'plastics',
    code: '1308',
    name: '台寶塑化',
    sector: '塑化',
    prototype: '台塑 (1301)',
    prototypeDesc: '老牌石化權值原型，與國際油價及中國石化產能週期高度相關',
    basePrice: 76.5,
    weight: 0.07,
    beta: 0.85,
    baseVol: 0.017,
    dayTradeAffinity: 0.25,
  },
  {
    id: 'semi',
    code: '2338',
    name: '台晶半導體',
    sector: '半導體',
    prototype: '台積電 (2330)',
    prototypeDesc: '護國神山晶圓代工龍頭原型，權重最高，外資動向直接左右台股大盤',
    basePrice: 598.0,
    weight: 0.30,
    beta: 1.18,
    baseVol: 0.020,
    dayTradeAffinity: 0.30,
  },
  {
    id: 'gaming',
    code: '3298',
    name: '大象互娛',
    sector: '電子遊戲',
    prototype: '鈊象 (3293)',
    prototypeDesc: '高毛利遊戲授權股王原型，宅經濟與歐美線上博弈授權推升獲利',
    basePrice: 465.0,
    weight: 0.05,
    beta: 0.82,
    baseVol: 0.026,
    dayTradeAffinity: 0.65,
  },
  {
    id: 'pc3c',
    code: '2388',
    name: '廣華電腦',
    sector: '電腦3C',
    prototype: '廣達 (2382)',
    prototypeDesc: '筆電與雲端 AI 伺服器代工大廠原型，受消費電子與 AI 資本支出驅動',
    basePrice: 162.0,
    weight: 0.10,
    beta: 1.15,
    baseVol: 0.025,
    dayTradeAffinity: 0.72,
  },
  {
    id: 'green',
    code: '6868',
    name: '雲杉綠能',
    sector: '綠能環保',
    prototype: '雲豹能源 (6869)',
    prototypeDesc: '再生能源、光電與儲能政策概念原型，籌碼集中、題材點火常有急拉急殺',
    basePrice: 108.0,
    weight: 0.04,
    beta: 0.90,
    baseVol: 0.035,
    dayTradeAffinity: 0.88,
  },
  {
    id: 'steel',
    code: '2008',
    name: '中興鋼鐵',
    sector: '鋼鐵業',
    prototype: '中鋼 (2002)',
    prototypeDesc: '百萬股東基建原物料龍頭原型，受全球鋼市報價與中國內需景氣牽動',
    basePrice: 28.4,
    weight: 0.05,
    beta: 0.80,
    baseVol: 0.018,
    dayTradeAffinity: 0.35,
  },
  {
    id: 'food',
    code: '1218',
    name: '合眾食品',
    sector: '食品公司',
    prototype: '統一 (1216)',
    prototypeDesc: '民生消費與超商通路龍頭原型，股性穩健，大盤重挫時常成防禦避風港',
    basePrice: 71.8,
    weight: 0.06,
    beta: 0.45,
    baseVol: 0.012,
    dayTradeAffinity: 0.15,
  },
  {
    id: 'finance',
    code: '2888',
    name: '富泰金控',
    sector: '銀行保險',
    prototype: '富邦金 (2881)',
    prototypeDesc: '壽險與銀行獲利王原型，利率循環、匯兌與資本市場多空影響顯著',
    basePrice: 67.5,
    weight: 0.12,
    beta: 0.96,
    baseVol: 0.016,
    dayTradeAffinity: 0.22,
  },
  {
    id: 'construction',
    code: '2548',
    name: '興旺建設',
    sector: '建材營造',
    prototype: '興富發 (2542)',
    prototypeDesc: '大型推案建商原型，高度敏感於房市熱度、建案交屋潮與央行信用管制',
    basePrice: 46.2,
    weight: 0.05,
    beta: 0.85,
    baseVol: 0.023,
    dayTradeAffinity: 0.55,
  },
  {
    id: 'cloud',
    code: '8458',
    name: '摩方雲端',
    sector: '數位雲端',
    prototype: '富邦媒 momo (8454)',
    prototypeDesc: '電商平台與數位雲端龍頭原型，疫情紅利期暴衝、疫後競爭加劇考驗成長',
    basePrice: 398.0,
    weight: 0.05,
    beta: 0.92,
    baseVol: 0.027,
    dayTradeAffinity: 0.52,
  },
  // ---- 新增多元配置標的：指數型 ETF、黃金、美債（weight: 0，不扭曲加權指數，並套用真實對應交易稅） ----
  {
    id: 'etf_tw',
    code: '0058',
    name: '寶島權值ETF',
    sector: '指數ETF',
    assetType: 'etf',
    sellTaxRate: 0.001,
    dayTradeTaxRate: 0.001,
    basePrice: 148.0,
    weight: 0,
    beta: 1.00,
    baseVol: 0.008,
    dayTradeAffinity: 0.08,
  },
  {
    id: 'gold',
    code: 'AU99',
    name: '國際黃金現貨',
    sector: '黃金',
    assetType: 'gold',
    sellTaxRate: 0.001,
    dayTradeTaxRate: 0.001,
    basePrice: 245.0,
    weight: 0,
    beta: -0.25,
    baseVol: 0.014,
    dayTradeAffinity: 0.12,
  },
  {
    id: 'ustbond',
    code: 'US20',
    name: '美國20年公債',
    sector: '美債',
    assetType: 'bond',
    sellTaxRate: 0.0,
    dayTradeTaxRate: 0.0,
    basePrice: 32.5,
    weight: 0,
    beta: -0.32,
    baseVol: 0.013,
    dayTradeAffinity: 0.06,
  },
];

// 27 個真實台股歷史季走勢資料庫（15 多頭／穩健 vs 12 空頭／修正／震盪；遊戲中隨機打亂抽取）
// 嚴格以前一季／前一年收盤點數為基準，僅複製各歷史季度的「漲跌比例」與族群強弱結構，絕不直接套用歷史絕對點數
// monthlyMarket: 三個月各自的大盤報酬率近似值（組合起來 ≈ targetQuarterReturn）
// stockAlpha: 個股相對於大盤 beta 調整後的超額報酬（反映真實年份該代表公司表現）
const HISTORICAL_QUARTERS = [
  {
    id: '2002_Q3',
    year: 2002,
    quarterLabel: '2002 Q3',
    eraTitle: '美股會計風暴與科技股二度探底',
    summary: '國際企業財報醜聞連環引爆，科技庫存去化緩慢，電子與金融同步承壓，大盤單季重挫逾一成八。',
    monthlyMarket: [-0.040, -0.034, -0.120],
    volatility: 1.36,
    regime: 'bear',
    stockAlpha: {
      shipping: -0.06, biotech: 0.08, plastics: -0.04, semi: -0.10,
      gaming: 0.06, pc3c: -0.11, green: -0.05, steel: -0.06,
      food: 0.14, finance: -0.09, construction: -0.10, cloud: -0.02,
    },
    macroTone: '國際財報信任危機擴散，外資保守減碼電子權值股',
  },
  {
    id: '2004_Q2',
    year: 2004,
    quarterLabel: '2004 Q2',
    eraTitle: '總經緊縮預期與區域變數急殺季',
    summary: '亞洲宏觀調控與油價走揚衝擊市場信心，原物料與營建族群大幅回吐，台股連三個月走弱。',
    monthlyMarket: [-0.062, -0.023, -0.023],
    volatility: 1.24,
    regime: 'bear',
    stockAlpha: {
      shipping: -0.10, biotech: 0.04, plastics: -0.12, semi: -0.04,
      gaming: 0.05, pc3c: -0.06, green: -0.03, steel: -0.14,
      food: 0.10, finance: -0.05, construction: -0.13, cloud: 0.03,
    },
    macroTone: '區域緊縮與原物料成本變數升溫，市場追價力道明顯縮手',
  },
  {
    id: '2008_Q2',
    year: 2008,
    quarterLabel: '2008 Q2',
    eraTitle: '高油價通膨與高檔反轉急跌季',
    summary: '國際油價飆升引發停滯性通膨憂慮，高檔利多出盡後 6 月賣壓傾巢而出，全市場明顯修正。',
    monthlyMarket: [0.041, -0.034, -0.127],
    volatility: 1.34,
    regime: 'bear',
    stockAlpha: {
      shipping: -0.12, biotech: 0.07, plastics: -0.09, semi: -0.05,
      gaming: 0.08, pc3c: -0.08, green: 0.02, steel: -0.10,
      food: 0.12, finance: -0.11, construction: -0.15, cloud: 0.04,
    },
    macroTone: '原物料通膨壓縮企業毛利，法人於高檔轉趨保守調節',
  },
  {
    id: '2008_Q3',
    year: 2008,
    quarterLabel: '2008 Q3',
    eraTitle: '雷曼風暴與次貸海嘯前夕',
    summary: '美國金融機構連環爆雷，外資瘋狂提款新興市場，台股單季重挫逾兩成，金融與傳產全面承壓。',
    monthlyMarket: [-0.072, -0.015, -0.172],
    volatility: 1.45,
    regime: 'crash',
    stockAlpha: {
      shipping: -0.14, biotech: 0.06, plastics: -0.10, semi: -0.04,
      gaming: 0.10, pc3c: -0.06, green: -0.08, steel: -0.12,
      food: 0.16, finance: -0.16, construction: -0.18, cloud: 0.04,
    },
    macroTone: '全球信貸市場緊縮訊號浮現，外資匯出壓力倍增',
  },
  {
    id: '2008_Q4',
    year: 2008,
    quarterLabel: '2008 Q4',
    eraTitle: '金融海嘯恐慌谷底與無薪假寒冬',
    summary: '10 月全球股災急殺、11 月續創波段低點，12 月在各國降息救市下浮現止跌訊號。',
    monthlyMarket: [-0.148, -0.085, 0.032],
    volatility: 1.55,
    regime: 'crash',
    stockAlpha: {
      shipping: -0.18, biotech: 0.12, plastics: -0.08, semi: -0.05,
      gaming: 0.14, pc3c: -0.07, green: -0.10, steel: -0.14,
      food: 0.18, finance: -0.15, construction: -0.12, cloud: 0.05,
    },
    macroTone: '出口訂單急凍，市場屏息等待各國央行降息與紓困措施',
  },
  {
    id: '2009_Q2',
    year: 2009,
    quarterLabel: '2009 Q2',
    eraTitle: '海嘯後強力 V 轉與資金回補狂潮',
    summary: '全球寬鬆資金與兩岸題材引爆強勁反彈，電子、營建、金融與原物料全面大漲。',
    monthlyMarket: [0.142, 0.138, -0.064],
    volatility: 1.30,
    regime: 'strong_bull',
    stockAlpha: {
      shipping: 0.10, biotech: 0.04, plastics: 0.12, semi: 0.08,
      gaming: 0.06, pc3c: 0.14, green: 0.05, steel: 0.11,
      food: -0.06, finance: 0.12, construction: 0.22, cloud: 0.08,
    },
    macroTone: '資金熱浪重返亞洲市場，景氣落底回升預期升溫',
  },
  {
    id: '2010_Q4',
    year: 2010,
    quarterLabel: '2010 Q4',
    eraTitle: 'QE2 資金行情與塑化筆電旺季',
    summary: '美國第二輪量化寬鬆點燃熱錢行情，塑化、鋼鐵與電腦代工同步走揚，年底強勢收高。',
    monthlyMarket: [0.006, 0.010, 0.072],
    volatility: 0.86,
    regime: 'bull',
    stockAlpha: {
      shipping: 0.06, biotech: 0.02, plastics: 0.14, semi: 0.05,
      gaming: 0.03, pc3c: 0.09, green: 0.04, steel: 0.08,
      food: 0.04, finance: 0.08, construction: 0.06, cloud: 0.05,
    },
    macroTone: '全球資金寬鬆帶動新興亞股吸金，傳產與科技年底作帳氣氛熱絡',
  },
  {
    id: '2011_Q3',
    year: 2011,
    quarterLabel: '2011 Q3',
    eraTitle: '歐債危機與美債信評遭降',
    summary: '標普調降美國主權信評疊加希臘債務風暴，8 月台股重摔逾一成，電子權值慘遭提款。',
    monthlyMarket: [-0.012, -0.104, -0.056],
    volatility: 1.32,
    regime: 'bear',
    stockAlpha: {
      shipping: -0.10, biotech: 0.05, plastics: -0.07, semi: -0.06,
      gaming: 0.02, pc3c: -0.10, green: -0.08, steel: -0.09,
      food: 0.14, finance: -0.08, construction: -0.06, cloud: 0.04,
    },
    macroTone: '歐美主權債務陰霾籠罩，避險資金轉往內需防禦型標的',
  },
  {
    id: '2012_Q1',
    year: 2012,
    quarterLabel: '2012 Q1',
    eraTitle: '歐債緩和與外資大舉回補反彈',
    summary: '歐洲央行釋出長期流動性緩解歐債恐慌，開春外資連月回補，電子與金融展開強勁反彈。',
    monthlyMarket: [0.063, 0.080, -0.023],
    volatility: 0.98,
    regime: 'bull',
    stockAlpha: {
      shipping: 0.05, biotech: 0.08, plastics: 0.04, semi: 0.09,
      gaming: 0.06, pc3c: 0.11, green: 0.03, steel: 0.04,
      food: 0.02, finance: 0.09, construction: 0.07, cloud: 0.06,
    },
    macroTone: '系統性風險降溫，外資回補超跌大型權值股意願轉強',
  },
  {
    id: '2013_Q4',
    year: 2013,
    quarterLabel: '2013 Q4',
    eraTitle: '電子旺季與金融穩步墊高行情',
    summary: '美股屢創新高帶動出口回溫，半導體、金融與食品民生股穩健上攻，盤勢震盪偏多。',
    monthlyMarket: [0.034, -0.005, 0.024],
    volatility: 0.74,
    regime: 'mild_bull',
    stockAlpha: {
      shipping: 0.02, biotech: 0.06, plastics: 0.03, semi: 0.07,
      gaming: 0.05, pc3c: 0.04, green: 0.04, steel: 0.02,
      food: 0.06, finance: 0.08, construction: 0.03, cloud: 0.05,
    },
    macroTone: '外銷訂單穩步回升，內外資聚焦高獲利權值與金融題材',
  },
  {
    id: '2014_Q2',
    year: 2014,
    quarterLabel: '2014 Q2',
    eraTitle: '大螢幕換機潮與半導體領漲季',
    summary: '智慧型手機換機潮與先進製程拉貨點火，大盤連續三個月收紅，電子權值表現亮眼。',
    monthlyMarket: [0.025, 0.032, 0.035],
    volatility: 0.76,
    regime: 'bull',
    stockAlpha: {
      shipping: 0.03, biotech: 0.10, plastics: 0.02, semi: 0.11,
      gaming: 0.07, pc3c: 0.08, green: 0.05, steel: 0.01,
      food: 0.03, finance: 0.06, construction: 0.02, cloud: 0.08,
    },
    macroTone: '消費性電子新品備貨啟動，外資連月買超推升指數穩步走高',
  },
  {
    id: '2015_Q3',
    year: 2015,
    quarterLabel: '2015 Q3',
    eraTitle: '中國股災與 811 匯改衝擊',
    summary: '陸股泡沫破裂疊加人民幣急貶，台股自高檔急殺逾一成，原物料與傳產首當其衝。',
    monthlyMarket: [-0.070, -0.058, 0.008],
    volatility: 1.25,
    regime: 'bear',
    stockAlpha: {
      shipping: -0.08, biotech: 0.08, plastics: -0.11, semi: -0.03,
      gaming: 0.09, pc3c: -0.07, green: 0.04, steel: -0.12,
      food: 0.08, finance: -0.06, construction: -0.08, cloud: 0.06,
    },
    macroTone: '亞幣競貶壓力浮現，中概與原物料族群基本面雜音四起',
  },
  {
    id: '2016_Q3',
    year: 2016,
    quarterLabel: '2016 Q3',
    eraTitle: '英國脫歐後熱錢回流與半導體穩漲',
    summary: '英國脫歐恐慌迅速鈍化，外資熱錢大舉流入高殖利率台股，半導體與塑化穩健走揚。',
    monthlyMarket: [0.037, 0.009, 0.011],
    volatility: 0.78,
    regime: 'mild_bull',
    stockAlpha: {
      shipping: -0.02, biotech: -0.03, plastics: 0.06, semi: 0.09,
      gaming: 0.05, pc3c: 0.05, green: 0.03, steel: 0.04,
      food: 0.04, finance: 0.04, construction: 0.02, cloud: 0.04,
    },
    macroTone: '全球低利環境突顯台股高殖利率優勢，外資穩步加碼權值龍頭',
  },
  {
    id: '2017_Q1',
    year: 2017,
    quarterLabel: '2017 Q1',
    eraTitle: '外資穩步回補的溫和慢牛行情',
    summary: '外資穩步回補，蘋果新機與半導體景氣穩健升溫，大盤步步為營穩健墊高。',
    monthlyMarket: [0.022, 0.031, 0.008],
    volatility: 0.72,
    regime: 'mild_bull',
    stockAlpha: {
      shipping: 0.01, biotech: -0.04, plastics: 0.03, semi: 0.06,
      gaming: 0.04, pc3c: 0.04, green: 0.02, steel: 0.03,
      food: 0.02, finance: 0.05, construction: 0.01, cloud: 0.03,
    },
    macroTone: '外資現貨買超穩健，權值電子與金融穩步墊高指數',
  },
  {
    id: '2018_Q4',
    year: 2018,
    quarterLabel: '2018 Q4',
    eraTitle: '中美貿易戰關稅升級與 10 月股災',
    summary: '美中關稅戰火全面升級、聯準會持續縮表，10 月台股重挫逾一成，電子供應鏈大幅修正。',
    monthlyMarket: [-0.109, 0.009, -0.014],
    volatility: 1.22,
    regime: 'bear',
    stockAlpha: {
      shipping: -0.06, biotech: -0.03, plastics: -0.09, semi: -0.05,
      gaming: 0.08, pc3c: -0.08, green: 0.06, steel: -0.06,
      food: 0.11, finance: 0.02, construction: 0.04, cloud: 0.05,
    },
    macroTone: '跨國關稅壁壘升高，科技供應鏈移轉與庫存調整壓力增溫',
  },
  {
    id: '2019_Q1',
    year: 2019,
    quarterLabel: '2019 Q1',
    eraTitle: '聯準會轉鴿與中美談判緩和反彈',
    summary: '聯準會釋出暫緩升息訊號，市場揮別貿易戰急殺陰霾，電子、綠能與遊戲族群全面走強。',
    monthlyMarket: [0.021, 0.046, 0.024],
    volatility: 0.84,
    regime: 'bull',
    stockAlpha: {
      shipping: 0.03, biotech: 0.05, plastics: 0.02, semi: 0.08,
      gaming: 0.11, pc3c: 0.07, green: 0.08, steel: 0.02,
      food: 0.04, finance: 0.05, construction: 0.05, cloud: 0.07,
    },
    macroTone: '貨幣緊縮壓力解除，成長型科技與中小型題材股人氣回籠',
  },
  {
    id: '2019_Q4',
    year: 2019,
    quarterLabel: '2019 Q4',
    eraTitle: '5G 商轉與去美化轉單行情',
    summary: '美中貿易談判緩和疊加 5G 基地台與先進製程轉單紅利，台股單季大漲逾一成創波段新高。',
    monthlyMarket: [0.049, 0.011, 0.044],
    volatility: 0.85,
    regime: 'bull',
    stockAlpha: {
      shipping: -0.02, biotech: 0.02, plastics: -0.05, semi: 0.12,
      gaming: 0.10, pc3c: 0.07, green: 0.06, steel: -0.04,
      food: 0.01, finance: 0.03, construction: 0.02, cloud: 0.08,
    },
    macroTone: '先進製程產能滿載，5G 基礎建設與電子旺季拉貨動能暢旺',
  },
  {
    id: '2020_Q1',
    year: 2020,
    quarterLabel: '2020 Q1',
    eraTitle: '新冠疫情爆發與 3 月全球流動性閃崩',
    summary: '疫情席捲全球引發美股四度熔斷，台股 3 月急挫 14%，但生技防疫、電商與宅經濟遊戲逆勢突圍！',
    monthlyMarket: [-0.042, -0.018, -0.140],
    volatility: 1.50,
    regime: 'crash',
    stockAlpha: {
      shipping: -0.14, biotech: 0.28, plastics: -0.12, semi: 0.02,
      gaming: 0.22, pc3c: 0.04, green: -0.04, steel: -0.10,
      food: 0.10, finance: -0.10, construction: -0.10, cloud: 0.26,
    },
    macroTone: '突發公衛事件衝擊全球人流與供應鏈，宅經濟與防疫需求驟增',
  },
  {
    id: '2020_Q2',
    year: 2020,
    quarterLabel: '2020 Q2',
    eraTitle: '聯準會無限 QE 與宅經濟防疫狂潮',
    summary: '央行零利率大放水點燃暴力反彈，居家辦公、電商雲端、遊戲與生技股輪番噴出！',
    monthlyMarket: [0.132, -0.004, 0.062],
    volatility: 1.18,
    regime: 'strong_bull',
    stockAlpha: {
      shipping: 0.02, biotech: 0.34, plastics: -0.04, semi: 0.08,
      gaming: 0.24, pc3c: 0.16, green: 0.10, steel: -0.06,
      food: -0.02, finance: -0.05, construction: -0.02, cloud: 0.30,
    },
    macroTone: '全球央行寬鬆活水湧入，遠距辦公與數位消費需求遠超預期',
  },
  {
    id: '2020_Q4',
    year: 2020,
    quarterLabel: '2020 Q4',
    eraTitle: '缺櫃缺晶片！航海王啟航與多頭狂奔',
    summary: '全球塞港引爆貨櫃運價飆漲，加上車用與先進晶片大缺貨，航運、鋼鐵與半導體同步大爆發！',
    monthlyMarket: [0.002, 0.094, 0.074],
    volatility: 1.10,
    regime: 'strong_bull',
    stockAlpha: {
      shipping: 0.52, biotech: -0.08, plastics: 0.08, semi: 0.12,
      gaming: 0.04, pc3c: 0.10, green: 0.12, steel: 0.24,
      food: -0.05, finance: 0.02, construction: 0.04, cloud: 0.16,
    },
    macroTone: '歐美補庫存需求爆棚，港口壅塞與半導體產能吃緊同步發酵',
  },
  {
    id: '2021_Q2',
    year: 2021,
    quarterLabel: '2021 Q2',
    eraTitle: '航海王與鋼鐵人傳奇（含 5 月急殺 V 轉）',
    summary: '本土疫情衝擊 5 月一度重摔，但隨後貨櫃與鋼鐵族群瘋狂飆漲、市場當沖沸騰，締造波段傳奇！',
    monthlyMarket: [0.069, -0.028, 0.040],
    volatility: 1.48,
    regime: 'sector_mania',
    stockAlpha: {
      shipping: 0.88, biotech: 0.06, plastics: 0.04, semi: -0.04,
      gaming: 0.04, pc3c: -0.02, green: 0.05, steel: 0.36,
      food: -0.02, finance: 0.08, construction: 0.02, cloud: 0.22,
    },
    macroTone: '海運運價連週創史高，當沖熱度沸騰，傳產與電子資金劇烈輪動',
  },
  {
    id: '2022_Q2',
    year: 2022,
    quarterLabel: '2022 Q2',
    eraTitle: '美國暴力升息與科技股主跌段',
    summary: '通膨失控迫使聯準會大幅升息，外資瘋狂提款半導體與高估值雲端股，台股單季大跌逾 16%。',
    monthlyMarket: [-0.062, 0.013, -0.118],
    volatility: 1.30,
    regime: 'bear',
    stockAlpha: {
      shipping: -0.14, biotech: 0.14, plastics: -0.06, semi: -0.08,
      gaming: 0.02, pc3c: -0.08, green: 0.06, steel: -0.12,
      food: 0.12, finance: -0.04, construction: -0.06, cloud: -0.22,
    },
    macroTone: '歐美通膨數據居高不下，緊縮貨幣政策壓抑科技股估值',
  },
  {
    id: '2022_Q3',
    year: 2022,
    quarterLabel: '2022 Q3',
    eraTitle: '國安基金進場護盤仍不敵升息逆風',
    summary: '7~8 月短線反彈後，9 月鷹派升息再掀賣壓，航運運價反轉急跌，電子庫存調整持續。',
    monthlyMarket: [0.012, 0.006, -0.111],
    volatility: 1.24,
    regime: 'bear',
    stockAlpha: {
      shipping: -0.22, biotech: 0.16, plastics: -0.08, semi: -0.05,
      gaming: 0.05, pc3c: -0.04, green: 0.10, steel: -0.08,
      food: 0.08, finance: -0.06, construction: -0.08, cloud: -0.14,
    },
    macroTone: '電子業面臨去庫存陣痛，資金尋求政策與生技題材短打',
  },
  {
    id: '2023_Q2',
    year: 2023,
    quarterLabel: '2023 Q2',
    eraTitle: 'AI 伺服器元年引爆電腦 3C 狂飆',
    summary: '生成式 AI 狂潮席捲全球，伺服器代工大廠股價倍數翻揚，綠能與遊戲同步走強，傳產鋼鐵塑化卻陷低迷。',
    monthlyMarket: [-0.018, 0.064, 0.020],
    volatility: 1.05,
    regime: 'sector_mania',
    stockAlpha: {
      shipping: -0.10, biotech: -0.04, plastics: -0.10, semi: 0.06,
      gaming: 0.18, pc3c: 0.56, green: 0.24, steel: -0.10,
      food: 0.02, finance: 0.02, construction: 0.04, cloud: -0.06,
    },
    macroTone: 'AI 算力軍備競賽開打，科技硬體供應鏈與能源題材炙手可熱',
  },
  {
    id: '2023_Q4',
    year: 2023,
    quarterLabel: '2023 Q4',
    eraTitle: '美債殖利率見頂與年底強勁作帳行情',
    summary: '通膨降溫點燃降息預期，外資 11 月單月大舉回補台股，半導體、電腦 3C 與金融攜手反攻。',
    monthlyMarket: [-0.022, 0.090, 0.028],
    volatility: 0.96,
    regime: 'bull',
    stockAlpha: {
      shipping: 0.06, biotech: 0.02, plastics: -0.06, semi: 0.10,
      gaming: 0.09, pc3c: 0.12, green: 0.06, steel: -0.02,
      food: 0.01, finance: 0.07, construction: 0.08, cloud: -0.02,
    },
    macroTone: '美元指數回落帶動外資歸隊，集團與投信年底作帳動能轉強',
  },
  {
    id: '2024_Q2',
    year: 2024,
    quarterLabel: '2024 Q2',
    eraTitle: 'AI 權值攻頂、金融創高與房市多頭',
    summary: '先進製程與 AI 晶片需求暴衝帶動大盤強攻波段新高，營建與金控同步走強，但塑化與鋼鐵受過剩產能壓抑走弱。',
    monthlyMarket: [0.005, 0.038, 0.088],
    volatility: 1.08,
    regime: 'strong_bull',
    stockAlpha: {
      shipping: 0.16, biotech: 0.04, plastics: -0.22, semi: 0.16,
      gaming: 0.20, pc3c: 0.12, green: 0.18, steel: -0.16,
      food: 0.02, finance: 0.12, construction: 0.24, cloud: -0.12,
    },
    macroTone: 'AI 巨頭財報驚豔市場，權值股領軍攻堅，傳產原物料卻與大盤分道揚鑣',
  },
  {
    id: '2024_Q3',
    year: 2024,
    quarterLabel: '2024 Q3',
    eraTitle: '805 股災急殺洗盤與央行第七波打房',
    summary: '日圓套利平倉引爆 8 月初史上最大單日跌幅後迅速反彈，9 月央行突襲第七波信用管制重擊營建股，塑化續探低點。',
    monthlyMarket: [-0.036, 0.003, -0.002],
    volatility: 1.52,
    regime: 'choppy',
    stockAlpha: {
      shipping: 0.04, biotech: -0.04, plastics: -0.16, semi: 0.02,
      gaming: 0.14, pc3c: -0.06, green: -0.12, steel: -0.10,
      food: 0.06, finance: 0.08, construction: -0.24, cloud: -0.08,
    },
    macroTone: '全球匯市套利資金劇烈震盪，國內房市政策轉趨緊縮引發族群大洗牌',
  },
];

// ============================================================================
// 盤前財經早報模板（核心規則：早報內容「絕不說謊」，但會刻意隱瞞關鍵資訊！）
// ============================================================================
const MORNING_PAPER_SOURCES = [
  '台灣財經早報',
  '台北晨間金融報',
  '寶島經濟晨訊',
];

// 大盤頭版模板：早報內容絕不造假；postNews 以純粹客觀的盤後財經新聞口吻報導當日事實，不破題也不標示陷阱
const MACRO_NEWS_TEMPLATES = {
  bullish_surface_bear_reality: [
    {
      headline: '美股道瓊昨夜小幅收紅，部分防禦型傳產 ADR 表現穩健',
      body: '國際股市昨夜漲跌互見，傳統產業指標維持溫和收紅；國內投顧早盤報告指出，短線市場關注焦點集中在資金輪動節奏。',
      postNews: '費城半導體指數昨夜收黑且亞幣早盤走貶，外資今日現貨市場擴大調節電子權值部位，終場壓抑大盤表現。',
    },
    {
      headline: '昨日三大法人期貨未平倉部位小幅增倉，市場交投維持熱絡',
      body: '根據盤後公開資訊，昨日台股成交量能保持水準，部分內資機構在特定權值股維持買盤承接。',
      postNews: '盤後籌碼統計顯示，今日早盤短線獲利了結賣壓湧現，外資現貨維持淨賣超，權值族群整體走勢承壓。',
    },
    {
      headline: '主計處最新景氣燈號維持平穩區間，內需消費數據優於上月',
      body: '最新公布的景氣指標顯示國內餐飲與零售動能穩健，官方重申台灣基本面具一定韌性。',
      postNews: '受最新外銷接單增速趨緩與美債殖利率彈升影響，市場今日追價意願降溫，外貿與電子類股普遍拉回整理。',
    },
    {
      headline: '八大官股券商昨續站買方，彰顯逢低承接意願',
      body: '統計資料顯示公股行庫昨日對大型權值股逢低加碼，市場解讀政策面維持偏多護盤態度。',
      postNews: '今日盤面雖見公股券商持續逢低承接，但外資調節與部分融資停損賣壓同步釋出，指數震盪走弱。',
    },
  ],
  bearish_surface_bull_reality: [
    {
      headline: '外資昨日現貨再見賣超，國際總經雜音引發盤前觀望',
      body: '最新籌碼資料顯示外資近期調節動作未歇，市場分析師提醒投資人留意大盤短期技術面壓力。',
      postNews: '盤後統計顯示外資賣超幅度今日大幅收斂，投信與壽險法人逢低積極回補權值股，帶動指數開低走高翻紅。',
    },
    {
      headline: '美股昨夜早盤一度重挫，市場擔憂通膨與利率路徑變數',
      body: '隔夜美股盤中受總經數據影響出現明顯回檔，早盤亞洲鄰近股市開盤普遍偏向謹慎。',
      postNews: '美股尾盤收腳留長下影線帶動亞股情緒回穩，台股早盤消化賣壓後買盤陸續進場，終場逆勢收紅。',
    },
    {
      headline: '大盤融資餘額連續縮減，散戶退場觀望氣氛濃厚',
      body: '近期融資水位下滑，券商回報散戶下單意願轉趨保守，市場成交熱度較前週降溫。',
      postNews: '在連日融資減肥後盤面浮額顯著減少，今日法人資金回流點火主流權值，推升大盤穩步走揚。',
    },
    {
      headline: '亞洲匯市近期波動加劇，外貿企業匯兌評價面臨考驗',
      body: '近期新台幣與亞幣走勢反覆，法人指出部分出口導向產業需留意單季匯兌損益波動。',
      postNews: '法人報告評估匯率回貶有助電子出口大廠毛利率表現，加上逢低買盤進駐，今日大盤展現反彈動能。',
    },
  ],
  bullish_aligned: [
    {
      headline: '美股科技指標勁揚，外資與投信昨日同步偏多操作',
      body: '隔夜國際科技股表現亮眼，三大法人昨日於台股現貨同步站買方，市場氣氛偏向樂觀。',
      postNews: '承接國際科技股強勢格局，今日外資與投信現貨同步加碼，權值股穩步領軍推升大盤收紅。',
    },
    {
      headline: '權值族群成交比重穩步回升，多頭架構延續',
      body: '盤前籌碼統計顯示主力資金持續鎖定主流產業，量價結構呈現溫和放大格局。',
      postNews: '主流族群今日獲機構法人持續加碼，盤面成交量能溫和放大，大盤維持多方節奏收高。',
    },
  ],
  bearish_aligned: [
    {
      headline: '國際股市回檔整理，外資期現貨同步偏空調節',
      body: '昨夜歐美主要指數收黑，外資昨日同步減碼現貨並增加期貨空單，短線賣壓浮現。',
      postNews: '受國際盤面走弱連動，外資今日持續於現貨市場減碼，盤中買盤追價力道不足，指數震盪收低。',
    },
    {
      headline: '市場避險情緒升溫，高檔獲利了結賣壓蠢蠢欲動',
      body: '近期漲多族群出現高檔爆量換手跡象，法人提醒留意盤中震盪幅度擴大。',
      postNews: '高檔漲多族群今日獲利了結賣壓出籠，資金輪動速度加快，大盤整體呈現回檔整理格局。',
    },
  ],
  neutral_choppy: [
    {
      headline: '市場靜待重要財報與經濟數據，資金呈現快速輪動',
      body: '隔夜國際市場波幅收斂，台股權值股與中小型股各自表現，盤中缺乏單一主流方向。',
      postNews: '市場持續觀望國際財報與總經數據，今日台股於平盤附近區間整理，資金聚焦個別族群表現。',
    },
  ],
};

// 個股焦點快訊（早報與盤後晚報均以客觀財經報導呈現，讓玩家自行由事實細節中判讀籌碼與真偽）
const STOCK_NEWS_PATTERNS = {
  overnight_trap: [
    (stock, prevRetPct) => ({
      tag: '焦點強勢',
      headline: `【${stock.name}】昨日放量收漲 ${Math.abs(prevRetPct).toFixed(1)}%，單日成交量創近期新高`,
      body: `${stock.name}（${stock.code}）昨日獲多筆大單敲進強勢收紅，盤後買超券商進場金額顯著放大，成為市場討論焦點。`,
      postNews: `盤後券商分點進出顯示，昨日買超居前的凱基台北、富邦建國等短線分點今日開盤後同步大幅調節，造成【${stock.name}】開高走低。`,
    }),
    (stock, prevRetPct) => ({
      tag: '爆量強攻',
      headline: `【${stock.name}】昨大漲 ${Math.abs(prevRetPct).toFixed(1)}% 強勢表態，盤後多家券商分點現大額買超`,
      body: `${stock.sector}人氣指標${stock.name}昨日尾盤急拉收高，成交熱度居盤面核心，短線技術面呈現帶量突破。`,
      postNews: `【${stock.name}】早盤跳空開高後當沖與隔日沖賣盤湧出，單日週轉率明顯攀升，昨日鎖單分點盤中多已獲利了結出場。`,
    }),
    (stock, prevRetPct) => ({
      tag: '人氣焦點',
      headline: `【${stock.name}】昨日強彈 ${Math.abs(prevRetPct).toFixed(1)}%，躍居當日熱門交易榜前列`,
      body: `${stock.name}昨日買盤踴躍、量價齊揚，券商研究晨報點名其為今日開盤焦點追蹤個股。`,
      postNews: `交易室盤後統計指出，昨日尾盤進駐【${stock.name}】之短線資金今日早盤集中出脫，壓抑該股盤中反彈動能。`,
    }),
  ],
  good_news_dump: [
    (stock) => ({
      tag: '營收快訊',
      headline: `【${stock.name}】最新營運數據亮眼，累計出貨量較去年同期成長`,
      body: `${stock.sector}指標廠${stock.name}公布近期營運概況，營收規模持續擴大，多家研究機構早盤更新追蹤報告。`,
      postNews: `法人盤後簡評指出，【${stock.name}】本季低毛利產品比重上升壓縮毛利率空間，另公開資訊觀測站亦揭露大股東近期申報轉讓持股。`,
    }),
    (stock) => ({
      tag: '法人報告',
      headline: `【${stock.name}】外資最新研究報告維持正向長線評等`,
      body: `外資機構肯定${stock.name}在${stock.sector}領域的市佔地位，指出中長期競爭優勢仍具護城河。`,
      postNews: `市場留意該份外資報告內文同步微幅下修【${stock.name}】短期目標價與下季 EPS 預估，今日外資現貨呈逢高調節態勢。`,
    }),
    (stock) => ({
      tag: '營運亮點',
      headline: `【${stock.name}】宣布切入新客戶供應鏈，預計下半年起陸續貢獻營收`,
      body: `${stock.name}證實已通過新產品驗證程序，管理層對中長期產品組合升級抱持樂觀看法。`,
      postNews: `產業訪查指出【${stock.name}】新訂單初期量能仍小、實質獲利貢獻需待年底顯現，今日股價呈現開高後獲利回吐走勢。`,
    }),
  ],
  bad_news_rally: [
    (stock) => ({
      tag: '市場雜音',
      headline: `【${stock.name}】近兩日遭外資小幅調節，短線股價回測支撐`,
      body: `籌碼統計顯示${stock.name}近期面臨部分外資獲利了結，且市場傳出同業價格競爭消息，短線氣氛偏向謹慎。`,
      postNews: `盤後三大法人統計顯示外資對【${stock.name}】賣壓收斂，投信與自營商今日低檔同步買超承接，推升股價由黑翻紅。`,
    }),
    (stock) => ({
      tag: '籌碼換手',
      headline: `【${stock.name}】近期股價震盪回檔，融資餘額連續數日縮減`,
      body: `${stock.sector}族群近日表現分歧，${stock.name}短線散戶退場意願上升，市場觀望氣氛轉濃。`,
      postNews: `在融資餘額連續縮減後，【${stock.name}】今日早盤出現低接大單承接，盤中量能回溫並帶動股價逆勢走高。`,
    }),
    (stock) => ({
      tag: '同業消息',
      headline: `【${stock.name}】受國際同業財測保守牽連，盤前市場氣氛偏向觀望`,
      body: `海外${stock.sector}同業昨夜公布季報不如預期，引發市場憂慮產業整體成長動能放緩。`,
      postNews: `供應鏈盤中傳出海外同業流失之部分訂單轉由【${stock.name}】承接，法人今日逢低進場回補帶動股價收紅。`,
    }),
  ],
  true_catalyst_up: [
    (stock) => ({
      tag: '產業利多',
      headline: `【${stock.name}】${stock.sector}報價與接單傳佳音，投信連日站在買方`,
      body: `法人通路調查指出${stock.name}本季營運能見度提升，籌碼集中度維持高檔，吸引機構資金持續布局。`,
      postNews: `受惠${stock.sector}報價走堅與投信連續買超加持，【${stock.name}】今日早盤即湧入追價買盤，全日維持強勢格局。`,
    }),
    (stock) => ({
      tag: '法人點火',
      headline: `【${stock.name}】獲土洋法人同步青睞，均線呈現多頭排列`,
      body: `盤後數據顯示機構資金連續回補${stock.name}，市場看好其於${stock.sector}產業的獲利動能。`,
      postNews: `外資與投信今日持續加碼【${stock.name}】，帶動技術面量價齊揚，成為盤面焦點強勢股之一。`,
    }),
    (stock) => ({
      tag: '旺季效應',
      headline: `【${stock.name}】客戶急單湧入推升產能利用率，市場預期毛利看增`,
      body: `供應鏈指出${stock.name}近期拉貨力道優於原訂規劃，法人估單季獲利具上修空間。`,
      postNews: `在產能利用率回升與急單題材帶動下，機構買盤今日積極布局【${stock.name}】，終場穩健收高。`,
    }),
  ],
  true_catalyst_down: [
    (stock) => ({
      tag: '籌碼警訊',
      headline: `【${stock.name}】融資水位偏高且法人轉賣，${stock.sector}族群面臨整理`,
      body: `盤後籌碼顯示${stock.name}近期融資增加但主力買盤降溫，法人對短期產業供需轉趨保守看待。`,
      postNews: `受法人減碼與部分高檔融資調節影響，【${stock.name}】今日盤中反彈承壓，整體走勢偏弱整理。`,
    }),
    (stock) => ({
      tag: '估值修正',
      headline: `【${stock.name}】短線漲多乖離偏大，外資盤後呈現連續賣超`,
      body: `隨著市場資金轉趨謹慎，${stock.name}近期高檔量能不繼，外資與自營商同步減碼部位。`,
      postNews: `外資今日延續對【${stock.name}】的調節節奏，高檔追價力道減弱，股價震盪走低。`,
    }),
    (stock) => ({
      tag: '產業逆風',
      headline: `【${stock.name}】面臨${stock.sector}庫存調整雜音，買盤追價意願降溫`,
      body: `通路訪查顯示下游客戶備貨節奏放緩，短期報價上行空間受限，法人操作轉趨保守。`,
      postNews: `因下游客戶去庫存進度仍需時間，機構資金今日持續保守看待【${stock.name}】，賣壓壓抑股價表現。`,
    }),
  ],
  company_issue_hidden: [
    (stock) => ({
      tag: '公司動態',
      headline: `【${stock.name}】公告進行例行營運調整，強調長期發展藍圖不變`,
      body: `${stock.name}盤前發布簡短說明，指公司正優化內部產線與合作條款，對外重申全年核心策略維持原定方向。`,
      postNews: `供應鏈消息傳出【${stock.name}】本次營運調整涉及主力客戶拉貨遞延與部分產線排程檢修，盤中引發法人明顯賣壓。`,
    }),
    (stock) => ({
      tag: '重訊摘要',
      headline: `【${stock.name}】高層異動並重組專案團隊，稱有助提升長期效率`,
      body: `${stock.name}公告部分事業部主管職務調整，強調日常營運一切正常，不受人事變動影響。`,
      postNews: `市場傳出【${stock.name}】關鍵專案時程較預期延後才啟動組織改組，今日盤中機構調節力道加重。`,
    }),
    (stock) => ({
      tag: '法說會前',
      headline: `【${stock.name}】預告將更新年度資本支出規劃，維持穩健財務紀律`,
      body: `公司表示將視全球經濟環境彈性調整投資節奏，並維持充沛現金流水位。`,
      postNews: `業界消息指出【${stock.name}】年度資本支出預計顯著下修並放緩擴產腳步，盤中失望性賣盤湧現導致股價走弱。`,
    }),
  ],
};

// ============================================================================
// 好友榜單預設為空（無預設虛擬好友，由玩家綁定 Gmail、結算或匯入好友戰績建立）
// ============================================================================
const DEFAULT_FRIEND_RECORDS = [];

// ============================================================================
// 小道消息來源與文案模板（80% 真 / 20% 假）
// ============================================================================
const RUMOR_SOURCES = [
  { name: '內湖酒局主力老王', role: '市場大戶人脈' },
  { name: '券商營業員小琪', role: '前線下單室' },
  { name: '竹科工程師學長', role: '產業鏈第一線' },
  { name: '金控交易室前同事', role: '自營操盤圈' },
  { name: '港邊報關行阿伯', role: '進出口貨物情報' },
  { name: '信義區房仲阿豪', role: '富豪圈茶水間' },
];

// ============================================================================
// 警察工作執勤動畫文案（月薪 NT$ 70,000 / 日薪 NT$ 3,500）
// ============================================================================
const POLICE_VIGNETTES = [
  '路口指揮交通，早高峰哨音吹得響亮！',
  '巡邏信義區商圈，路過券商門口忍住不看盤！',
  '接獲 165 報案，成功攔阻阿伯匯款買飆股詐騙！',
  '開巡邏車深夜巡簽，警燈紅藍閃爍守護治安！',
  '協助迷路阿嬤平安返家，獲贈兩顆熱騰騰肉包！',
  '破獲假投顧群組水房，沒收一堆假飆股名冊！',
  '夜市徒步巡邏防扒手，順便宣導反詐騙專線！',
  '雨中處理擦撞事故，敬業精神獲民眾大讚！',
  '臨檢點執行酒測勤務，維護夜間行車安全！',
  '派出所值班整理卷宗，穩穩累積公職薪資！',
];

// ============================================================================
// 年度結算稱號評級
// ============================================================================
function getInvestorRank(returnPct, alphaPct, policeIncomeTotal, tradesCount = 0) {
  if (tradesCount === 0 && policeIncomeTotal >= 560000) {
    return { grade: 'S+', title: '警政署模範波麗士', desc: '整年一張股票都沒買、全心當警察領月薪 7 萬穩健致富！不賠錢才是真股神！' };
  }
  if (returnPct >= 100) {
    return { grade: 'SSS', title: '傳奇少年股神', desc: '翻倍以上的神級操作！你是連隔日沖主力都敬畏三分的台股傳奇！' };
  }
  if (returnPct >= 45) {
    return { grade: 'S', title: '信義區華爾街之狼', desc: '精準嗅出早報藏雷與產業脈動，超額報酬技驚四座！' };
  }
  if (returnPct >= 20) {
    return { grade: 'A', title: '金牌操盤手', desc: '進退有據、紀律嚴明，這一年你在台股殺出漂亮成績單！' };
  }
  if (returnPct >= 5) {
    return { grade: 'B', title: '穩健獲利投資人', desc: '在變幻莫測的盲盒歷史年份中穩健守住正報酬，已勝過多數散戶！' };
  }
  if (returnPct >= -10) {
    if (policeIncomeTotal >= 140000) {
      return { grade: 'B-', title: '警界斜槓股民', desc: '股市險惡，幸虧靠著當警察的鐵飯碗薪水穩住陣腳！' };
    }
    return { grade: 'C', title: '驚險保本生存者', desc: '大風大浪中勉力撐過一年，沒被抬出場就還有翻身機會！' };
  }
  if (alphaPct > 5) {
    return { grade: 'C+', title: '空頭抗跌戰士', desc: '雖然年度呈現虧損，但在殘酷空頭年中表現大幅優於大盤！' };
  }
  return { grade: 'D', title: '慘遭收割的韭菜', desc: '被早報話術、假消息與隔日沖反覆教育，明年切記看清籌碼再進場！' };
}

// ============================================================================
// NPC 銀行與券商隨機政策事件（影響融資額度、季利率、股市／美債／黃金／房市走勢與借券額度）
// ============================================================================
const BANK_POLICY_EVENTS = [
  {
    code: 'credit_loose_10x',
    label: '信貸大寬鬆（額度 10x）',
    banner: '🏦 銀行政策快訊：富貴商銀放寬授信額度至總淨資產 10 倍，資金動能大開！',
    capMult: 10,
    rate: 0.03,
    stockDailyBias: 0.0014,
    bondDailyBias: 0.0004,
    goldDailyBias: 0.0005,
    houseDailyBias: 0.0022,
    minDays: 18,
    maxDays: 32,
    tone: 'up',
  },
  {
    code: 'rate_cut',
    label: '央行降息（季息 1.5%）',
    banner: '📉 央行降息快訊：銀行借款季利率驟降至 1.5%！低利資金同步激勵股市、美債、黃金與房市走揚！',
    capMult: 5,
    rate: 0.015,
    stockDailyBias: 0.0036,
    bondDailyBias: 0.0072,
    goldDailyBias: 0.0026,
    houseDailyBias: 0.0040,
    minDays: 22,
    maxDays: 38,
    tone: 'up',
  },
  {
    code: 'credit_tight_2x',
    label: '信用緊縮（額度 2x）',
    banner: '🔒 銀行政策快訊：金管風控趨嚴，富貴商銀收緊融資額度至總淨資產 2 倍！',
    capMult: 2,
    rate: 0.03,
    stockDailyBias: -0.0014,
    bondDailyBias: 0.0006,
    goldDailyBias: 0.0005,
    houseDailyBias: -0.0024,
    minDays: 16,
    maxDays: 28,
    tone: 'down',
  },
  {
    code: 'rate_hike',
    label: '央行升息（季息 5.5%）',
    banner: '📈 央行升息快訊：銀行借款季利率調升至 5.5%！高利率同步對股市估值、美債與房市形成沉重壓力！',
    capMult: 5,
    rate: 0.055,
    stockDailyBias: -0.0036,
    bondDailyBias: -0.0072,
    goldDailyBias: -0.0012,
    houseDailyBias: -0.0042,
    minDays: 22,
    maxDays: 38,
    tone: 'down',
  },
];

const BROKER_POLICY_EVENTS = [
  {
    code: 'loose',
    label: '券源充裕（額度 6x・費減半）',
    banner: '📊 券商快訊：大發證券機構券源大增，放寬借券與當沖額度至 6 倍、借券費限時 5 折！',
    capMult: 6.0,
    feeMult: 0.5,
    minDays: 18,
    maxDays: 30,
    tone: 'up',
  },
  {
    code: 'tight',
    label: '軋空戒備（額度 1.2x・費調高）',
    banner: '📊 券商快訊：市場融券回補吃緊，大發證券收緊借券額度至 1.2 倍並調升借券費率！',
    capMult: 1.2,
    feeMult: 1.8,
    minDays: 16,
    maxDays: 26,
    tone: 'warn',
  },
];

// ============================================================================
// 獨立 NPC「房地產（富邸地產）」物件目錄與獨立房市事件
// ============================================================================
const REAL_ESTATE_CATALOG = [
  {
    id: 're_studio',
    name: '捷運站旁精品套房',
    area: '市中心蛋黃區',
    type: 'existing', // 'existing' 成屋 | 'presale' 預售屋
    basePrice: 3800000,
    downPaymentRatio: 1.0,
    monthlyRentRate: 0.0022, // 每月（20 交易日）租金收益率
    hpiSensitivity: 0.90,
    eventSensitivity: 0.78,
    deliveryDays: 0,
    desc: '交通便利、租客穩定，每月固定收取房租現金流，但仍會隨景氣與利率修正。',
  },
  {
    id: 're_3br',
    name: '重劃區三房平面車位',
    area: '明星重劃區',
    type: 'existing',
    basePrice: 9600000,
    downPaymentRatio: 1.0,
    monthlyRentRate: 0.0019,
    hpiSensitivity: 1.12,
    eventSensitivity: 1.12,
    deliveryDays: 0,
    desc: '自住剛需主力產品，受降息與建設利多帶動，遇交屋潮賣壓或打房亦會明顯回檔。',
  },
  {
    id: 're_luxury',
    name: '高樓層景觀指標豪宅',
    area: '核心豪宅特區',
    type: 'existing',
    basePrice: 25000000,
    downPaymentRatio: 1.0,
    monthlyRentRate: 0.0016,
    hpiSensitivity: 1.28,
    eventSensitivity: 1.40,
    deliveryDays: 0,
    desc: '高資產族群首選地標，景氣熱絡時漲幅亮眼，但對升息與央行限貸管制極度敏感。',
  },
  {
    id: 're_presale_metro',
    name: '捷運延伸線・首購預售屋',
    area: '新興捷運重劃區',
    type: 'presale',
    basePrice: 6800000,
    downPaymentRatio: 0.20, // 20% 簽約自備款（5 倍槓桿！）
    monthlyRentRate: 0,
    hpiSensitivity: 1.32,
    eventSensitivity: 1.45,
    deliveryDays: 40, // 2 個月交屋自動結算，期間可隨時換約轉售
    desc: '僅需 20% 自備款進場（完整 5 倍槓桿追索結算），漲跌額外參考房價指數與房市事件；暴跌超過 20% 將倒扣現金或轉負債！',
  },
  {
    id: 're_presale_tech',
    name: '科學園區・AI 宅預售案',
    area: '科技走廊重劃區',
    type: 'presale',
    basePrice: 12800000,
    downPaymentRatio: 0.20, // 20% 自備款
    monthlyRentRate: 0,
    hpiSensitivity: 1.52,
    eventSensitivity: 1.75,
    deliveryDays: 60, // 1 季完工結算，期間可隨時換約轉售
    desc: '鎖定科技新貴買盤之高彈性預售屋，20% 自備款採完整 5 倍槓桿追索；設廠狂飆倍賺，打房或爛尾暴跌逾 20% 則會倒扣現金／轉負債！',
  },
];

const REAL_ESTATE_EVENTS = [
  {
    code: 'tech_fab_boom',
    title: '🏗️ 科技巨頭宣布於重劃區設廠擴編',
    desc: '科技走廊與預售案詢問度爆棚，區域房價指數與預售開價明顯走揚！',
    dailyHpiBias: 0.0049,
    presaleBonusBias: 0.0062,
    minDays: 12,
    maxDays: 24,
    tone: 'up',
  },
  {
    code: 'mrt_line_approved',
    title: '🚇 新捷運與高鐵延伸線拍板動工',
    desc: '重大交通建設利多點燃重劃區買盤，沿線預售與成屋連番調價！',
    dailyHpiBias: 0.0045,
    presaleBonusBias: 0.0060,
    minDays: 12,
    maxDays: 24,
    tone: 'up',
  },
  {
    code: 'youth_mortgage',
    title: '🏠 政府祭出青年首購優惠房貸方案',
    desc: '低門檻房貸引爆首購買氣，成屋與小宅預售屋買盤全面升溫！',
    dailyHpiBias: 0.0041,
    presaleBonusBias: 0.0052,
    minDays: 14,
    maxDays: 24,
    tone: 'up',
  },
  {
    code: 'material_inflation',
    title: '🧱 營建工資與建材成本連月上漲',
    desc: '建商反映造價全面調漲預售底價，成屋跟進補漲。',
    dailyHpiBias: 0.0036,
    presaleBonusBias: 0.0048,
    minDays: 12,
    maxDays: 22,
    tone: 'up',
  },
  {
    code: 'credit_control',
    title: '🏛️ 央行突襲祭出新一波房市信用管制',
    desc: '第二戶與豪宅貸款成數遭大幅緊縮，高總價物件與預售換約買氣急凍重挫！',
    dailyHpiBias: -0.0046,
    presaleBonusBias: -0.0056,
    minDays: 14,
    maxDays: 24,
    tone: 'down',
  },
  {
    code: 'oversupply_slump',
    title: '🏚️ 重劃區交屋潮爆量・委售量創歷史新高',
    desc: '多殺多降價求售潮席捲重劃區，成屋與預售行情全面承壓下跌！',
    dailyHpiBias: -0.0040,
    presaleBonusBias: -0.0054,
    minDays: 12,
    maxDays: 24,
    tone: 'down',
  },
  {
    code: 'housing_tax_audit',
    title: '📉 囤房稅與房地合一稅查核趨嚴',
    desc: '短線投資客獲利了結與停損拋售交織，全台房價指數明顯修正。',
    dailyHpiBias: -0.0034,
    presaleBonusBias: -0.0042,
    minDays: 12,
    maxDays: 22,
    tone: 'down',
  },
  {
    code: 'builder_default',
    title: '💥 建商驚傳跳票財務危機・預售案爆發解約潮',
    desc: '房市信心瞬間崩盤，預售屋急殺讓利、連帶拖累周邊成屋估值重挫！',
    dailyHpiBias: -0.0045,
    presaleBonusBias: -0.0076,
    minDays: 12,
    maxDays: 22,
    tone: 'down',
  },
];

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    TW_STOCKS_BASE,
    HISTORICAL_QUARTERS,
    MORNING_PAPER_SOURCES,
    MACRO_NEWS_TEMPLATES,
    STOCK_NEWS_PATTERNS,
    RUMOR_SOURCES,
    POLICE_VIGNETTES,
    DEFAULT_FRIEND_RECORDS,
    BANK_POLICY_EVENTS,
    BROKER_POLICY_EVENTS,
    REAL_ESTATE_CATALOG,
    REAL_ESTATE_EVENTS,
    getInvestorRank,
  };
}
