import { getSupabase } from "./src/supabaseClient.js";
import {
  saveTool,
  deleteTool,
  submitInventoryAction
} from "./src/lineClient.js";
import { initializeLiff, getDeepLinkedToolId } from "./src/liff.js";

window.__TOOL_APP_MODULE_LOADED__ = true;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const localDate = (date = new Date()) => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Taipei"
}).format(date);
const num = (value) => new Intl.NumberFormat("zh-TW", {
  maximumFractionDigits: 2
}).format(Number(value) || 0);
const money = (value) => new Intl.NumberFormat("zh-TW", {
  style: "currency",
  currency: "TWD",
  maximumFractionDigits: 2
}).format(Number(value) || 0);
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
})[char]);

const state = {
  tools: [],
  issues: [],
  user: null,
  profile: null,
  config: null,
  qrSelectedId: ""
};

const typeName = (type) => ({ holder: "刀桿", insert: "刀片", drill: "鑽頭" })[type] || "刀具";
const unitName = (type) => type === "insert" ? "片" : "支";
const actionName = (action) => ({ out: "領料", return: "退庫", scrap: "報廢" })[action] || action;
const toolById = (id) => state.tools.find((tool) => tool.id === id);
const toolsOf = (type) => state.tools.filter((tool) => tool.type === type);
const empty = (message) => `<div class="empty-state">${message}</div>`;

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function setLoading(message) {
  $("#loading-message").textContent = message;
}

function showStartupError(message) {
  setLoading(message);
  $("#loading-screen").classList.add("error");
  $("#loading-help").hidden = false;
}

function openModal(id) {
  const modal = $(`#${id}`);
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
}

function closeModals() {
  $$(".modal").forEach((modal) => {
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
  });
}

function switchView(view) {
  const labels = {
    dashboard: ["總覽儀表板", "現場庫存與領用狀況"],
    holders: ["刀桿管理", "刀桿主檔"],
    inserts: ["刀片管理", "刀片庫存與安全存量"],
    drills: ["鑽頭管理", "鑽頭與研磨狀態"],
    issues: ["領退料紀錄", "工單領料、退庫與報廢"],
    qr: ["QR Code 管理", "刀具標籤與快速作業"]
  };
  $$(".view").forEach((element) => {
    element.classList.toggle("active", element.id === `${view}-view`);
  });
  $$(".nav-item").forEach((button) => button.classList.toggle("active", button.dataset.view === view));
  $$(".mobile-nav-item").forEach((button) => {
    button.classList.toggle("active", button.dataset.mobileView === view);
  });
  $("#breadcrumb").textContent = labels[view][0];
  $("#page-title").textContent = labels[view][1];
  $(".sidebar").classList.remove("open");
}

async function loadData() {
  const supabase = await getSupabase();
  const [toolsResult, issuesResult] = await Promise.all([
    supabase.from("tools").select("*").order("type").order("code"),
    supabase
      .from("issues")
      .select("*, tools(id, type, code)")
      .order("occurred_at", { ascending: false })
      .limit(1000)
  ]);
  if (toolsResult.error) throw toolsResult.error;
  if (issuesResult.error) throw issuesResult.error;
  state.tools = toolsResult.data;
  state.issues = issuesResult.data;
  renderAll();
}

function renderUser() {
  $("#user-name").textContent = state.user.display_name;
  $("#user-role").textContent = state.user.role === "admin" ? "系統管理員" : "員工";
  $("#user-picture").src = state.profile.pictureUrl || "長陞工業有限公司_Logo.png";
  $$(".admin-only").forEach((element) => {
    element.hidden = state.user.role !== "admin";
  });
}

function renderDashboard() {
  $("#today-label").textContent = new Intl.DateTimeFormat("zh-TW", {
    dateStyle: "full",
    timeZone: "Asia/Taipei"
  }).format(new Date());
  $("#stat-items").textContent = state.tools.length;
  $("#stat-today").textContent = state.issues.filter((issue) =>
    localDate(new Date(issue.occurred_at)) === localDate()
  ).length;

  const low = state.tools.filter((tool) =>
    ["insert", "drill"].includes(tool.type)
    && Number(tool.stock) <= Number(tool.safety_stock)
  );
  const regrind = toolsOf("drill").filter((tool) => ["待研磨", "報廢"].includes(tool.status));
  $("#stat-low").textContent = low.length;
  $("#stat-regrind").textContent = regrind.length;
  $("#dashboard-stock").innerHTML = low.length
    ? low.slice(0, 5).map((tool) => `
      <div class="stack-row">
        <span class="status-icon warning">!</span>
        <div><strong>${esc(tool.code)}</strong><small>${esc(tool.location || "未設定儲位")} · 安全庫存 ${num(tool.safety_stock)}</small></div>
        <b>庫存 ${num(tool.stock)}</b>
      </div>`).join("")
    : empty("目前沒有低庫存品項");

  $("#dashboard-issues").innerHTML = state.issues.length
    ? state.issues.slice(0, 5).map((issue) => `
      <div class="stack-row">
        <span class="status-icon normal">${actionName(issue.action)[0]}</span>
        <div><strong>${esc(issue.work_order)} · ${esc(issue.tools?.code || "已刪除刀具")}</strong>
        <small>${formatDateTime(issue.occurred_at)} · ${esc(issue.machine || "未填機台")} · ${esc(issue.operator_display_name)}</small></div>
        <b>${issue.action === "return" ? "+" : "-"}${num(issue.quantity)} ${unitName(issue.tools?.type)}</b>
      </div>`).join("")
    : empty("目前沒有領退料紀錄");
}

function filteredTools(type, searchSelector) {
  const keyword = ($(searchSelector)?.value || "").trim().toLowerCase();
  return toolsOf(type).filter((tool) =>
    Object.values(tool).join(" ").toLowerCase().includes(keyword)
  );
}

function actionCell(tool) {
  const adminActions = state.user.role === "admin"
    ? `<button data-item-action="edit" data-id="${tool.id}">編輯</button>
       <button data-item-action="delete" data-id="${tool.id}">刪除</button>`
    : "";
  return `<td class="actions">
    <button data-item-action="issue" data-id="${tool.id}">領退料</button>
    <button data-item-action="qr" data-id="${tool.id}">QR</button>
    ${adminActions}
  </td>`;
}

function renderHolders() {
  const rows = filteredTools("holder", "#holder-search");
  $("#holder-count").textContent = `${rows.length} 項`;
  $("#holder-list").innerHTML = rows.length ? rows.map((tool) => `<tr>
    <td><strong>${esc(tool.code)}</strong></td>
    <td>${esc(tool.name || "—")}</td>
    <td>${esc(tool.brand || "—")}<small>${esc(tool.spec || "—")}</small></td>
    <td><span class="badge ${tool.status === "報廢" ? "bad" : "good"}">${esc(tool.status)}</span></td>
    <td>${num(tool.stock)} 支</td><td>${esc(tool.location || "—")}</td>${actionCell(tool)}
  </tr>`).join("") : `<tr><td colspan="7">${empty("沒有刀桿資料")}</td></tr>`;
}

function renderInserts() {
  const rows = filteredTools("insert", "#insert-search");
  $("#insert-count").textContent = `${rows.length} 項`;
  $("#insert-list").innerHTML = rows.length ? rows.map((tool) => `<tr>
    <td><div class="tool-code-cell">${insertPreview(tool)}<strong>${esc(tool.code)}</strong></div></td>
    <td>${esc(tool.brand || "—")}<small>${esc(tool.material || "—")}</small></td>
    <td>${esc(tool.work_material || "—")}</td><td>${money(tool.price)}</td>
    <td><strong class="${Number(tool.stock) <= Number(tool.safety_stock) ? "text-danger" : ""}">${num(tool.stock)} / ${num(tool.safety_stock)} 片</strong></td>
    <td>${esc(tool.location || "—")}</td>${actionCell(tool)}
  </tr>`).join("") : `<tr><td colspan="7">${empty("沒有刀片資料")}</td></tr>`;
}

function insertPreview(tool) {
  if (!tool.image_url) {
    return `<span class="tool-preview placeholder">I</span>`;
  }
  return `<img class="tool-preview" src="${esc(tool.image_url)}" alt="${esc(tool.code)} 預覽圖" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'tool-preview placeholder',textContent:'I'}))">`;
}

function renderDrills() {
  const rows = filteredTools("drill", "#drill-search");
  $("#drill-count").textContent = `${rows.length} 項`;
  $("#drill-list").innerHTML = rows.length ? rows.map((tool) => `<tr>
    <td><strong>${esc(tool.code)}</strong></td><td>${esc(tool.spec || "—")}</td>
    <td>${esc(tool.material || "—")}</td>
    <td>${num(tool.regrinds)}${tool.max_regrinds ? ` / ${num(tool.max_regrinds)} 次` : " 次"}</td>
    <td><span class="badge ${tool.status === "報廢" ? "bad" : tool.status === "待研磨" ? "warn" : "good"}">${esc(tool.status)}</span></td>
    <td><strong class="${Number(tool.stock) <= Number(tool.safety_stock) ? "text-danger" : ""}">${num(tool.stock)} / ${num(tool.safety_stock)} 支</strong></td>
    <td>${esc(tool.location || "—")}</td>${actionCell(tool)}
  </tr>`).join("") : `<tr><td colspan="8">${empty("沒有鑽頭資料")}</td></tr>`;
}

function formatDateTime(value) {
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(new Date(value));
}

function renderIssues() {
  const keyword = ($("#issue-search").value || "").trim().toLowerCase();
  const action = $("#issue-filter").value;
  const rows = state.issues.filter((issue) => {
    const haystack = [
      issue.work_order, issue.product, issue.machine, issue.operator_display_name, issue.tools?.code
    ].join(" ").toLowerCase();
    return (!action || issue.action === action) && haystack.includes(keyword);
  });
  $("#issue-count").textContent = `${rows.length} 筆`;
  $("#issue-list").innerHTML = rows.length ? rows.map((issue) => `<tr>
    <td>${formatDateTime(issue.occurred_at)}</td>
    <td><strong>${esc(issue.work_order)}</strong><small>${esc(issue.product || "—")}</small></td>
    <td>${esc(issue.machine || "—")}</td><td>${esc(issue.operator_display_name)}</td>
    <td><strong>${esc(issue.tools?.code || "已刪除刀具")}</strong><small>${typeName(issue.tools?.type)}</small></td>
    <td><span class="badge ${issue.action}">${actionName(issue.action)}</span></td>
    <td>${issue.action === "return" ? "+" : "-"}${num(issue.quantity)} ${unitName(issue.tools?.type)}</td>
    <td>${esc(issue.note || "—")}</td>
  </tr>`).join("") : `<tr><td colspan="8">${empty("沒有符合條件的作業紀錄")}</td></tr>`;
}

function qrPayload(tool) {
  return `https://liff.line.me/${encodeURIComponent(state.config.liffId)}?toolId=${encodeURIComponent(tool.id)}`;
}

function qrImage(tool, size = 180) {
  return `https://quickchart.io/qr?size=${size}&margin=1&text=${encodeURIComponent(qrPayload(tool))}`;
}

function renderQr() {
  const keyword = ($("#qr-search").value || "").trim().toLowerCase();
  const selectedType = $("#qr-filter").value;
  const rows = state.tools.filter((tool) =>
    (!selectedType || tool.type === selectedType)
    && `${tool.code} ${tool.location || ""}`.toLowerCase().includes(keyword)
  );
  $("#qr-list").innerHTML = rows.length ? rows.map((tool) => `<article class="qr-card">
    <img src="${qrImage(tool)}" alt="${esc(tool.code)} QR Code">
    <span>${typeName(tool.type)}</span><h3>${esc(tool.code)}</h3>
    <p>庫存<strong>${num(tool.stock)} ${unitName(tool.type)}</strong></p>
    <p>儲位<strong>${esc(tool.location || "未設定")}</strong></p>
    <div><button class="btn secondary qr-open" data-id="${tool.id}">開啟作業</button><button class="text-btn print-qr" data-id="${tool.id}">列印標籤</button></div>
  </article>`).join("") : empty("沒有符合條件的刀具");
}

function renderAll() {
  renderDashboard();
  renderHolders();
  renderInserts();
  renderDrills();
  renderIssues();
  renderQr();
}

function openItemForm(type, tool = null) {
  $("#item-form").reset();
  $("#item-id").value = tool?.id || "";
  $("#item-type").value = type;
  $("#item-modal-title").textContent = `${tool ? "編輯" : "新增"}${typeName(type)}`;
  $$(".holder-field, .insert-field, .drill-field").forEach((element) => {
    element.classList.add("field-hidden");
  });
  $$(`.${type}-field`).forEach((element) => element.classList.remove("field-hidden"));

  const fields = {
    code: "item-code",
    name: "item-name",
    brand: "item-brand",
    spec: "item-spec",
    material: "item-material",
    work_material: "item-work-material",
    image_url: "item-image-url",
    price: "item-price",
    stock: "item-stock",
    safety_stock: "item-safety",
    location: "item-location",
    status: "item-status",
    regrinds: "item-regrinds",
    max_regrinds: "item-max-regrinds"
  };
  Object.entries(fields).forEach(([key, id]) => {
    $(`#${id}`).value = tool?.[key] ?? "";
  });
  if (!tool) {
    $("#item-stock").value = 0;
    $("#item-safety").value = type === "insert" ? 20 : 0;
    $("#item-status").value = "可使用";
  }
  openModal("item-modal");
}

function refreshIssueTools(selectedId = "") {
  const type = $("#issue-tool-type").value;
  const tools = toolsOf(type).filter((tool) => tool.status !== "報廢");
  $("#issue-tool").innerHTML = tools.map((tool) =>
    `<option value="${tool.id}">${esc(tool.code)}（庫存 ${num(tool.stock)}）</option>`
  ).join("");
  if (selectedId) $("#issue-tool").value = selectedId;
  updateIssueStockHint();
}

function updateIssueStockHint() {
  const tool = toolById($("#issue-tool").value);
  $("#issue-stock-hint").textContent = tool
    ? `目前庫存 ${num(tool.stock)} ${unitName(tool.type)}，儲位 ${tool.location || "未設定"}`
    : "此類型目前沒有可用刀具";
}

function openIssueForm(toolId = "", action = "out") {
  const tool = toolById(toolId);
  $("#issue-form").reset();
  $("#issue-date").value = localDate();
  $("#issue-action").value = action;
  $("#issue-person").value = state.user.display_name;
  $("#issue-qty").value = 1;
  $("#issue-tool-type").value = tool?.type || "insert";
  refreshIssueTools(toolId);
  if (action === "scrap") $("#issue-work-order").value = "報廢";
  openModal("issue-modal");
}

function openQrDetail(id) {
  const tool = toolById(id);
  if (!tool) return;
  state.qrSelectedId = id;
  $("#qr-detail-code").textContent = tool.code;
  $("#qr-detail-body").innerHTML = `
    <img src="${qrImage(tool, 220)}" alt="${esc(tool.code)} QR Code">
    <div><span>${typeName(tool.type)}</span>
      <p>庫存<strong>${num(tool.stock)} ${unitName(tool.type)}</strong></p>
      <p>儲位<strong>${esc(tool.location || "未設定")}</strong></p>
    </div>`;
  openModal("qr-modal");
}

function printQrLabel(id) {
  const tool = toolById(id);
  if (!tool) return;
  const popup = window.open("", "_blank", "width=480,height=620");
  popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(tool.code)}</title>
    <style>body{font-family:Arial,sans-serif;text-align:center;padding:35px}img{width:260px}h1{font-size:22px}p{font-size:18px;margin:8px}</style>
    </head><body><img src="${qrImage(tool, 300)}"><h1>${esc(tool.code)}</h1>
    <p>${typeName(tool.type)} · 庫存 ${num(tool.stock)} ${unitName(tool.type)}</p>
    <p>儲位：${esc(tool.location || "未設定")}</p>
    <script>onload=()=>setTimeout(()=>print(),500)<\/script></body></html>`);
  popup.document.close();
}

$("#item-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const id = $("#item-id").value;
  const payload = {
    ...(id ? { id } : {}),
    type: $("#item-type").value,
    code: $("#item-code").value.trim(),
    name: $("#item-name").value.trim() || null,
    brand: $("#item-brand").value.trim() || null,
    spec: $("#item-spec").value.trim() || null,
    material: $("#item-material").value.trim() || null,
    work_material: $("#item-work-material").value.trim() || null,
    image_url: $("#item-image-url").value.trim() || null,
    price: Number($("#item-price").value) || 0,
    stock: Number($("#item-stock").value) || 0,
    safety_stock: Number($("#item-safety").value) || 0,
    location: $("#item-location").value.trim() || null,
    status: $("#item-status").value || "可使用",
    regrinds: Number($("#item-regrinds").value) || 0,
    max_regrinds: Number($("#item-max-regrinds").value) || 0
  };

  try {
    await saveTool(payload, Boolean(id));
    closeModals();
    await loadData();
    showToast(`${typeName(payload.type)}資料已儲存`);
  } catch (error) {
    showToast(error.message);
  }
});

$("#issue-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const action = $("#issue-action").value;
  const tool = toolById($("#issue-tool").value);
  const quantity = Number($("#issue-qty").value);
  if (!tool) return showToast("請選擇刀具");
  if (action !== "return" && quantity > Number(tool.stock)) {
    return showToast(`庫存不足，目前只有 ${num(tool.stock)} ${unitName(tool.type)}`);
  }

  try {
    const response = await submitInventoryAction({
      action,
      quantity,
      toolId: tool.id,
      workOrder: $("#issue-work-order").value.trim(),
      product: $("#issue-product").value.trim(),
      machine: $("#issue-machine").value.trim(),
      note: $("#issue-note").value.trim()
    });
    closeModals();
    await loadData();
    showToast(`${actionName(action)}完成，目前庫存 ${num(response.result.new_stock)}`);
  } catch (error) {
    showToast(error.message);
  }
});

document.addEventListener("click", async (event) => {
  const addButton = event.target.closest(".add-item");
  if (addButton) openItemForm(addButton.dataset.type);

  const actionButton = event.target.closest("[data-item-action]");
  if (actionButton) {
    const tool = toolById(actionButton.dataset.id);
    if (!tool) return;
    const action = actionButton.dataset.itemAction;
    if (action === "edit") openItemForm(tool.type, tool);
    if (action === "issue") openIssueForm(tool.id);
    if (action === "qr") openQrDetail(tool.id);
    if (action === "delete" && window.confirm(`確定刪除 ${tool.code}？`)) {
      try {
        await deleteTool(tool.id);
        await loadData();
        showToast("刀具資料已刪除");
      } catch (error) {
        showToast(error.message.includes("foreign key") ? "此刀具有領退料紀錄，不能刪除" : error.message);
      }
    }
  }

  const qrOpen = event.target.closest(".qr-open");
  if (qrOpen) openQrDetail(qrOpen.dataset.id);
  const printButton = event.target.closest(".print-qr");
  if (printButton) printQrLabel(printButton.dataset.id);
});

$$(".nav-item").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.view)));
$$(".mobile-nav-item").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.mobileView)));
$$(".go-view").forEach((button) => button.addEventListener("click", () => switchView(button.dataset.target)));
$$(".close-modal").forEach((button) => button.addEventListener("click", closeModals));
$$(".modal").forEach((modal) => modal.addEventListener("click", (event) => {
  if (event.target === modal) closeModals();
}));
$(".mobile-menu").addEventListener("click", () => $(".sidebar").classList.toggle("open"));
$("#quick-issue").addEventListener("click", () => openIssueForm());
$(".open-issue").addEventListener("click", () => openIssueForm());
$("#issue-tool-type").addEventListener("change", () => refreshIssueTools());
$("#issue-tool").addEventListener("change", updateIssueStockHint);
["holder", "insert", "drill", "issue", "qr"].forEach((name) => {
  $(`#${name}-search`)?.addEventListener("input", renderAll);
});
$("#issue-filter").addEventListener("change", renderIssues);
$("#qr-filter").addEventListener("change", renderQr);
$$(".qr-action").forEach((button) => button.addEventListener("click", () => {
  const id = state.qrSelectedId;
  closeModals();
  openIssueForm(id, button.dataset.action);
}));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeModals();
});

async function start() {
  try {
    setLoading("初始化 LINE LIFF...");
    const liffSession = await initializeLiff(setLoading);
    if (!liffSession) return;
    state.user = liffSession.user;
    state.profile = liffSession.profile;
    state.config = liffSession.config;
    renderUser();

    setLoading("載入 Supabase 資料...");
    await loadData();
    $("#loading-screen").classList.add("hidden");

    const toolId = getDeepLinkedToolId();
    if (toolId && toolById(toolId)) {
      switchView("issues");
      openIssueForm(toolId);
    }
  } catch (error) {
    console.error(error);
    showStartupError(error.message);
  }
}

start();
