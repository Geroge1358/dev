const express = require("express");
const { getAdminClient } = require("../_lib/supabase");
const {
  verifyLineSignature,
  replyMessage,
  getBotUserProfile
} = require("../_lib/line");
const {
  findToolByCode,
  ensureUser,
  recordInventoryAction
} = require("../_lib/inventory");

const app = express();

app.post("/api/line/webhook", express.raw({ type: "*/*" }), async (request, response) => {
  const rawBody = Buffer.isBuffer(request.body) ? request.body : Buffer.from(request.body || "");
  const signature = request.get("x-line-signature");

  if (!verifyLineSignature(rawBody, signature)) {
    return response.status(401).send("Invalid signature");
  }

  let body;
  try {
    body = JSON.parse(rawBody.toString("utf8"));
  } catch {
    return response.status(400).send("Invalid JSON");
  }

  try {
    await Promise.all((body.events || []).map(handleEvent));
    return response.status(200).json({ ok: true });
  } catch (error) {
    console.error("LINE webhook error", error);
    return response.status(500).json({ error: "Webhook processing failed" });
  }
});

async function handleEvent(event) {
  if (event.type !== "message" || event.message?.type !== "text" || !event.replyToken) return;

  const text = event.message.text.trim().replace(/\s+/g, " ");
  const userId = event.source?.userId;
  if (!userId) return replyMessage(event.replyToken, "目前只支援一對一聊天操作。");

  try {
    const supabase = getAdminClient();
    const stockMatch = text.match(/^(?:查庫存|庫存)\s+(\S+)$/i);
    if (stockMatch) {
      const tool = await findToolByCode(supabase, stockMatch[1]);
      const message = tool
        ? `${tool.code}\n庫存：${tool.stock}\n安全庫存：${tool.safety_stock}\n儲位：${tool.location || "未設定"}\n狀態：${tool.status}`
        : `找不到品號 ${stockMatch[1]}`;
      return replyMessage(event.replyToken, message);
    }

    const actionMatch = text.match(/^(領料|退庫|報廢)\s+(\S+)\s+([0-9]+(?:\.[0-9]+)?)(?:\s+(.+))?$/);
    if (!actionMatch) {
      return replyMessage(event.replyToken,
        "可用指令：\n查庫存 CNMG120408\n領料 CNMG120408 10 工單A123\n退庫 CNMG120408 2 工單A123\n報廢 CNMG120408 1 崩刀");
    }

    const [, command, code, quantity, tail = ""] = actionMatch;
    const action = { 領料: "out", 退庫: "return", 報廢: "scrap" }[command];
    const profile = await getBotUserProfile(userId);
    const user = await ensureUser(supabase, profile);
    const result = await recordInventoryAction(supabase, {
      action,
      code,
      quantity,
      workOrder: action === "scrap" ? "LINE-報廢" : (tail || "LINE"),
      note: action === "scrap" ? tail : ""
    }, user);

    const sign = action === "return" ? "+" : "-";
    return replyMessage(
      event.replyToken,
      `${command}完成\n${result.tool.code} ${sign}${quantity}\n目前庫存：${result.new_stock}\n操作人員：${user.display_name}`
    );
  } catch (error) {
    return replyMessage(event.replyToken, `操作失敗：${error.message}`);
  }
}

module.exports = app;

