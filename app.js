"use strict";

const $ = (id) => document.getElementById(id);
const { storageKey, defaultState, signedToday, normalize, calculate, trade, tradeCost, prepareImport, positive, ticker, date, valuationForReturn } = Portfolia;
const dialog = $("dialog");
let state = defaultState();
let savedRaw = null;
let startupNotice = "";
let activeView = "overview";
let toastTimer;
let importRequest = 0;

try {
  savedRaw = localStorage.getItem(storageKey);
  if (savedRaw) state = normalize(JSON.parse(savedRaw));
} catch {
  startupNotice = "เปิดข้อมูลที่บันทึกไว้ไม่ได้ กำลังแสดงยอดเปิดพอร์ต";
}

const decimal = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signedDecimal = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });
const shares = new Intl.NumberFormat("en-US", { maximumSignificantDigits: 12 });
const thaiDate = new Intl.DateTimeFormat("th-TH-u-ca-buddhist", { day: "numeric", month: "short", year: "2-digit", timeZone: "Asia/Bangkok" });
const formatDate = (value) => thaiDate.format(new Date(`${value}T00:00:00+07:00`));
const sign = (value) => value > 0 ? "positive" : value < 0 ? "negative" : "";
const plain = (value) => state.hidden ? "••••" : decimal.format(value);
const profitText = (value) => state.hidden ? "••••" : signedDecimal.format(value);
const rate = (value) => value == null ? "—" : `${signedDecimal.format(value)}%`;
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[character]);
const icon = (name) => `<span class="icon" data-icon="${name}" aria-hidden="true"></span>`;

function toast(message) {
  clearTimeout(toastTimer);
  $("toast").textContent = message;
  $("toast").hidden = false;
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, 4800);
}

function save(next) {
  const currentRaw = localStorage.getItem(storageKey);
  if (currentRaw !== savedRaw) {
    savedRaw = currentRaw;
    state = currentRaw ? normalize(JSON.parse(currentRaw)) : defaultState();
    render();
    throw new Error("มีการเปลี่ยนข้อมูลจากอีกแท็บ กรุณาปิดหน้าต่างนี้แล้วเปิดใหม่");
  }
  const cleaned = normalize(next);
  const serialized = JSON.stringify(cleaned);
  try {
    localStorage.setItem(storageKey, serialized);
  } catch {
    throw new Error("เบราว์เซอร์บันทึกข้อมูลไม่สำเร็จ ลองเปิดใช้พื้นที่จัดเก็บของเว็บไซต์");
  }
  savedRaw = serialized;
  state = cleaned;
  render();
}

function renderAllocation(assets) {
  $("ring-count").textContent = assets.length;
  $("ring").setAttribute("aria-label", `สัดส่วนพอร์ต ${assets.map((asset) => `${asset.symbol} ${decimal.format(asset.weight)}%`).join(", ")}`);
  const visible = assets.slice(0, 4);
  const rest = assets.slice(4);
  if (rest.length) {
    visible.push({ symbol: `อื่น ๆ ${rest.length}`, weight: rest.reduce((total, asset) => total + asset.weight, 0), color: "#e4d6f5" });
  }
  const totalWeight = visible.reduce((total, asset) => total + asset.weight, 0);
  let angle = 0;
  const segments = visible.filter((asset) => asset.weight > 0).map((asset) => {
    const start = angle;
    angle += asset.weight / totalWeight * 100;
    const end = Math.max(start, angle - 0.6);
    return `${asset.color} ${start.toFixed(3)}% ${end.toFixed(3)}%, #fff ${end.toFixed(3)}% ${angle.toFixed(3)}%`;
  });
  $("ring").style.background = segments.length ? `conic-gradient(${segments.join(", ")})` : "#eee8f6";
  $("legend").innerHTML = visible.map((asset) =>
    `<li><i style="background:${asset.color}" aria-hidden="true"></i><span>${escapeHtml(asset.symbol)}</span><strong>${decimal.format(asset.weight)}%</strong></li>`
  ).join("");
}

function renderAssets(assets) {
  const query = $("ticker-search").value.trim().toLowerCase();
  const sort = $("sort-assets").value;
  const shown = assets.filter((asset) => `${asset.symbol} ${asset.name}`.toLowerCase().includes(query));
  if (sort === "ticker") shown.sort((a, b) => a.symbol.localeCompare(b.symbol));
  if (sort === "gain") shown.sort((a, b) => (b.rate ?? -Infinity) - (a.rate ?? -Infinity));
  if (sort === "loss") shown.sort((a, b) => (a.rate ?? Infinity) - (b.rate ?? Infinity));
  $("holdings-count").textContent = query ? `${shown.length} จาก ${assets.length} สินทรัพย์` : `${assets.length} สินทรัพย์ · มูลค่าในสกุลบาท`;
  $("asset-rows").innerHTML = shown.map((asset) => `
    <tr>
      <td><div class="asset-name">
        <span class="asset-mark" style="--mark-color:${asset.markColor};--mark-bg:${asset.markBackground}" aria-hidden="true">${escapeHtml(asset.mark)}</span>
        <span class="asset-label"><button type="button" data-action="asset" data-symbol="${asset.symbol}" aria-label="รายละเอียด ${asset.symbol}">${asset.symbol}</button>
        <span class="cell-sub company-name">${escapeHtml(asset.name)}</span><span class="cell-sub mobile-weight">${decimal.format(asset.weight)}% ของพอร์ต</span></span>
      </div></td>
      <td><span class="cell-main">${plain(asset.valueTHB)}</span><span class="cell-sub">${plain(asset.valueUSD)} USD</span></td>
      <td class="weight-cell"><span class="weight"><span class="weight-track" aria-hidden="true"><span style="width:${Math.min(asset.weight, 100)}%;--bar:${asset.color}"></span></span>${decimal.format(asset.weight)}%</span></td>
      <td><span class="cell-main ${sign(asset.profit)}">${rate(asset.rate)}</span><span class="cell-sub ${sign(asset.profit)}">${profitText(asset.profit)} THB</span></td>
      <td class="row-action"><button type="button" class="row-button" data-action="asset" data-symbol="${asset.symbol}" aria-label="แก้ราคาประเมิน ${asset.symbol}">${icon("chevron")}</button></td>
    </tr>`).join("");
  $("asset-empty").hidden = shown.length > 0;
}

function renderTrades() {
  const entries = [...state.trades].sort((a, b) => b.date.localeCompare(a.date));
  $("trades-count").textContent = `${entries.length} รายการ`;
  $("trade-rows").innerHTML = entries.length ? entries.map((entry) => `
    <div class="trade-row">
      <div><strong>${entry.symbol}</strong><small>${formatDate(entry.date)}</small></div>
      <div><strong>${state.hidden ? "••••" : shares.format(entry.quantity)} หุ้น</strong><small>${plain(entry.priceUSD)} USD/หุ้น</small></div>
      <div><strong>${plain(tradeCost(entry))} THB</strong><small>ต้นทุนรวม</small></div>
      <button type="button" class="button secondary" data-action="edit-trade" data-id="${escapeHtml(entry.id)}" aria-label="แก้ไขรายการซื้อ ${entry.symbol}">แก้ไข</button>
    </div>`).join("") : '<p class="empty">ยังไม่มีรายการซื้อที่บันทึก กด “เพิ่มไม้ซื้อ” เพื่อเริ่มบันทึก</p>';
}

function render() {
  const summary = calculate(state);
  const overview = activeView === "overview";
  $("overview-view").hidden = !overview;
  $("trades-view").hidden = overview;
  $("page-title").textContent = overview ? state.name : "ประวัติการซื้อ";
  document.title = `Portfolia — ${state.name}`;
  document.querySelectorAll("[data-view]").forEach((button) => {
    if (button.dataset.view === activeView) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  $("toggle-values").setAttribute("aria-pressed", String(state.hidden));
  $("toggle-values").setAttribute("aria-label", state.hidden ? "แสดงมูลค่า" : "ซ่อนมูลค่า");
  $("total-value").textContent = plain(summary.value);
  $("total-profit").textContent = `${profitText(summary.profit)} THB`;
  $("total-rate").textContent = rate(summary.rate);
  $("total-profit").className = sign(summary.profit);
  $("total-rate").className = sign(summary.profit);
  $("total-cost").textContent = plain(summary.cost);
  const baseline = state.baseline;
  $("valuation-status").textContent = baseline.assets.length === 0 ? "เริ่มด้วยการเพิ่มไม้ซื้อหรือนำเข้าพอร์ต" : `${baseline.source === "dime" ? "ยอดตั้งต้นจาก Dime!" : "ยอดตั้งต้นจาก CSV"} · ${formatDate(baseline.date)}${baseline.time ? ` · ${baseline.time}` : ""}`;
  $("daily-change").textContent = summary.daily == null ? "ราคาและ FX อัปเดตด้วยตนเอง" : `วันก่อน ${rate(summary.daily)}`;
  $("daily-change").className = sign(summary.daily);
  $("fx-label").textContent = `1 USD = ${decimal.format(state.fx)} THB`;
  renderAllocation(summary.assets);
  renderAssets(summary.assets);
  renderTrades();
}

function showDialog(title, description, content) {
  importRequest += 1;
  $("dialog-content").innerHTML = `<div class="dialog-inner">
    <div class="dialog-head"><div><h2 id="dialog-title">${escapeHtml(title)}</h2>${description ? `<p>${escapeHtml(description)}</p>` : ""}</div>
    <button type="button" class="close-button" data-action="close" aria-label="ปิด">×</button></div>
    ${content}<div id="dialog-error" class="dialog-error" role="alert" hidden></div></div>`;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector("input:not([type=file]), select, .close-button")?.focus();
}

function showError(message) {
  const target = $("dialog-error");
  if (!target) return;
  target.textContent = message;
  target.hidden = false;
}

function field(label, name, value, options = "required") {
  return `<label class="field">${label}<input name="${name}" value="${escapeHtml(value)}" ${options}></label>`;
}

function submitButtons(label, extras = "") {
  return `<div class="dialog-actions full">${extras}<button type="button" class="button secondary" data-action="close">ยกเลิก</button><button type="submit" class="button primary">${label}</button></div>`;
}

function openBuy(symbol = "", existing) {
  const name = existing ? "แก้ไขไม้ซื้อ" : "เพิ่มไม้ซื้อ";
  showDialog(name, "บันทึกข้อมูลตามรายการที่ซื้อใน Dime! รองรับหุ้นเศษส่วน", `
    <form class="form-grid" data-form="buy" data-id="${escapeHtml(existing?.id)}">
      ${field("ชื่อย่อหุ้น", "symbol", existing?.symbol ?? symbol, 'required maxlength="12" list="ticker-list" placeholder="เช่น META" autocomplete="off" autocapitalize="characters"')}
      <datalist id="ticker-list">${calculate(state).assets.map((asset) => `<option value="${asset.symbol}"></option>`).join("")}</datalist>
      ${field("วันที่ซื้อ", "date", existing?.date ?? signedToday(), 'required type="date"')}
      ${field("จำนวนหุ้น", "quantity", existing?.quantity, 'required type="number" inputmode="decimal" min="0" step="any" placeholder="0.05"')}
      ${field("ราคาซื้อ USD / หุ้น", "priceUSD", existing?.priceUSD, 'required type="number" inputmode="decimal" min="0" step="any" placeholder="100.00"')}
      ${field("FX ตอนซื้อ (THB / USD)", "fx", existing?.fx ?? state.fx, 'required type="number" inputmode="decimal" min="0" step="any"')}
      ${field("ค่าธรรมเนียม (THB)", "feeTHB", existing?.feeTHB ?? 0, 'type="number" inputmode="decimal" min="0" step="any"')}
      <label class="field full">หมายเหตุ<input name="note" maxlength="240" value="${escapeHtml(existing?.note)}"></label>
      <div class="help full">ราคาไม้ล่าสุดใช้ประเมินมูลค่าไม้ที่บันทึก จนกว่าคุณจะอัปเดตราคาประเมินของหุ้นตัวนั้น</div>
      ${submitButtons(existing ? "บันทึกการแก้ไข" : "บันทึกไม้ซื้อ", existing ? `<button type="button" class="text-button negative" data-action="confirm-delete" data-id="${escapeHtml(existing.id)}">ลบรายการ</button>` : "")}
    </form>`);
}

function openAsset(symbol) {
  const asset = calculate(state).assets.find((item) => item.symbol === symbol);
  if (!asset) return;
  const source = asset.manual ? `ประเมินจาก % ที่กรอก · ${formatDate(asset.manual.date)}`
    : asset.quote ? `ราคาประเมินที่กรอกไว้ · ${formatDate(asset.quote.date)}`
    : asset.fallbackTrade ? `ราคาไม้ซื้อล่าสุด · ${formatDate(asset.fallbackTrade.date)}`
    : "มูลค่าตั้งต้นจากยอดเปิดพอร์ต";
  const canRepriceBase = asset.base ? `<p class="help full">กรอกจำนวนหุ้นจากยอดเดิมเพื่อคำนวณมูลค่าหุ้นเดิมจากราคาที่ระบุ เว้นว่างเพื่อใช้มูลค่าตั้งต้นของหุ้นเดิมตามอัตราแลกเปลี่ยนของพอร์ต</p>
    ${field("จำนวนหุ้นเดิม", "openingQuantity", asset.base.quantity, 'type="number" min="0" step="any" inputmode="decimal"')}` : "";
  showDialog(`${asset.symbol} · ${asset.name}`, source, `
    <div class="detail-summary">
      <div>มูลค่าที่ถืออยู่<strong>${plain(asset.valueTHB)} THB</strong></div>
      <div>ต้นทุนรวม<strong>${plain(asset.costTHB)} THB</strong></div>
      <div>ไม้ซื้อที่บันทึก<strong>${asset.trades.length} รายการ</strong></div>
      <div>จำนวนหุ้นจากไม้ซื้อ<strong>${state.hidden ? "••••" : shares.format(asset.quantity)} หุ้น</strong></div>
    </div>
    <p><button type="button" class="text-button" data-action="return" data-symbol="${asset.symbol}" ${asset.costTHB > 0 ? "" : "disabled"}>ปรับ % กำไร / ขาดทุน</button></p>
    <form class="form-grid" data-form="asset" data-symbol="${asset.symbol}">
      ${field("ราคาประเมิน USD / หุ้น", "priceUSD", asset.quote?.priceUSD ?? asset.fallbackTrade?.priceUSD, 'type="number" min="0" step="any" inputmode="decimal"')}
      ${field("วันที่ราคา", "date", asset.quote?.date ?? signedToday(), 'required type="date"')}
      ${canRepriceBase}
      ${submitButtons("บันทึก", `<button type="button" class="button secondary" data-action="buy" data-symbol="${asset.symbol}">เพิ่มไม้ ${asset.symbol}</button>`)}
    </form>`);
}

function openReturn(symbol) {
  const asset = calculate(state).assets.find((item) => item.symbol === symbol);
  if (!asset || asset.rate == null) return;
  showDialog(`ปรับ % กำไร / ขาดทุน · ${asset.symbol}`,
    "กรอกผลตอบแทนเป็นบาทเทียบกับต้นทุนรวมของหุ้นนี้ เช่น +10% หรือ -5% ระบบจะปรับมูลค่าพอร์ตให้สอดคล้องกัน", `
    <form class="form-grid" data-form="return" data-symbol="${asset.symbol}">
      ${field("กำไร / ขาดทุน (%)", "percent", asset.rate.toFixed(2), 'required type="number" min="-100" max="1000000" step="0.01" inputmode="decimal"')}
      <div class="dialog-actions" aria-label="ปรับผลตอบแทนทีละหนึ่งจุดเปอร์เซ็นต์">
        <button type="button" class="button secondary" data-action="decrease-return" aria-label="ลด 1 จุดเปอร์เซ็นต์">−1%</button>
        <button type="button" class="button secondary" data-action="increase-return" aria-label="เพิ่ม 1 จุดเปอร์เซ็นต์">+1%</button>
      </div>
      ${submitButtons("บันทึก %", asset.manual ? `<button type="submit" class="text-button" data-reset-return formnovalidate>ใช้ราคาประเมินเดิม</button>` : "")}
    </form>`);
}

function openSettings() {
  showDialog("ตั้งค่าพอร์ต", "อัตราแลกเปลี่ยนนี้ใช้แปลงมูลค่าพอร์ตเป็นบาท", `
    <form class="form-grid" data-form="settings">
      ${field("ชื่อพอร์ต", "name", state.name, 'required maxlength="60"')}
      ${field("FX ประเมินมูลค่า (THB / USD)", "fx", state.fx, 'required type="number" inputmode="decimal" min="0" step="any"')}
      ${submitButtons("บันทึกการตั้งค่า")}
    </form>`);
}

function openImport() {
  showDialog("นำเข้าพอร์ต", "เลือกไฟล์ CSV ตามแม่แบบ หรือไฟล์สำรอง JSON ที่ส่งออกจากเว็บนี้", `
    <div class="import-links">
      <button type="button" class="text-button" data-action="sample-trades">แม่แบบ CSV รายการซื้อ</button>
      <button type="button" class="text-button" data-action="sample-baseline">แม่แบบ CSV ยอดเปิดพอร์ต</button>
    </div>
    <form data-form="import">
      <label class="field">เลือกไฟล์พอร์ต<input class="file-input" id="import-file" type="file" accept=".csv,.tsv,.json,text/csv,application/json,text/tab-separated-values" required></label>
      <p id="import-preview" class="import-preview" aria-live="polite"></p>
      <div class="dialog-actions"><button type="button" class="button secondary" data-action="close">ยกเลิก</button><button type="submit" class="button primary" id="confirm-import" disabled>ยืนยันนำเข้า</button></div>
    </form>`);
  const input = $("import-file");
  const form = input.form;
  input.addEventListener("change", async () => {
    const request = ++importRequest;
    const file = input.files[0];
    $("confirm-import").disabled = true;
    $("dialog-error").hidden = true;
    $("import-preview").textContent = "";
    form.importData = null;
    if (!file) return;
    try {
      if (file.size > 4_000_000) throw new Error("ขนาดไฟล์ต้องไม่เกิน 4 MB");
      if (!/\.(csv|tsv|json)$/i.test(file.name)) throw new Error("เลือกไฟล์ CSV, TSV หรือ JSON");
      const text = await file.text();
      if (request !== importRequest || !dialog.open) return;
      const result = prepareImport(state, text.replace(/^\uFEFF/, ""), /\.json$/i.test(file.name) ? "json" : "csv");
      form.importData = { result, sourceState: state };
      $("import-preview").textContent = result.message;
      $("confirm-import").textContent = result.title;
      $("confirm-import").disabled = result.count === 0;
    } catch (error) {
      if (request !== importRequest || !dialog.open) return;
      showError(error instanceof SyntaxError ? "อ่านไฟล์ JSON ไม่สำเร็จ กรุณาเลือกไฟล์สำรองที่ส่งออกจากเว็บ" : error.message);
    }
  });
}

function download(name, content, type) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob([content], { type }));
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function removeTrade(id) {
  const entry = state.trades.find((item) => item.id === id);
  if (!entry) return;
  showDialog("ยืนยันลบรายการซื้อ", `${entry.symbol} · ${formatDate(entry.date)} · ${shares.format(entry.quantity)} หุ้น`, `
    <form data-form="delete" data-id="${escapeHtml(id)}">${submitButtons("ลบรายการ")}</form>`);
}

document.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;
  const { action, view, symbol, id } = button.dataset;
  if (view) {
    activeView = view;
    render();
    return;
  }
  if (action === "close") dialog.close();
  if (action === "buy") openBuy(symbol);
  if (action === "asset") openAsset(symbol);
  if (action === "return") openReturn(symbol);
  if (action === "decrease-return" || action === "increase-return") {
    const field = button.form.elements.namedItem("percent");
    const change = action === "increase-return" ? 1 : -1;
    field.value = Math.min(1e6, Math.max(-100, (Number(field.value) || 0) + change)).toFixed(2);
  }
  if (action === "settings") openSettings();
  if (action === "import") openImport();
  if (action === "confirm-delete") removeTrade(id);
  if (action === "edit-trade") {
    const item = state.trades.find((entry) => entry.id === id);
    if (item) openBuy(item.symbol, item);
  }
  if (action === "export") download(`portfolia-backup-${signedToday()}.json`, JSON.stringify(state, null, 2), "application/json");
  if (action === "sample-trades") {
    download("portfolia-buy-template.csv", "symbol,date,quantity,price_usd,fx,fee_thb,note,trade_id\nEXAMPLE,2025-01-01,0.05,100,35,0,Replace sample row,order-001\n", "text/csv;charset=utf-8");
  }
  if (action === "sample-baseline") {
    download("portfolia-holdings-template.csv", "symbol,value_thb,cost_thb,value_usd,quantity\nEXAMPLE,3500.00,3000.00,100.00,\n", "text/csv;charset=utf-8");
  }
});

dialog.addEventListener("submit", (event) => {
  const form = event.target;
  const action = form.dataset.form;
  if (!action) return;
  event.preventDefault();
  const values = Object.fromEntries(new FormData(form));
  try {
    const next = structuredClone(state);
    let message = "บันทึกข้อมูลแล้ว";
    if (action === "buy") {
      const item = trade({ ...values, id: form.dataset.id || `trade:${crypto.randomUUID()}`, feeTHB: values.feeTHB || 0 });
      const index = next.trades.findIndex((entry) => entry.id === item.id);
      if (index >= 0) {
        delete next.manualValues?.[next.trades[index].symbol];
        next.trades[index] = item;
      }
      else if (!form.dataset.id) next.trades.push(item);
      else throw new Error("ไม่พบรายการนี้");
      delete next.manualValues?.[item.symbol];
      message = `บันทึกไม้ซื้อ ${item.symbol} แล้ว`;
    } else if (action === "settings") {
      next.name = values.name.trim();
      if (!next.name) throw new Error("กรอกชื่อพอร์ต");
      next.fx = positive(values.fx, "อัตราแลกเปลี่ยน", false, 1e4);
      message = "บันทึกการตั้งค่าพอร์ตแล้ว";
    } else if (action === "asset") {
      const symbol = ticker(form.dataset.symbol);
      const base = next.baseline.assets.find((item) => item.symbol === symbol);
      if (base) base.quantity = values.openingQuantity ? positive(values.openingQuantity, "จำนวนหุ้นเดิม", false, 1e8) : null;
      if (values.priceUSD) {
        next.quotes[symbol] = { priceUSD: positive(values.priceUSD, "ราคาประเมิน USD", false, 1e7), date: date(values.date) };
      } else {
        delete next.quotes[symbol];
      }
      delete next.manualValues?.[symbol];
      message = `บันทึกข้อมูล ${symbol} แล้ว`;
    } else if (action === "return") {
      const symbol = ticker(form.dataset.symbol);
      const asset = calculate(state).assets.find((item) => item.symbol === symbol);
      if (!asset) throw new Error("ไม่พบหุ้นนี้ในพอร์ต");
      next.manualValues ??= {};
      if (event.submitter?.hasAttribute("data-reset-return")) {
        delete next.manualValues[symbol];
      } else {
        next.manualValues[symbol] = valuationForReturn(asset.costTHB, state.fx, values.percent);
      }
      message = `อัปเดตผลตอบแทน ${symbol} แล้ว`;
    } else if (action === "delete") {
      const removed = next.trades.find((item) => item.id === form.dataset.id);
      next.trades = next.trades.filter((item) => item.id !== form.dataset.id);
      if (removed) delete next.manualValues?.[removed.symbol];
      message = "ลบรายการซื้อแล้ว";
    } else if (action === "import") {
      if (!form.importData?.result.count) return;
      if (state !== form.importData.sourceState) throw new Error("พอร์ตมีการเปลี่ยนแปลง กรุณาเลือกไฟล์อีกครั้ง");
      save(form.importData.result.state);
    }
    if (action !== "import") save(next);
    dialog.close();
    toast(action === "import" ? "นำเข้าพอร์ตสำเร็จ" : message);
  } catch (error) {
    showError(error.message);
  }
});

dialog.addEventListener("close", () => { importRequest += 1; });
$("ticker-search").addEventListener("input", () => renderAssets(calculate(state).assets));
$("sort-assets").addEventListener("change", () => renderAssets(calculate(state).assets));
$("toggle-values").addEventListener("click", () => {
  try { save({ ...state, hidden: !state.hidden }); }
  catch (error) { toast(error.message); }
});
window.addEventListener("storage", (event) => {
  if (event.key !== storageKey || event.newValue === savedRaw || dialog.open) return;
  try {
    state = event.newValue ? normalize(JSON.parse(event.newValue)) : defaultState();
    savedRaw = event.newValue;
    render();
  } catch {
    toast("อ่านข้อมูลจากอีกแท็บไม่สำเร็จ");
  }
});

render();
if (startupNotice) toast(startupNotice);
