// ============================================================================
// 《少年股神》視覺圖表與台灣警察執勤動畫模組（純 Canvas 2D，支援亮暗主題即時同步）
// ============================================================================

let _cachedThemeKey = null;
let _cachedThemeColors = null;

function isLightTheme() {
  return document.documentElement.classList.contains('light');
}

function invalidateThemeCache() {
  _cachedThemeKey = null;
  _cachedThemeColors = null;
}

function getThemeColors() {
  const light = isLightTheme();
  const key = light ? 'light' : 'dark';
  if (_cachedThemeColors && _cachedThemeKey === key) {
    return _cachedThemeColors;
  }
  const cs = getComputedStyle(document.documentElement);
  const fg = cs.getPropertyValue('--foreground').trim() || (light ? '#0f172a' : '#f1f5f9');
  const muted = cs.getPropertyValue('--muted-foreground').trim() || (light ? '#475569' : '#94a3b8');
  const border = cs.getPropertyValue('--border').trim() || (light ? '#cbd5e1' : '#334155');
  const card = cs.getPropertyValue('--card').trim() || (light ? '#ffffff' : '#111827');

  _cachedThemeKey = key;
  _cachedThemeColors = {
    light,
    fg,
    muted,
    border,
    card,
    grid: light ? 'rgba(15, 23, 42, 0.13)' : 'rgba(248, 250, 252, 0.08)',
    // 台股標準：紅漲綠跌（淺色模式加深以達 WCAG AA 清晰度）
    up: light ? '#dc2626' : '#f87171',
    upFill: light ? 'rgba(220, 38, 38, 0.14)' : 'rgba(248, 113, 113, 0.18)',
    upVol: light ? 'rgba(220, 38, 38, 0.28)' : 'rgba(248, 113, 113, 0.26)',
    down: light ? '#15803d' : '#4ade80',
    downFill: light ? 'rgba(21, 128, 61, 0.14)' : 'rgba(74, 222, 128, 0.18)',
    downVol: light ? 'rgba(21, 128, 61, 0.28)' : 'rgba(74, 222, 128, 0.26)',
    flat: muted,
    avgLine: light ? '#b45309' : '#fbbf24',
    ma5: light ? '#b45309' : '#fbbf24',
    ma20: light ? '#0369a1' : '#38bdf8',
    refLine: light ? 'rgba(71, 85, 105, 0.58)' : 'rgba(148, 163, 184, 0.55)',
    volBar: light ? 'rgba(71, 85, 105, 0.28)' : 'rgba(148, 163, 184, 0.26)',
    crosshair: light ? 'rgba(15, 23, 42, 0.42)' : 'rgba(248, 250, 252, 0.35)',
    tipShadow: light ? 'rgba(15, 23, 42, 0.16)' : 'rgba(0, 0, 0, 0.42)',
  };
  return _cachedThemeColors;
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  const rr = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function formatChartAxisPrice(val, isIndex) {
  if (!Number.isFinite(val)) return '--';
  const abs = Math.abs(val);
  if (abs >= 1000000) return `${(val / 1000000).toFixed(1)}M`;
  if (abs >= 100000) return `${(val / 1000).toFixed(1)}K`;
  if (isIndex) return Math.round(val).toLocaleString();
  return typeof formatTwsePrice === 'function' ? formatTwsePrice(val) : val.toFixed(1);
}

function setupHiDpiCanvas(canvas) {
  if (!canvas || typeof canvas.getBoundingClientRect !== 'function') return null;
  const rect = canvas.getBoundingClientRect();
  if (!rect || rect.width < 1 || rect.height < 1) return null;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = rect.width;
  const h = rect.height;
  const targetW = Math.max(1, Math.round(w * dpr));
  const targetH = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(targetW / w, 0, 0, targetH / h, 0, 0);
  return { ctx, w, h };
}

// ---------------- 1. 當日即時分時走勢圖（含昨收參考線、均價線、量能柱與十字查價） ----------------

function drawIntradayChart(canvas, opts) {
  const setup = setupHiDpiCanvas(canvas);
  if (!setup) return;
  const { ctx, w, h } = setup;
  const C = getThemeColors();
  ctx.clearRect(0, 0, w, h);

  const { prices, volumes, prevClose, currentMinute, hoverIndex, isIndex } = opts || {};
  if (!Array.isArray(prices) || prices.length === 0 || !Number.isFinite(prevClose) || prevClose <= 0) return;

  const hasVolumes = !isIndex && Array.isArray(volumes) && volumes.length > 0;
  const padL = 10;
  const padR = 64;
  const padT = 16;
  const padB = 26;
  const volH = hasVolumes ? Math.max(24, Math.floor((h - padT - padB) * 0.22)) : 0;
  const volGap = hasVolumes ? 8 : 0;
  const chartW = Math.max(40, w - padL - padR);
  const chartH = Math.max(24, h - padT - padB - volH - volGap);
  const totalSlots = 270;

  const safeCurMin = Number.isFinite(currentMinute) ? Math.floor(currentMinute) : 0;
  const visibleCount = Math.min(prices.length, Math.max(1, safeCurMin + 1));

  // 計算對稱價格區間（以昨收為中心或完整包覆今日高低點）
  let maxP = prevClose;
  let minP = prevClose;
  for (let i = 0; i < visibleCount; i++) {
    const p = prices[i];
    if (!Number.isFinite(p)) continue;
    if (p > maxP) maxP = p;
    if (p < minP) minP = p;
  }
  const maxDev = Math.max(
    Math.abs(maxP - prevClose),
    Math.abs(prevClose - minP),
    prevClose * (isIndex ? 0.008 : 0.025)
  );
  const yMax = prevClose + maxDev * 1.15;
  const yMin = Math.max(0.01, Math.min(prevClose * 0.99, prevClose - maxDev * 1.15));

  const xOf = (idx) => padL + (idx / totalSlots) * chartW;
  const yOf = (p) => padT + ((yMax - p) / Math.max(1e-6, yMax - yMin)) * chartH;

  // 背景水平網格與右軸價格標籤
  ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const gridLevels = [yMax, prevClose + (yMax - prevClose) * 0.5, prevClose, prevClose - (prevClose - yMin) * 0.5, yMin];
  gridLevels.forEach((lvl, idx) => {
    const y = yOf(lvl);
    ctx.beginPath();
    ctx.strokeStyle = idx === 2 ? C.refLine : C.grid;
    ctx.lineWidth = idx === 2 ? 1.2 : 1;
    if (idx === 2) ctx.setLineDash([4, 4]);
    else ctx.setLineDash([]);
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + chartW, y);
    ctx.stroke();
    ctx.setLineDash([]);

    const lbl = formatChartAxisPrice(lvl, isIndex);
    ctx.fillStyle = idx < 2 ? C.up : idx > 2 ? C.down : C.muted;
    ctx.fillText(lbl, padL + chartW + 6, y);
  });

  // 時間軸垂直線 (09:00, 10:00, 11:00, 12:00, 13:00, 13:30)
  const timeTicks =
    chartW < 360
      ? [
          { m: 0, label: '09:00' },
          { m: 90, label: '10:30' },
          { m: 180, label: '12:00' },
          { m: 270, label: '13:30' },
        ]
      : [
          { m: 0, label: '09:00' },
          { m: 60, label: '10:00' },
          { m: 120, label: '11:00' },
          { m: 180, label: '12:00' },
          { m: 240, label: '13:00' },
          { m: 270, label: '13:30' },
        ];
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = C.muted;
  timeTicks.forEach((tt) => {
    const x = xOf(tt.m);
    ctx.beginPath();
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + chartH + volH + volGap);
    ctx.stroke();
    const clampedX = Math.max(padL + 18, Math.min(padL + chartW - 18, x));
    ctx.fillText(tt.label, clampedX, h - 18);
  });

  // 成交量柱狀圖（若非純大盤指數）
  if (hasVolumes) {
    let maxV = 1;
    for (let i = 0; i < visibleCount; i++) {
      const vv = Number(volumes[i]) || 0;
      if (vv > maxV) maxV = vv;
    }
    const volBaseY = padT + chartH + volGap + volH;
    const barW = Math.max(1.5, chartW / totalSlots - 0.6);
    for (let i = 0; i < visibleCount; i++) {
      const vv = Number(volumes[i]) || 0;
      if (vv <= 0) continue;
      const vh = (vv / maxV) * (volH - 4);
      const curP = Number.isFinite(prices[i]) ? prices[i] : prevClose;
      const prevP = i === 0 ? prevClose : Number.isFinite(prices[i - 1]) ? prices[i - 1] : prevClose;
      const isUpBar = curP >= prevP;
      ctx.fillStyle = isUpBar ? C.upVol : C.downVol;
      ctx.fillRect(xOf(i) - barW / 2, volBaseY - vh, barW, vh);
    }
  }

  // 繪製分時走勢填色區與線條（依高於/低於昨收動態套用紅/綠裁切區；平盤時以單色繪製避免上下分裂）
  const refY = yOf(prevClose);
  const allFlat = Math.abs(maxP - prevClose) < 1e-9 && Math.abs(minP - prevClose) < 1e-9;
  if (visibleCount >= 1) {
    if (allFlat) {
      ctx.beginPath();
      for (let i = 0; i < visibleCount; i++) {
        const x = xOf(i);
        if (i === 0) ctx.moveTo(x, refY);
        else ctx.lineTo(x, refY);
      }
      ctx.strokeStyle = C.flat;
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      const drawArea = (clipTop, clipBottom, fillColor, strokeColor) => {
        ctx.save();
        ctx.beginPath();
        ctx.rect(padL, clipTop, chartW, Math.max(0, clipBottom - clipTop));
        ctx.clip();

        // 面積填色
        ctx.beginPath();
        ctx.moveTo(xOf(0), refY);
        for (let i = 0; i < visibleCount; i++) {
          const p = Number.isFinite(prices[i]) ? prices[i] : prevClose;
          ctx.lineTo(xOf(i), yOf(p));
        }
        ctx.lineTo(xOf(visibleCount - 1), refY);
        ctx.closePath();
        ctx.fillStyle = fillColor;
        ctx.fill();

        // 走勢主線
        ctx.beginPath();
        for (let i = 0; i < visibleCount; i++) {
          const p = Number.isFinite(prices[i]) ? prices[i] : prevClose;
          const x = xOf(i);
          const y = yOf(p);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.stroke();

        ctx.restore();
      };

      drawArea(padT - 2, refY, C.upFill, C.up);
      drawArea(refY, padT + chartH + 2, C.downFill, C.down);
    }

    // 均價線 (VWAP)
    if (!isIndex && visibleCount >= 2) {
      ctx.beginPath();
      let cumPV = 0;
      let cumV = 0;
      let started = false;
      for (let i = 0; i < visibleCount; i++) {
        const p = prices[i];
        if (!Number.isFinite(p)) continue;
        const v = hasVolumes && Number.isFinite(volumes[i]) && volumes[i] >= 0 ? volumes[i] : 1;
        cumPV += p * v;
        cumV += v;
        const avg = cumV > 0 ? cumPV / cumV : p;
        const x = xOf(i);
        const y = yOf(avg);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.strokeStyle = C.avgLine;
      ctx.lineWidth = 1.3;
      ctx.setLineDash([3, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 最新價閃亮圓點
    const lastIdx = visibleCount - 1;
    const lastP = Number.isFinite(prices[lastIdx]) ? prices[lastIdx] : prevClose;
    const lx = xOf(lastIdx);
    const ly = yOf(lastP);
    const dotCol = lastP > prevClose ? C.up : lastP < prevClose ? C.down : C.flat;
    ctx.beginPath();
    ctx.arc(lx, ly, 4, 0, Math.PI * 2);
    ctx.fillStyle = dotCol;
    ctx.fill();
  }

  // 滑鼠／觸控懸停十字查價線
  if (hoverIndex !== null && hoverIndex !== undefined && hoverIndex >= 0 && hoverIndex < visibleCount) {
    const hp = prices[hoverIndex];
    if (!Number.isFinite(hp)) return;
    const hx = xOf(hoverIndex);
    const hy = yOf(hp);

    ctx.beginPath();
    ctx.strokeStyle = C.crosshair;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.moveTo(hx, padT);
    ctx.lineTo(hx, padT + chartH + volH + volGap);
    ctx.moveTo(padL, hy);
    ctx.lineTo(padL + chartW, hy);
    ctx.stroke();
    ctx.setLineDash([]);

    const pct = ((hp - prevClose) / prevClose) * 100;
    const clockStr = typeof formatMinuteToClock === 'function' ? formatMinuteToClock(hoverIndex) : `${hoverIndex}m`;
    const priceStr = isIndex ? hp.toFixed(1) : formatChartAxisPrice(hp, false);
    const tipText = `${clockStr}  ${priceStr} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`;
    ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    const tw = Math.min(chartW - 8, ctx.measureText(tipText).width + 16);
    const tx = hx + tw + 12 < padL + chartW ? hx + 8 : Math.max(padL + 4, hx - tw - 8);
    const ty = padT + 4;

    ctx.save();
    ctx.shadowColor = C.tipShadow;
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = C.card;
    ctx.strokeStyle = C.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    drawRoundedRectPath(ctx, tx, ty, tw, 24, 6);
    ctx.fill();
    ctx.restore();
    ctx.stroke();

    ctx.fillStyle = hp > prevClose ? C.up : hp < prevClose ? C.down : C.fg;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(tipText, tx + 8, ty + 12);
  }
}

// ---------------- 2. 歷史日 K 線圖（紅漲綠跌 K 棒 + MA5 / MA20 + 成交量） ----------------

function drawKlineChart(canvas, opts) {
  const { history, todayCandle, hoverIndex, isIndex } = opts || {};
  const surface = setupHiDpiCanvas(canvas);
  if (!surface) return;
  const { ctx, w, h } = surface;
  const C = getThemeColors();
  ctx.clearRect(0, 0, w, h);

  const baseHist = Array.isArray(history) ? history : [];
  const rawData = todayCandle ? [...baseHist, todayCandle] : baseHist.slice();
  const data = rawData.filter(
    (c) =>
      c &&
      Number.isFinite(c.open) &&
      Number.isFinite(c.high) &&
      Number.isFinite(c.low) &&
      Number.isFinite(c.close)
  );
  if (data.length === 0) return;

  // 在切片前先以完整歷史序列計算 MA5 與 MA20，避免視窗左端均線缺口
  const calcMA = (period) => {
    const out = new Array(data.length).fill(null);
    let rolling = 0;
    for (let i = 0; i < data.length; i++) {
      rolling += data[i].close;
      if (i >= period) rolling -= data[i - period].close;
      if (i >= period - 1) out[i] = rolling / period;
    }
    return out;
  };
  const fullMa5 = calcMA(5);
  const fullMa20 = calcMA(20);

  const startIdx = Math.max(0, data.length - 55);
  const visible = data.slice(startIdx);
  const visMa5 = fullMa5.slice(startIdx);
  const visMa20 = fullMa20.slice(startIdx);
  if (visible.length === 0) return;

  const hasVolume = !isIndex && visible.some((c) => Number.isFinite(c.volume) && c.volume > 0);
  const padL = 10;
  const padR = 64;
  const padT = 22;
  const padB = 26;
  const volGap = hasVolume ? 8 : 0;
  const volH = hasVolume ? Math.max(30, Math.floor((h - padT - padB) * 0.22)) : 0;
  const chartW = Math.max(40, w - padL - padR);
  const chartH = Math.max(36, h - padT - padB - volH - volGap);

  let maxP = -Infinity;
  let minP = Infinity;
  let maxV = 1;
  visible.forEach((c, i) => {
    if (c.high > maxP) maxP = c.high;
    if (c.low < minP) minP = c.low;
    if (visMa5[i] !== null) {
      if (visMa5[i] > maxP) maxP = visMa5[i];
      if (visMa5[i] < minP) minP = visMa5[i];
    }
    if (visMa20[i] !== null) {
      if (visMa20[i] > maxP) maxP = visMa20[i];
      if (visMa20[i] < minP) minP = visMa20[i];
    }
    if (hasVolume && Number.isFinite(c.volume) && c.volume > maxV) maxV = c.volume;
  });
  const padRange = Math.max((maxP - minP) * 0.12, Math.abs(maxP) * 0.015, 0.5);
  const yMax = maxP + padRange;
  const yMin = Math.max(0.5, minP - padRange);
  const ySpan = Math.max(1e-6, yMax - yMin);

  const slotW = chartW / Math.max(12, visible.length);
  const xOf = (i) => padL + (i + 0.5) * slotW;
  const yOf = (p) => padT + ((yMax - p) / ySpan) * chartH;

  // 水平參考網格
  ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const lvl = yMax - (ySpan * i) / 4;
    const y = yOf(lvl);
    ctx.beginPath();
    ctx.strokeStyle = C.grid;
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + chartW, y);
    ctx.stroke();
    ctx.fillStyle = C.muted;
    ctx.fillText(formatChartAxisPrice(lvl, isIndex), padL + chartW + 6, y);
  }

  // K 棒與成交量
  const candleW = Math.max(3, Math.min(12, slotW * 0.64));
  const volBaseY = padT + chartH + volGap + volH;
  visible.forEach((c, i) => {
    const x = xOf(i);
    const isUp = c.close >= c.open;
    const col = isUp ? C.up : C.down;

    // 影線
    ctx.beginPath();
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.25;
    ctx.moveTo(x, yOf(c.high));
    ctx.lineTo(x, yOf(c.low));
    ctx.stroke();

    // 實體 K 棒
    const topY = yOf(Math.max(c.open, c.close));
    const botY = yOf(Math.min(c.open, c.close));
    const bodyH = Math.max(1.5, botY - topY);
    ctx.fillStyle = col;
    ctx.fillRect(x - candleW / 2, topY, candleW, bodyH);

    // 成交量
    if (hasVolume && Number.isFinite(c.volume) && c.volume > 0) {
      const vh = Math.max(1, (c.volume / maxV) * (volH - 4));
      ctx.fillStyle = isUp ? C.upVol : C.downVol;
      ctx.fillRect(x - candleW / 2, volBaseY - vh, candleW, vh);
    }
  });

  // MA5 與 MA20 均線
  const drawMASeries = (series, color) => {
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < series.length; i++) {
      const ma = series[i];
      if (ma === null || !Number.isFinite(ma)) continue;
      const x = xOf(i);
      const y = yOf(ma);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    if (!started) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.stroke();
  };
  drawMASeries(visMa5, C.ma5);
  drawMASeries(visMa20, C.ma20);

  // MA 圖例
  ctx.font = '12px system-ui, sans-serif';
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = C.ma5;
  ctx.fillText('— MA5', padL + 4, 4);
  ctx.fillStyle = C.ma20;
  ctx.fillText('— MA20', padL + 58, 4);

  // X 軸日期稀疏標記（夾限於圖區左右邊界內，避免截斷）
  ctx.fillStyle = C.muted;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const step = Math.max(1, Math.ceil(visible.length / 5));
  let lastLabelX = -Infinity;
  for (let i = 0; i < visible.length; i += step) {
    const lbl = visible[i].label || '';
    if (!lbl) continue;
    const lx = Math.max(padL + 22, Math.min(padL + chartW - 22, xOf(i)));
    if (lx - lastLabelX < 46) continue;
    ctx.fillText(lbl, lx, h - 18);
    lastLabelX = lx;
  }

  // Hover 查價十字線
  if (hoverIndex !== null && hoverIndex !== undefined && hoverIndex >= 0 && hoverIndex < visible.length) {
    const c = visible[hoverIndex];
    const hx = xOf(hoverIndex);
    const hy = yOf(c.close);

    ctx.beginPath();
    ctx.strokeStyle = C.crosshair;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.moveTo(hx, padT);
    ctx.lineTo(hx, padT + chartH + (hasVolume ? volH + volGap : 0));
    ctx.moveTo(padL, hy);
    ctx.lineTo(padL + chartW, hy);
    ctx.stroke();
    ctx.setLineDash([]);

    const fmt = (v) => formatChartAxisPrice(v, isIndex);
    const fullTxt = `${c.label || ''} 開${fmt(c.open)} 高${fmt(c.high)} 低${fmt(c.low)} 收${fmt(c.close)}`;
    const compactTxt = `${c.label || ''} O:${fmt(c.open)} H:${fmt(c.high)} L:${fmt(c.low)} C:${fmt(c.close)}`;
    const isNarrow = chartW < 340;
    ctx.font = isNarrow
      ? '11px ui-monospace, SFMono-Regular, Menlo, monospace'
      : '12px ui-monospace, SFMono-Regular, Menlo, monospace';
    let txt = fullTxt;
    if (ctx.measureText(txt).width + 16 > chartW - 8) {
      txt = compactTxt;
    }
    const tw = Math.min(chartW - 8, ctx.measureText(txt).width + 16);
    const tx = Math.max(padL + 4, Math.min(padL + chartW - tw - 4, hx - tw / 2));

    ctx.save();
    ctx.shadowColor = C.tipShadow;
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = C.card;
    ctx.strokeStyle = C.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    drawRoundedRectPath(ctx, tx, padT + 2, tw, 24, 6);
    ctx.fill();
    ctx.restore();
    ctx.stroke();

    ctx.fillStyle = c.close >= c.open ? C.up : C.down;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, tx + 8, padT + 14, Math.max(20, tw - 16));
  }
}

// ---------------- 3. 年度結算：我的淨值 vs 台股大盤 報酬率對比圖 ----------------

function drawAnnualEquityChart(canvas, curve) {
  const surface = setupHiDpiCanvas(canvas);
  if (!surface) return;
  const { ctx, w, h } = surface;
  const C = getThemeColors();
  ctx.clearRect(0, 0, w, h);

  if (!Array.isArray(curve) || curve.length < 2) return;
  const validCurve = curve.filter(
    (pt) => pt && Number.isFinite(pt.day) && Number.isFinite(pt.netAssets) && Number.isFinite(pt.taiex)
  );
  if (validCurve.length < 2) return;

  const baseNet = validCurve[0].netAssets;
  const netDenom = baseNet >= 100000 ? baseNet : Math.max(1000000, Math.abs(baseNet));
  const baseIdx = Math.max(1, validCurve[0].taiex);

  const myRets = validCurve.map((pt) => ((pt.netAssets - baseNet) / netDenom) * 100);
  const mktRets = validCurve.map((pt) => ((pt.taiex - baseIdx) / baseIdx) * 100);

  let maxV = Math.max(5, ...myRets, ...mktRets);
  let minV = Math.min(-5, ...myRets, ...mktRets);
  const span = Math.max(10, maxV - minV);
  maxV += span * 0.12;
  minV -= span * 0.12;

  const padL = 12;
  const padR = 58;
  const padT = 22;
  const padB = 24;
  const cw = Math.max(40, w - padL - padR);
  const ch = Math.max(40, h - padT - padB);

  const maxDay = Math.max(240, validCurve[validCurve.length - 1].day || 240);
  const xOf = (day) => padL + (Math.max(0, Math.min(maxDay, day)) / maxDay) * cw;
  const yOf = (pct) => padT + ((maxV - pct) / Math.max(1e-6, maxV - minV)) * ch;

  // 零軸與網格
  const y0 = yOf(0);
  ctx.strokeStyle = C.refLine;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(padL, y0);
  ctx.lineTo(padL + cw, y0);
  ctx.stroke();
  ctx.setLineDash([]);

  // 季度分隔線
  ctx.font = '12px system-ui, sans-serif';
  ctx.fillStyle = C.muted;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.lineWidth = 1;
  [60, 120, 180, 240].forEach((d, idx) => {
    const x = xOf(d);
    ctx.beginPath();
    ctx.strokeStyle = C.grid;
    ctx.moveTo(x, padT);
    ctx.lineTo(x, padT + ch);
    ctx.stroke();
    ctx.fillText(`Q${idx + 1}`, xOf(d - 30), h - 8);
  });

  // 右軸標籤（精簡極端報酬率並避免與 0% 重疊）
  const fmtPctAxis = (v) => {
    const abs = Math.abs(v);
    const sign = v > 0 ? '+' : v < 0 ? '-' : '';
    if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(1)}M%`;
    if (abs >= 1000) return `${sign}${(abs / 1000).toFixed(1)}K%`;
    return `${v >= 0 ? '+' : ''}${v.toFixed(0)}%`;
  };
  ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const yTop = yOf(maxV);
  const yBot = yOf(minV);
  const axisVals = [maxV, 0, minV];
  axisVals.forEach((v) => {
    if (v === 0 && (Math.abs(y0 - yTop) < 14 || Math.abs(y0 - yBot) < 14)) return;
    ctx.fillStyle = v > 0 ? C.up : v < 0 ? C.down : C.muted;
    ctx.fillText(fmtPctAxis(v), padL + cw + 6, yOf(v));
  });

  // 大盤曲線
  ctx.beginPath();
  validCurve.forEach((pt, i) => {
    const x = xOf(pt.day);
    const y = yOf(mktRets[i]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = C.ma20;
  ctx.lineWidth = 1.8;
  ctx.setLineDash([5, 3]);
  ctx.stroke();
  ctx.setLineDash([]);

  // 玩家資產曲線
  const endMy = myRets[myRets.length - 1];
  const myCol = endMy >= 0 ? C.up : C.down;
  ctx.beginPath();
  validCurve.forEach((pt, i) => {
    const x = xOf(pt.day);
    const y = yOf(myRets[i]);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = myCol;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // 圖例（動態量測第一組標籤寬度，防止在極端報酬或窄螢幕下重疊）
  ctx.font = '12px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const myLeg = `━ 我的報酬 (${endMy >= 0 ? '+' : ''}${endMy.toFixed(1)}%)`;
  const endMkt = mktRets[mktRets.length - 1];
  const mktLeg = `┅ 加權指數 (${endMkt >= 0 ? '+' : ''}${endMkt.toFixed(1)}%)`;
  ctx.fillStyle = myCol;
  ctx.fillText(myLeg, padL + 4, 4);
  const leg1W = ctx.measureText(myLeg).width;
  const leg2X = padL + 4 + leg1W + 14;
  ctx.fillStyle = C.ma20;
  if (leg2X + ctx.measureText(mktLeg).width <= w - 4) {
    ctx.fillText(mktLeg, leg2X, 4);
  } else {
    const shortMkt = `┅ 大盤 (${endMkt >= 0 ? '+' : ''}${endMkt.toFixed(1)}%)`;
    ctx.fillText(shortMkt, Math.min(leg2X, Math.max(padL + 4, w - ctx.measureText(shortMkt).width - 6)), 4);
  }
}

// ---------------- 4. 台灣警察執勤動畫場景（60fps Canvas：台北街景、閃燈黑白警車、巡邏警察！） ----------------

class PoliceSceneAnimator {
  constructor(canvas) {
    this.canvas = canvas;
    this.rafId = null;
    this.t = 0;
    this.lastTs = 0;
    this.active = false;
    this.reducedMotion = false;
    this.speech = '隨時準備出發執勤，月薪穩領 $70,000！';
    this.coins = [];
  }

  setSpeech(text) {
    this.speech = text;
    if (this.reducedMotion) this.draw(0);
  }

  spawnCoin(label = '+$3,500') {
    if (this.coins.length >= 16) this.coins.shift();
    const slot = this.coins.length % 4;
    const xOffsets = [0.3, 0.44, 0.58, 0.72];
    this.coins.push({
      x: xOffsets[slot] + (Math.random() - 0.5) * 0.05,
      y: 0.48 - slot * 0.03,
      vy: -0.014,
      alpha: 1,
      label,
    });
    if (this.reducedMotion) this.draw(0);
  }

  start() {
    if (this.active) return;
    this.reducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (this.reducedMotion) {
      this.active = false;
      this.draw(0);
      return;
    }
    this.active = true;
    this.lastTs = 0;
    const loop = (now) => {
      if (!this.active) return;
      if (!this.canvas || !this.canvas.isConnected) {
        this.stop();
        return;
      }
      if (typeof document !== 'undefined' && document.hidden) {
        this.lastTs = now;
        this.rafId = requestAnimationFrame(loop);
        return;
      }
      const dtScale = this.lastTs ? Math.min(2.5, Math.max(0.25, (now - this.lastTs) / 16.667)) : 1;
      this.lastTs = now;
      this.t += dtScale;
      this.draw(dtScale);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    this.active = false;
    this.lastTs = 0;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  draw(dtScale = 1) {
    if (!this.canvas || !this.canvas.isConnected) return;
    const surface = setupHiDpiCanvas(this.canvas);
    if (!surface) return;
    const { ctx, w, h } = surface;
    const t = this.t;

    // 1) 台北夜幕漸層天空
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.72);
    sky.addColorStop(0, '#0b132b');
    sky.addColorStop(0.6, '#1c2541');
    sky.addColorStop(1, '#2a3a63');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // 閃爍星點
    for (let i = 0; i < 24; i++) {
      const sx = (i * 97) % w;
      const sy = ((i * 43) % (h * 0.38)) + 8;
      const tw = this.reducedMotion ? 0.75 : 0.4 + 0.6 * Math.abs(Math.sin(t * 0.04 + i));
      ctx.fillStyle = `rgba(255, 250, 220, ${tw.toFixed(2)})`;
      ctx.fillRect(sx, sy, 2, 2);
    }

    // 2) 遠景台北天際線（含台北 101 剪影）視差捲動
    const bgScroll = (t * 0.45) % (w + 180);
    const horizonY = h * 0.68;

    // 101 塔剪影
    const t101X = w - ((bgScroll * 0.5 + 90) % (w + 180)) + 40;
    ctx.fillStyle = '#151e38';
    for (let seg = 0; seg < 6; seg++) {
      const sy = horizonY - 26 - seg * 16;
      const sw = 28 - seg * 1.4;
      ctx.fillRect(t101X - sw / 2, sy, sw, 15);
    }
    ctx.fillRect(t101X - 2, horizonY - 140, 4, 24);
    // 101 頂端紅燈
    ctx.fillStyle = this.reducedMotion || Math.sin(t * 0.08) > 0 ? '#ef4444' : '#7f1d1d';
    ctx.beginPath();
    ctx.arc(t101X, horizonY - 142, 2.5, 0, Math.PI * 2);
    ctx.fill();

    // 捲動大樓群與超商招牌
    const buildings = [46, 72, 54, 88, 62, 78, 50, 94, 66, 58];
    const bSpan = 64;
    const totalW = buildings.length * bSpan;
    for (let rep = 0; rep < 2; rep++) {
      buildings.forEach((bh, idx) => {
        const bx = ((idx * bSpan - (t * 0.85) % totalW + totalW) % totalW) + rep * totalW - totalW + w * 0.2;
        if (bx < -70 || bx > w + 70) return;
        ctx.fillStyle = idx % 2 === 0 ? '#18223d' : '#1f2d4f';
        ctx.fillRect(bx, horizonY - bh, 54, bh);

        // 窗戶暖光（使用整數行列索引避免浮點移動造成閃爍）
        ctx.fillStyle = 'rgba(253, 224, 71, 0.45)';
        const rows = Math.max(0, Math.floor((bh - 24) / 12));
        for (let row = 0; row < rows; row++) {
          const wy = horizonY - bh + 8 + row * 12;
          for (let col = 0; col < 3; col++) {
            const wx = bx + 8 + col * 12;
            if ((row + col + idx) % 3 !== 0) {
              ctx.fillRect(wx, wy, 6, 6);
            }
          }
        }
        // 台灣街頭超商三色條紋招牌
        if (idx % 3 === 1) {
          ctx.fillStyle = '#22c55e';
          ctx.fillRect(bx + 4, horizonY - 14, 46, 3);
          ctx.fillStyle = '#f97316';
          ctx.fillRect(bx + 4, horizonY - 11, 46, 3);
          ctx.fillStyle = '#ef4444';
          ctx.fillRect(bx + 4, horizonY - 8, 46, 3);
        }
      });
    }

    // 3) 人行道與馬路
    ctx.fillStyle = '#334155';
    ctx.fillRect(0, horizonY, w, 12);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, horizonY + 12, w, h - horizonY - 12);

    // 流動馬路標線
    ctx.fillStyle = '#eab308';
    const dashOffset = (t * 3.8) % 48;
    for (let x = -dashOffset; x < w + 48; x += 48) {
      ctx.fillRect(x, horizonY + 34, 24, 4);
    }

    // 4) 警車閃燈光暈（≤ 2Hz 安全頻率；減少動態時顯示穩定柔和藍光）
    const sirenRed = this.reducedMotion ? false : Math.floor(t / 24) % 2 === 0;
    const carX = w * 0.16 + Math.sin(t * 0.04) * 8;
    const carY = horizonY + 6;

    const glow = ctx.createRadialGradient(carX + 52, carY - 16, 4, carX + 52, carY - 16, 75);
    glow.addColorStop(
      0,
      this.reducedMotion
        ? 'rgba(59, 130, 246, 0.35)'
        : sirenRed
          ? 'rgba(239, 68, 68, 0.48)'
          : 'rgba(59, 130, 246, 0.48)'
    );
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(carX - 30, carY - 90, 170, 130);

    // 5) 繪製台灣黑白警車
    const bounce = this.reducedMotion ? 0 : Math.sin(t * 0.35) * 1.2;
    ctx.save();
    ctx.translate(carX, carY + bounce);

    // 車頭大燈光束
    ctx.fillStyle = 'rgba(254, 240, 138, 0.16)';
    ctx.beginPath();
    ctx.moveTo(106, 12);
    ctx.lineTo(185, -4);
    ctx.lineTo(185, 28);
    ctx.closePath();
    ctx.fill();

    // 車身底色（黑）
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    drawRoundedRectPath(ctx, 0, 4, 110, 22, 5);
    ctx.fill();
    // 車身中段白門 + 白車頂（經典台灣警車塗裝）
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(26, 4, 54, 22);
    ctx.beginPath();
    ctx.moveTo(22, 4);
    ctx.lineTo(34, -12);
    ctx.lineTo(76, -12);
    ctx.lineTo(88, 4);
    ctx.closePath();
    ctx.fill();
    // 車窗
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(36, -9, 18, 11);
    ctx.fillRect(58, -9, 16, 11);
    // 紅色反光條與「警察」字樣
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(26, 14, 54, 3);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 9px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('警察 POLICE', 53, 12);

    // 車頂紅藍警示燈
    ctx.fillStyle = this.reducedMotion ? '#dc2626' : sirenRed ? '#ff2a2a' : '#7f1d1d';
    ctx.fillRect(43, -17, 11, 5);
    ctx.fillStyle = this.reducedMotion ? '#3b82f6' : sirenRed ? '#1e3a8a' : '#3b82f6';
    ctx.fillRect(54, -17, 11, 5);

    // 車輪
    [24, 86].forEach((wx) => {
      ctx.fillStyle = '#020617';
      ctx.beginPath();
      ctx.arc(wx, 26, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#cbd5e1';
      ctx.beginPath();
      ctx.arc(wx, 26, 4, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();

    // 6) 繪製動畫台灣警察角色（戴大盤帽、藏青制服、揮舞發光指揮棒！）
    const copX = w * 0.64;
    const copY = horizonY + 8;
    const stride = this.reducedMotion ? 0 : Math.sin(t * 0.22);
    const armWave = this.reducedMotion ? 0.15 : Math.sin(t * 0.26) * 0.55;

    ctx.save();
    ctx.translate(copX, copY);

    // 地面陰影
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(0, 12, 16, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // 雙腳走路擺動
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-4, -8);
    ctx.lineTo(-4 + stride * 7, 10);
    ctx.moveTo(4, -8);
    ctx.lineTo(4 - stride * 7, 10);
    ctx.stroke();

    // 藏青色警察制服身體 + 螢光反光背心條
    ctx.fillStyle = '#1e3a8a';
    ctx.beginPath();
    drawRoundedRectPath(ctx, -11, -34, 22, 28, 5);
    ctx.fill();
    // 螢光反光背心
    ctx.fillStyle = '#a3e635';
    ctx.fillRect(-10, -29, 20, 4);
    ctx.fillRect(-10, -19, 20, 4);
    // 金色警徽
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(5, -24, 2.5, 0, Math.PI * 2);
    ctx.fill();

    // 左手
    ctx.strokeStyle = '#1e3a8a';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(-11, -29);
    ctx.lineTo(-17, -14 + stride * 4);
    ctx.stroke();

    // 右手揮舞發光交通指揮棒！
    ctx.save();
    ctx.translate(11, -29);
    ctx.rotate(-0.9 + armWave);
    ctx.strokeStyle = '#1e3a8a';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(14, -4);
    ctx.stroke();
    // 紅色發光指揮棒
    ctx.strokeStyle = '#ef4444';
    ctx.shadowColor = '#ef4444';
    ctx.shadowBlur = 10;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(14, -4);
    ctx.lineTo(30, -10);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.restore();

    // 頭部與笑臉
    ctx.fillStyle = '#fed7aa';
    ctx.beginPath();
    ctx.arc(0, -44, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-4, -46, 2.5, 2.5);
    ctx.fillRect(2, -46, 2.5, 2.5);
    ctx.beginPath();
    ctx.strokeStyle = '#9a3412';
    ctx.lineWidth = 1.5;
    ctx.arc(0, -42, 3.5, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();

    // 台灣警察大盤帽 + 金色警鴿帽徽
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-12, -53, 24, 4);
    ctx.fillStyle = '#1e3a8a';
    ctx.beginPath();
    ctx.moveTo(-11, -53);
    ctx.lineTo(-14, -61);
    ctx.lineTo(14, -61);
    ctx.lineTo(11, -53);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#facc15';
    ctx.fillRect(-11, -54, 22, 2);
    ctx.beginPath();
    ctx.arc(0, -57, 2.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // 7) 執勤漫畫對話框
    if (this.speech) {
      ctx.font = 'bold 12px "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif';
      const tw = Math.min(w - 24, ctx.measureText(this.speech).width + 24);
      const bx = Math.max(12, Math.min(w - tw - 12, copX - tw * 0.55));
      const by = 14;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.beginPath();
      drawRoundedRectPath(ctx, bx, by, tw, 30, 10);
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.speech, bx + tw / 2, by + 15, Math.max(24, tw - 14));
    }

    // 8) 飄浮薪水金幣特效 (+$3,500)
    const step = dtScale > 0 ? dtScale : 0;
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i];
      if (step > 0) {
        c.y += c.vy * step;
        c.alpha -= 0.022 * step;
      }
      if (c.alpha <= 0) {
        this.coins.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = c.alpha;
      ctx.font = 'bold 14px ui-monospace, system-ui, sans-serif';
      ctx.fillStyle = '#fde047';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(c.label, c.x * w, c.y * h);
      ctx.restore();
    }
  }
}

// ---------------- 5. 市場個股折線圖卡片模式專用迷你走勢圖 ----------------

function drawMiniStockSparkline(canvas, opts) {
  const { points, refPrice, totalSlots } = opts || {};
  const surface = setupHiDpiCanvas(canvas);
  if (!surface) return;
  const { ctx, w, h } = surface;
  const C = getThemeColors();
  ctx.clearRect(0, 0, w, h);

  if (!Array.isArray(points) || points.length === 0) return;
  const validPts = points.filter((p) => Number.isFinite(p));
  if (validPts.length === 0) return;
  const safeRef = Number.isFinite(refPrice) && refPrice > 0 ? refPrice : validPts[0];

  const padX = 4;
  const padY = 6;
  const cw = Math.max(12, w - padX * 2);
  const ch = Math.max(12, h - padY * 2);

  let maxP = safeRef;
  let minP = safeRef;
  let isAllFlat = true;
  for (let i = 0; i < validPts.length; i++) {
    const p = validPts[i];
    if (p > maxP) maxP = p;
    if (p < minP) minP = p;
    if (Math.abs(p - safeRef) > 1e-6) isAllFlat = false;
  }
  const dev = Math.max(Math.abs(maxP - safeRef), Math.abs(safeRef - minP), Math.abs(safeRef) * 0.015, 0.25);
  const yMax = safeRef + dev * 1.15;
  const yMin = Math.min(yMax - 0.5, Math.max(0.5, safeRef - dev * 1.15));
  const ySpan = Math.max(1e-6, yMax - yMin);

  const slots = Math.max(1, (totalSlots || validPts.length) - 1);
  const xOf = (i) => padX + (Math.min(i, slots) / slots) * cw;
  const yOf = (p) => padY + ((yMax - p) / ySpan) * ch;
  const refY = yOf(safeRef);

  // 昨收／基準虛線
  ctx.beginPath();
  ctx.strokeStyle = C.refLine;
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.moveTo(padX, refY);
  ctx.lineTo(padX + cw, refY);
  ctx.stroke();
  ctx.setLineDash([]);

  if (isAllFlat) {
    ctx.beginPath();
    for (let i = 0; i < validPts.length; i++) {
      const x = xOf(i);
      const y = yOf(validPts[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = C.flat;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  } else {
    const drawHalf = (clipTop, clipBottom, fillCol, strokeCol) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(padX, clipTop, cw, Math.max(0, clipBottom - clipTop));
      ctx.clip();

      ctx.beginPath();
      ctx.moveTo(xOf(0), refY);
      for (let i = 0; i < validPts.length; i++) {
        ctx.lineTo(xOf(i), yOf(validPts[i]));
      }
      ctx.lineTo(xOf(validPts.length - 1), refY);
      ctx.closePath();
      ctx.fillStyle = fillCol;
      ctx.fill();

      ctx.beginPath();
      for (let i = 0; i < validPts.length; i++) {
        const x = xOf(i);
        const y = yOf(validPts[i]);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 1.8;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();
    };

    drawHalf(0, refY, C.upFill, C.up);
    drawHalf(refY, h, C.downFill, C.down);
  }

  const last = validPts[validPts.length - 1];
  ctx.beginPath();
  ctx.arc(xOf(validPts.length - 1), yOf(last), 2.8, 0, Math.PI * 2);
  ctx.fillStyle = last > safeRef ? C.up : last < safeRef ? C.down : C.flat;
  ctx.fill();
}

// ---------------- 6. 初始首頁深藍背景雙場景交替動畫 ----------------
// 場景 A：以垂直高度軸 (Z軸) 為中心順時針側轉 45° 的立體分時走勢圖
// 場景 B：台灣證交所即時報價數字牆（LED 盤面跳動＋橫向跑馬燈）
// 兩場景每隔數秒平滑交叉淡入淡出交替，搭配前景模糊化呈現電影景深感

class LandingStockBgAnimator {
  constructor(canvas) {
    this.canvas = canvas;
    this.rafId = null;
    this.active = false;
    this.startTime = performance.now();
    this.lastTs = 0;
    this.elapsedSec = 0;
    this.frameCount = 0;
    this.tickAccum = 0;
    this.wallAccum = 0;

    // 場景 A：分時走勢數據
    this.maxPoints = 140;
    this.points = [];
    this.vols = [];
    this.value = -0.12;
    this.drift = 0.018;
    this.regimeCounter = 0;
    this._seedIntraday();

    // 場景 B：證交所即時數字牆數據（市場上市股 + 大盤分類指數列）
    this.wallRows = this._initWallRows();
    this.tickerScroll = 0;
  }

  _seedIntraday() {
    this.points = [];
    this.vols = [];
    this.value = -0.18;
    this.drift = 0.02;
    for (let i = 0; i < this.maxPoints; i++) {
      this._pushNextTick();
    }
  }

  _pushNextTick() {
    this.regimeCounter += 1;
    if (this.regimeCounter > 24 + Math.random() * 24) {
      this.regimeCounter = 0;
      if (this.value > 0.36) this.drift = -(0.015 + Math.random() * 0.024);
      else if (this.value < -0.36) this.drift = 0.015 + Math.random() * 0.024;
      else this.drift = (Math.random() < 0.5 ? 1 : -1) * (0.014 + Math.random() * 0.022);
    }
    const noise = (Math.random() - 0.5) * 0.072;
    const meanRev = -this.value * 0.016;
    const delta = this.drift + noise + meanRev;
    this.value = Math.max(-0.85, Math.min(0.85, this.value + delta));

    this.points.push(this.value);
    this.vols.push(0.22 + Math.min(0.78, Math.abs(delta) * 14 + Math.random() * 0.25));
    if (this.points.length > this.maxPoints) {
      this.points.shift();
      this.vols.shift();
    }
  }

  _initWallRows() {
    const baseList =
      typeof TW_STOCKS_BASE !== 'undefined'
        ? TW_STOCKS_BASE
        : [
            { code: '2338', name: '台晶半導體', basePrice: 598 },
            { code: '2608', name: '長盛海運', basePrice: 118 },
            { code: '2888', name: '富泰金控', basePrice: 67.5 },
            { code: '2388', name: '廣華電腦', basePrice: 162 },
          ];

    const extras = [
      { code: 'TAIEX', name: '加權指數', basePrice: 22480.5, isIdx: true },
      { code: 'SEMI', name: '半導體類', basePrice: 618.2, isIdx: true },
      { code: 'FINA', name: '金融保險', basePrice: 2045.8, isIdx: true },
      { code: 'SHIP', name: '航運指數', basePrice: 194.6, isIdx: true },
      { code: 'ELEC', name: '電子類指', basePrice: 1246.3, isIdx: true },
    ];

    const combined = [
      ...extras,
      ...baseList.map((s) => ({ code: s.code, name: s.name, basePrice: s.basePrice, isIdx: false })),
    ];

    return combined.map((item) => {
      const pct = (Math.random() - 0.46) * 5.2;
      const price = item.basePrice * (1 + pct / 100);
      return {
        code: item.code,
        name: item.name,
        ref: item.basePrice,
        price,
        pct,
        vol: Math.round(1800 + Math.random() * 48000),
        flash: 0, // >0 紅閃, <0 綠閃
        isIdx: item.isIdx,
      };
    });
  }

  _tickWallRows() {
    const updates = 3;
    for (let k = 0; k < updates; k++) {
      const row = this.wallRows[Math.floor(Math.random() * this.wallRows.length)];
      const stepPct = (Math.random() - 0.49) * 0.48;
      row.pct = Math.max(-9.8, Math.min(9.8, row.pct + stepPct));
      row.price = row.ref * (1 + row.pct / 100);
      row.vol += Math.round(12 + Math.random() * 190);
      row.flash = stepPct >= 0 ? 1.0 : -1.0;
    }
    this.wallRows.forEach((r) => {
      if (Math.abs(r.flash) > 0.02) r.flash *= 0.88;
      else r.flash = 0;
    });
  }

  start() {
    if (this.active) return;
    // 尊重系統減少動態偏好設定：僅繪製單幀靜態高質感深藍 45° 圖表
    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) {
      this.active = false;
      this.draw();
      return;
    }
    this.active = true;
    this.lastTs = 0;
    const loop = (now) => {
      if (!this.active) return;
      if (!this.canvas || !this.canvas.isConnected) {
        this.stop();
        return;
      }
      if (typeof document !== 'undefined' && document.hidden) {
        this.lastTs = now;
        this.rafId = requestAnimationFrame(loop);
        return;
      }
      const dtMs = this.lastTs ? Math.min(80, Math.max(4, now - this.lastTs)) : 16.667;
      this.lastTs = now;
      const dtScale = dtMs / 16.667;
      this.elapsedSec += dtMs / 1000;
      this.frameCount += dtScale;
      this.tickAccum += dtScale;
      while (this.tickAccum >= 3) {
        this.tickAccum -= 3;
        this._pushNextTick();
      }
      this.wallAccum += dtScale;
      while (this.wallAccum >= 10) {
        this.wallAccum -= 10;
        this._tickWallRows();
      }
      this.tickerScroll += 1.05 * dtScale;
      this.draw();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    this.active = false;
    this.lastTs = 0;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  // 計算雙場景交替權重（各停留 ~5.2 秒，交叉淡變 ~1.6 秒）
  _getSceneBlend() {
    const elapsedSec = this.elapsedSec;
    const hold = 5.2;
    const fade = 1.6;
    const half = hold + fade;
    const cycle = half * 2;
    const t = elapsedSec % cycle;
    const smooth = (x) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)));

    if (t < hold) return 0; // 純場景 A（45° 立體分時圖）
    if (t < half) return smooth((t - hold) / fade); // A -> B
    if (t < half + hold) return 1; // 純場景 B（證交所數字牆）
    return 1 - smooth((t - (half + hold)) / fade); // B -> A
  }

  draw() {
    if (!this.canvas || !this.canvas.isConnected) return;
    const surface = setupHiDpiCanvas(this.canvas);
    if (!surface) return;
    const { ctx, w, h } = surface;

    // 頂級私銀深藍底色漸層（始終維持尊榮深藍調性）
    const bgGrad = ctx.createRadialGradient(w * 0.52, h * 0.36, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.85);
    bgGrad.addColorStop(0, '#0e2852');
    bgGrad.addColorStop(0.52, '#071630');
    bgGrad.addColorStop(1, '#020814');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, w, h);

    const blendB = this._getSceneBlend();
    const alphaA = 1 - blendB;
    const alphaB = blendB;

    if (alphaA > 0.01) {
      ctx.save();
      ctx.globalAlpha = alphaA;
      this._drawSceneA_3DChart(ctx, w, h);
      ctx.restore();
    }

    if (alphaB > 0.01) {
      ctx.save();
      ctx.globalAlpha = alphaB;
      this._drawSceneB_ExchangeWall(ctx, w, h);
      ctx.restore();
    }

    // 柔和深藍邊緣暗角，讓中央精英字體擁有絕佳閱讀對比
    const vig = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.18, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
    vig.addColorStop(0, 'rgba(5, 14, 30, 0.10)');
    vig.addColorStop(1, 'rgba(2, 7, 18, 0.62)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
  }

  // 場景 A：以垂直高度軸（Z 軸）為中心順時針側轉 45° 的 3D 透視分時走勢圖
  _drawSceneA_3DChart(ctx, w, h) {
    // 俯視順時針旋轉 45°：右側朝向觀者靠近 (+depth)，左側遠離觀者 (-depth)
    const theta = -Math.PI / 4; // -45°
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const camDist = 2.5;
    const fov = Math.min(w, h) * (w < 540 ? 1.32 : 1.18);
    const centerX = w * 0.48;
    const centerY = h * 0.50;

    const project = (u, v) => {
      // u: 時間軸 [-1.65, +1.25], v: 高度軸(價格) [-0.85, +0.85]
      const x3 = u * cosT;
      const z3 = -u * sinT; // u > 0 (右端) 朝相機靠近
      const depth = Math.max(0.6, camDist - z3);
      const scale = fov / depth;
      return {
        x: centerX + x3 * scale,
        y: centerY - (v - 0.02) * scale,
        scale,
        depth,
      };
    };

    const uMin = -1.65;
    const uMax = 1.25;

    // 1) 3D 透視水平價位格線（自然收斂向遠方）
    const levels = [-0.7, -0.35, 0, 0.35, 0.7];
    levels.forEach((lvl) => {
      const p0 = project(uMin, lvl);
      const p1 = project(uMax, lvl);
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      if (lvl === 0) {
        ctx.strokeStyle = 'rgba(196, 222, 255, 0.40)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([7, 7]);
      } else {
        ctx.strokeStyle = 'rgba(116, 172, 248, 0.22)';
        ctx.lineWidth = 1.05;
        ctx.setLineDash([]);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    });

    // 2) 3D 透視垂直時間軸肋線（由遠至近漸亮）
    const vSteps = 10;
    for (let i = 0; i <= vSteps; i++) {
      const frac = i / vSteps;
      const u = uMin + (uMax - uMin) * frac;
      const top = project(u, 0.85);
      const bot = project(u, -0.85);
      ctx.beginPath();
      ctx.strokeStyle = `rgba(110, 168, 246, ${(0.09 + frac * 0.20).toFixed(2)})`;
      ctx.lineWidth = 0.85 + frac * 0.8;
      ctx.moveTo(top.x, top.y);
      ctx.lineTo(bot.x, bot.y);
      ctx.stroke();
    }

    const pts = this.points;
    if (pts.length < 2) return;

    // 3) 3D 立體量能柱（立於底部價位平面）
    for (let i = 0; i < pts.length; i += 2) {
      const frac = i / (pts.length - 1);
      const u = uMin + (uMax - uMin) * frac;
      const baseP = project(u, -0.82);
      const topP = project(u, -0.82 + this.vols[i] * 0.32);
      const isUp = pts[i] >= 0;
      const alpha = 0.12 + frac * 0.28;
      ctx.strokeStyle = isUp
        ? `rgba(248, 113, 113, ${alpha.toFixed(2)})`
        : `rgba(52, 211, 153, ${alpha.toFixed(2)})`;
      ctx.lineWidth = Math.max(1.5, 1.4 + frac * 3.4);
      ctx.beginPath();
      ctx.moveTo(baseP.x, baseP.y);
      ctx.lineTo(topP.x, topP.y);
      ctx.stroke();
    }

    // 4) 3D 側轉 45° 紅漲／綠跌分時面積絲帶與折線（逐段計算 3D 透視粗細與遠近霧化！）
    for (let i = 1; i < pts.length; i++) {
      const f0 = (i - 1) / (pts.length - 1);
      const f1 = i / (pts.length - 1);
      const u0 = uMin + (uMax - uMin) * f0;
      const u1 = uMin + (uMax - uMin) * f1;
      const v0 = pts[i - 1] * 0.74;
      const v1 = pts[i] * 0.74;

      const p0 = project(u0, v0);
      const p1 = project(u1, v1);
      const b0 = project(u0, 0);
      const b1 = project(u1, 0);

      const isUp = (v0 + v1) * 0.5 >= 0;
      const depthFade = 0.32 + f1 * 0.68;

      // 面積光帶
      ctx.beginPath();
      ctx.moveTo(b0.x, b0.y);
      ctx.lineTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.lineTo(b1.x, b1.y);
      ctx.closePath();
      ctx.fillStyle = isUp
        ? `rgba(244, 63, 94, ${(0.08 + f1 * 0.25).toFixed(3)})`
        : `rgba(16, 185, 129, ${(0.08 + f1 * 0.25).toFixed(3)})`;
      ctx.fill();

      // 主分時線（越靠近右側前景越粗越亮！）
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.strokeStyle = isUp
        ? `rgba(251, 113, 133, ${depthFade.toFixed(2)})`
        : `rgba(52, 211, 153, ${depthFade.toFixed(2)})`;
      ctx.lineWidth = 1.5 + f1 * 2.9;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // 5) 近景右端即時脈衝光點
    const lastV = pts[pts.length - 1] * 0.74;
    const tip = project(uMax, lastV);
    const isBull = lastV >= 0;
    const pulse = 9 + Math.sin(this.frameCount * 0.14) * 4;

    const halo = ctx.createRadialGradient(tip.x, tip.y, 2, tip.x, tip.y, pulse * 3.4);
    halo.addColorStop(0, isBull ? 'rgba(251, 113, 133, 0.55)' : 'rgba(52, 211, 153, 0.55)');
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(tip.x, tip.y, pulse * 3.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(tip.x, tip.y, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = isBull ? '#fb7185' : '#34d399';
    ctx.fill();
  }

  // 場景 B：台灣證交所即時報價數字牆（LED 盤面跳動＋橫向即時跑馬燈）
  _drawSceneB_ExchangeWall(ctx, w, h) {
    // 1) 頂部與底部證交所即時跑馬燈條
    const stripH = 34;
    const drawTickerStrip = (yPos, speedMul, reverse) => {
      ctx.fillStyle = 'rgba(6, 20, 44, 0.82)';
      ctx.fillRect(0, yPos, w, stripH);
      ctx.strokeStyle = 'rgba(96, 165, 250, 0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, yPos);
      ctx.lineTo(w, yPos);
      ctx.moveTo(0, yPos + stripH);
      ctx.lineTo(w, yPos + stripH);
      ctx.stroke();

      ctx.font = 'bold 13px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';

      const itemW = 245;
      const totalLoop = this.wallRows.length * itemW;
      const offset = (this.tickerScroll * speedMul) % totalLoop;

      for (let rep = -1; rep <= 1; rep++) {
        this.wallRows.forEach((r, idx) => {
          const rawX = reverse
            ? idx * itemW + offset + rep * totalLoop
            : idx * itemW - offset + rep * totalLoop;
          if (rawX < -itemW || rawX > w + itemW) return;
          const up = r.pct >= 0;
          ctx.fillStyle = 'rgba(186, 212, 248, 0.78)';
          ctx.fillText(`${r.code} ${r.name}`, rawX, yPos + stripH / 2);
          ctx.fillStyle = up ? 'rgba(251, 113, 133, 0.92)' : 'rgba(52, 211, 153, 0.92)';
          const pStr = r.price >= 500 ? Math.round(r.price).toLocaleString() : r.price.toFixed(1);
          const sign = up ? '▲' : '▼';
          ctx.fillText(`${pStr} ${sign}${Math.abs(r.pct).toFixed(2)}%`, rawX + 114, yPos + stripH / 2);
        });
      }
    };

    drawTickerStrip(24, 1.0, false);
    drawTickerStrip(h - 58, 0.75, true);

    // 2) 中央大面積證交所 LED 數字報價牆（自適應欄位數，完整填滿深藍螢幕）
    const topY = 74;
    const botY = h - 74;
    const availH = Math.max(120, botY - topY);
    const cols = w < 520 ? 2 : w < 900 ? 3 : 4;
    const rowsPerCol = Math.max(5, Math.floor(availH / 64));
    const cellW = (w - 32) / cols;
    const cellH = availH / rowsPerCol;

    ctx.textBaseline = 'middle';

    let cellIdx = 0;
    for (let r = 0; r < rowsPerCol; r++) {
      for (let c = 0; c < cols; c++) {
        const item = this.wallRows[cellIdx % this.wallRows.length];
        cellIdx += 1;

        const x = 16 + c * cellW + 4;
        const y = topY + r * cellH + 4;
        const cw = cellW - 8;
        const ch = cellH - 8;
        const up = item.pct >= 0;

        // LED 格子底色與即時跳價微閃光
        ctx.fillStyle = 'rgba(11, 31, 64, 0.56)';
        ctx.fillRect(x, y, cw, ch);

        if (Math.abs(item.flash) > 0.04) {
          ctx.fillStyle =
            item.flash > 0
              ? `rgba(244, 63, 94, ${(item.flash * 0.22).toFixed(3)})`
              : `rgba(16, 185, 129, ${(Math.abs(item.flash) * 0.22).toFixed(3)})`;
          ctx.fillRect(x, y, cw, ch);
        }

        ctx.strokeStyle = 'rgba(96, 152, 235, 0.16)';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, y, cw, ch);

        // 左上：代號與股名
        ctx.textAlign = 'left';
        ctx.font = 'bold 12px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = 'rgba(148, 184, 232, 0.72)';
        ctx.fillText(`${item.code}`, x + 10, y + ch * 0.30);

        ctx.font = '600 12px "Microsoft JhengHei", "Noto Sans CJK TC", sans-serif';
        ctx.fillStyle = 'rgba(218, 232, 252, 0.68)';
        ctx.fillText(item.name, x + 56, y + ch * 0.30);

        // 左下：成交量數字
        ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = 'rgba(118, 152, 200, 0.56)';
        ctx.fillText(`VOL ${item.vol.toLocaleString()}`, x + 10, y + ch * 0.72);

        // 右側：大號即時價格與紅綠漲跌幅
        ctx.textAlign = 'right';
        ctx.font = 'bold 16px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillStyle = up ? 'rgba(251, 113, 133, 0.88)' : 'rgba(52, 211, 153, 0.88)';
        const pStr = item.price >= 500 ? Math.round(item.price).toLocaleString() : item.price.toFixed(1);
        ctx.fillText(pStr, x + cw - 10, y + ch * 0.34);

        ctx.font = 'bold 12px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.fillText(`${up ? '▲' : '▼'} ${Math.abs(item.pct).toFixed(2)}%`, x + cw - 10, y + ch * 0.74);
      }
    }
  }
}



