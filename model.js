"use strict";

const Portfolia = (() => {
  const palette = ["#7447cf", "#9a6be6", "#bb8be9", "#735fdb", "#ce9fef", "#63479b", "#9d83c3", "#daceef"];
  const money = (number) => Math.round((number + Number.EPSILON) * 100) / 100;
  const storageKey = "portfolia-v1";
  const defaultState = () => ({
    version: 1,
    name: "พอร์ตหุ้นของฉัน",
    fx: 35,
    baseline: {
      date: signedToday(),
      time: "",
      fx: 35,
      source: "empty",
      daily: null,
      roundingValue: 0,
      roundingCost: 0,
      assets: []
    },
    trades: [],
    quotes: {},
    manualValues: {},
    hidden: false
  });
  const signedToday = () => new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(new Date());
  const company = (symbol) => ["หุ้นสหรัฐ", symbol[0], "#543b81", "#f0e9fa"];

  function positive(input, label, allowZero = false, max = 1e12) {
    const value = typeof input === "number" || typeof input === "string" && input.trim()
      ? Number(input) : NaN;
    if (!Number.isFinite(value) || value < 0 || !allowZero && value === 0 || value > max) {
      throw new Error(`${label} ต้องเป็นตัวเลข${allowZero ? "ตั้งแต่ 0" : "มากกว่า 0"} และไม่เกิน ${max.toLocaleString("en-US")}`);
    }
    return value;
  }

  function valuationForReturn(costTHB, fx, input) {
    const percent = String(input).trim() ? Number(input) : NaN;
    if (!Number.isFinite(percent) || percent < -100 || percent > 1e6) {
      throw new Error("กรอกผลตอบแทนระหว่าง -100% ถึง +1,000,000%");
    }
    if (costTHB <= 0) throw new Error("หุ้นนี้ต้องมีต้นทุนก่อนปรับผลตอบแทน");
    return { valueUSD: costTHB * (1 + percent / 100) / fx, date: signedToday() };
  }

  function ticker(input) {
    const value = String(input ?? "").trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9.\-]{0,11}$/.test(value)) throw new Error("กรอกชื่อย่อหุ้น เช่น META หรือ BRK.B");
    return value;
  }

  function date(input) {
    if (typeof input !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input)) {
      throw new Error("กรอกวันที่ในรูปแบบ YYYY-MM-DD");
    }
    const parsed = new Date(`${input}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== input) {
      throw new Error("วันที่ไม่ถูกต้อง");
    }
    return input;
  }

  function trade(input) {
    const id = String(input.id ?? "").trim();
    if (!id || id.length > 150) throw new Error("รหัสรายการซื้อไม่ถูกต้อง");
    const result = {
      id,
      symbol: ticker(input.symbol),
      date: date(input.date),
      quantity: positive(input.quantity, "จำนวนหุ้น", false, 1e8),
      priceUSD: positive(input.priceUSD, "ราคาซื้อ USD", false, 1e7),
      fx: positive(input.fx, "อัตราแลกเปลี่ยน", false, 1e4),
      feeTHB: positive(input.feeTHB ?? 0, "ค่าธรรมเนียม", true),
      note: String(input.note ?? "").trim().slice(0, 240)
    };
    if (tradeCost(result) > 1e12) throw new Error("ต้นทุนต่อรายการต้องไม่เกิน 1 ล้านล้านบาท");
    return result;
  }

  function tradeCost(item) {
    return money(item.quantity * item.priceUSD * item.fx + item.feeTHB);
  }

  function openingAsset(row, fx) {
    const valueTHB = positive(row.valueTHB, "มูลค่า THB", true);
    const valueUSD = row.valueUSD == null || row.valueUSD === ""
      ? money(valueTHB / fx) : positive(row.valueUSD, "มูลค่า USD", true);
    return {
      symbol: ticker(row.symbol),
      valueTHB: money(valueTHB),
      valueUSD: money(valueUSD),
      costTHB: money(positive(row.costTHB, "ต้นทุน THB", true)),
      quantity: row.quantity == null || row.quantity === ""
        ? null : positive(row.quantity, "จำนวนหุ้นเปิดพอร์ต", false, 1e8)
    };
  }

  function normalize(input) {
    if (!input || input.version !== 1 || typeof input.name !== "string" ||
      !input.name.trim() || !Array.isArray(input.baseline?.assets) ||
      !Array.isArray(input.trades) || input.baseline.assets.length > 1000 || input.trades.length > 10000 ||
      !input.quotes || typeof input.quotes !== "object" || Array.isArray(input.quotes)) {
      throw new Error("ไฟล์ JSON ต้องเป็นไฟล์สำรองจาก Portfolia");
    }
    const original = input.baseline;
    const baselineFX = positive(original.fx, "อัตราแลกเปลี่ยนยอดเปิดพอร์ต", false, 1e4);
    const assets = original.assets.map((row) => openingAsset(row, baselineFX));
    if (new Set(assets.map((row) => row.symbol)).size !== assets.length) {
      throw new Error("พบหุ้นซ้ำในยอดเปิดพอร์ต");
    }
    const trades = input.trades.map(trade);
    if (new Set(trades.map((item) => item.id)).size !== trades.length) {
      throw new Error("พบรหัสรายการซื้อซ้ำ");
    }
    const quotes = Object.fromEntries(Object.entries(input.quotes).map(([symbol, price]) => [
      ticker(symbol),
      { priceUSD: positive(price.priceUSD, "ราคาประเมิน USD", false, 1e7), date: date(price.date) }
    ]));
    const held = new Set([...assets, ...trades].map((entry) => entry.symbol));
    const manualValues = Object.fromEntries(Object.entries(input.manualValues ?? {}).map(([symbol, value]) => [
      ticker(symbol),
      { valueUSD: positive(value.valueUSD, "มูลค่าหุ้น USD", true, Number.MAX_VALUE), date: date(value.date) }
    ]).filter(([symbol]) => held.has(symbol)));
    const source = ["dime", "csv", "empty"].includes(original.source) ? original.source : "csv";
    return {
      version: 1,
      name: input.name.trim().slice(0, 60),
      fx: positive(input.fx, "อัตราแลกเปลี่ยน", false, 1e4),
      baseline: {
        date: date(original.date),
        time: typeof original.time === "string" && /^\d{2}:\d{2}$/.test(original.time) ? original.time : "",
        fx: baselineFX, source,
        daily: Number.isFinite(original.daily) ? original.daily : null,
        roundingValue: Number.isFinite(original.roundingValue) ? original.roundingValue : 0,
        roundingCost: Number.isFinite(original.roundingCost) ? original.roundingCost : 0,
        assets
      },
      trades, quotes, manualValues, hidden: input.hidden === true
    };
  }

  function calculate(state) {
    const baseByTicker = new Map(state.baseline.assets.map((item) => [item.symbol, item]));
    const tradesByTicker = new Map();
    for (const item of state.trades) {
      if (!tradesByTicker.has(item.symbol)) tradesByTicker.set(item.symbol, []);
      tradesByTicker.get(item.symbol).push(item);
    }
    let baselineRepriced = false;
    const symbols = new Set([...baseByTicker.keys(), ...tradesByTicker.keys()]);
    const assets = [...symbols].map((symbol) => {
      const base = baseByTicker.get(symbol);
      const trades = tradesByTicker.get(symbol) ?? [];
      const latestTrade = trades.reduce((latest, item) => !latest || item.date >= latest.date ? item : latest, null);
      const quote = state.quotes[symbol];
      const manual = state.manualValues?.[symbol];
      const price = quote?.priceUSD ?? latestTrade?.priceUSD;
      const quantity = trades.reduce((sum, item) => sum + item.quantity, 0);
      const updateBase = base?.quantity != null && quote != null;
      if (updateBase || manual) baselineRepriced = true;
      const baseUSD = updateBase ? base.quantity * quote.priceUSD : base?.valueUSD ?? 0;
      const baseTHB = updateBase ? baseUSD * state.fx : (base?.valueTHB ?? 0) * state.fx / state.baseline.fx;
      const valueTHB = money(manual ? manual.valueUSD * state.fx : baseTHB + quantity * (price ?? 0) * state.fx);
      const valueUSD = money(manual?.valueUSD ?? (baseUSD + quantity * (price ?? 0)));
      const costTHB = money((base?.costTHB ?? 0) + trades.reduce((sum, item) => sum + tradeCost(item), 0));
      const profit = money(valueTHB - costTHB);
      const [name, mark, markColor, markBackground] = company(symbol);
      return {
        symbol, name, mark, markColor, markBackground, base, quantity, quote, manual, trades,
        fallbackTrade: quote ? null : latestTrade, valueTHB, valueUSD, costTHB, profit,
        rate: costTHB > 0 ? profit / costTHB * 100 : null
      };
    }).sort((a, b) => b.valueTHB - a.valueTHB);
    const value = money(assets.reduce((sum, asset) => sum + asset.valueTHB, 0) +
      (baselineRepriced ? 0 : state.baseline.roundingValue));
    const cost = money(assets.reduce((sum, asset) => sum + asset.costTHB, 0) + state.baseline.roundingCost);
    const profit = money(value - cost);
    const daily = state.trades.length || state.fx !== state.baseline.fx || baselineRepriced ? null : state.baseline.daily;
    assets.forEach((item, index) => {
      item.weight = value > 0 ? item.valueTHB / value * 100 : 0;
      item.color = palette[index % palette.length];
    });
    return { assets, value, cost, profit, daily, rate: cost > 0 ? profit / cost * 100 : null };
  }

  function csvRecords(text) {
    const content = text.replace(/^\uFEFF/, "");
    const firstLine = content.split(/\r?\n/, 1)[0];
    const delimiter = firstLine.includes("\t") ? "\t" : firstLine.includes(";") && !firstLine.includes(",") ? ";" : ",";
    const rows = [];
    let row = [], field = "", inQuotes = false, afterQuote = false;
    for (let i = 0; i < content.length; i += 1) {
      const character = content[i];
      if (inQuotes) {
        if (character === '"' && content[i + 1] === '"') {
          field += '"';
          i += 1;
        } else if (character === '"') {
          inQuotes = false;
          afterQuote = true;
        } else {
          field += character;
        }
      } else if (character === delimiter || character === "\n" || character === "\r") {
        row.push(field.trim());
        field = "";
        afterQuote = false;
        if (character !== delimiter) {
          if (row.some(Boolean)) rows.push(row);
          row = [];
          if (character === "\r" && content[i + 1] === "\n") i += 1;
        }
      } else if (character === '"' && field === "" && !afterQuote) {
        inQuotes = true;
      } else if (character === '"' || afterQuote && character.trim()) {
        throw new Error("รูปแบบเครื่องหมายคำพูดใน CSV ไม่ถูกต้อง");
      } else {
        field += character;
      }
    }
    if (inQuotes) throw new Error("CSV มีเครื่องหมายคำพูดที่ปิดไม่ครบ");
    row.push(field.trim());
    if (row.some(Boolean)) rows.push(row);
    const head = rows.shift()?.map((name) => name.toLowerCase().replace(/[ _-]/g, ""));
    if (!head || !rows.length || rows.length > 10000 || new Set(head).size !== head.length) {
      throw new Error("CSV ต้องมีหัวคอลัมน์และอย่างน้อย 1 รายการ");
    }
    return { head, records: rows.map((cells, index) => {
      if (cells.length !== head.length) throw new Error(`แถวข้อมูลที่ ${index + 1} มีจำนวนคอลัมน์ไม่ตรงกับหัวตาราง`);
      return Object.fromEntries(head.map((key, i) => [key, cells[i]]));
    }) };
  }

  function signature(item) {
    return JSON.stringify([item.symbol, item.date, item.quantity, item.priceUSD, item.fx, item.feeTHB]);
  }

  function prepareImport(state, text, kind) {
    if (kind === "json") {
      const next = normalize(JSON.parse(text));
      return { state: next, title: "คืนค่าจากไฟล์สำรอง", message: `ยอดเปิดพอร์ต ${next.baseline.assets.length} สินทรัพย์ · ${next.trades.length} รายการซื้อ\nข้อมูลในไฟล์จะแทนที่พอร์ตและรายการซื้อที่บันทึกอยู่`, count: 1 };
    }
    const { head, records } = csvRecords(text);
    const next = structuredClone(state);
    if (head.includes("valuethb") && head.includes("costthb") && head.includes("symbol")) {
      if (state.trades.length) throw new Error("CSV ยอดเปิดพอร์ตใช้ได้ก่อนบันทึกไม้ซื้อ หากต้องการย้ายทั้งพอร์ต ให้ใช้ไฟล์สำรอง JSON");
      const assets = records.map((row, index) => {
        try {
          return openingAsset({ ...row, valueTHB: row.valuethb, valueUSD: row.valueusd, costTHB: row.costthb }, state.fx);
        } catch (error) {
          throw new Error(`แถวข้อมูลที่ ${index + 1} · ${error.message}`);
        }
      });
      if (assets.length > 1000 || new Set(assets.map((asset) => asset.symbol)).size !== assets.length) {
        throw new Error("ยอดเปิดพอร์ตต้องมีชื่อย่อหุ้นไม่ซ้ำและไม่เกิน 1,000 สินทรัพย์");
      }
      next.baseline = { date: signedToday(), time: "", fx: state.fx, source: "csv", daily: null, roundingValue: 0, roundingCost: 0, assets };
      next.quotes = {};
      next.manualValues = {};
      return { state: next, title: "แทนที่ยอดเปิดพอร์ต", message: `ยอดเปิดพอร์ตใหม่ ${assets.length} สินทรัพย์\nไฟล์นี้จะแทนที่ยอดเปิดพอร์ตและราคาประเมินที่กรอกไว้`, count: assets.length };
    }
    if (!["symbol", "date", "quantity", "priceusd", "fx"].every((column) => head.includes(column))) {
      throw new Error("หัวคอลัมน์ไม่ตรงกับไฟล์ตัวอย่าง CSV ของ Portfolia");
    }
    const ids = new Set(state.trades.map((item) => item.id));
    const existing = new Map();
    const encountered = new Map();
    for (const item of state.trades) {
      const key = signature(item);
      existing.set(key, (existing.get(key) ?? 0) + 1);
    }
    let skipped = 0;
    for (const [index, row] of records.entries()) {
      try {
        const item = trade({
          id: row.tradeid ? `csv:${row.tradeid}` : `trade:${crypto.randomUUID()}`,
          symbol: row.symbol, date: row.date, quantity: row.quantity, priceUSD: row.priceusd,
          fx: row.fx, feeTHB: row.feethb || 0, note: row.note
        });
        const key = signature(item);
        const count = (encountered.get(key) ?? 0) + 1;
        encountered.set(key, count);
        if (row.tradeid ? ids.has(item.id) : count <= (existing.get(key) ?? 0)) {
          skipped += 1;
          continue;
        }
        ids.add(item.id);
        next.trades.push(item);
        delete next.manualValues?.[item.symbol];
      } catch (error) {
        throw new Error(`แถวข้อมูลที่ ${index + 1} · ${error.message}`);
      }
    }
    if (next.trades.length > 10000) throw new Error("บันทึกรายการซื้อได้สูงสุด 10,000 รายการ");
    const count = next.trades.length - state.trades.length;
    return { state: next, title: "ยืนยันนำเข้ารายการซื้อ", message: `จะเพิ่ม ${count} รายการ · ข้ามรายการซ้ำ ${skipped} รายการ`, count };
  }

  return { storageKey, defaultState, signedToday, normalize, calculate, trade, tradeCost, prepareImport, positive, ticker, date, valuationForReturn };
})();
if (typeof module !== "undefined") module.exports = Portfolia;
