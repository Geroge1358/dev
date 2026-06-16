const { getAdminClient } = require("../_lib/supabase");
const { pushMessage } = require("../_lib/line");

function taipeiDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei" }).format(date);
}

function summarizeIssues(rows, action) {
  const selected = rows.filter((row) => row.action === action);
  if (!selected.length) return "無";
  return selected
    .slice(0, 20)
    .map((row) => `${row.tools?.code || "未知品號"} x ${row.quantity}（${row.operator_display_name}）`)
    .join("\n");
}

module.exports = async function handler(request, response) {
  const expected = process.env.CRON_SECRET;
  if (expected && request.headers.authorization !== `Bearer ${expected}`) {
    return response.status(401).json({ error: "Unauthorized" });
  }

  const managerId = process.env.LINE_MANAGER_USER_ID;
  if (!managerId) return response.status(500).json({ error: "缺少 LINE_MANAGER_USER_ID" });

  const date = taipeiDate();
  const start = new Date(`${date}T00:00:00+08:00`).toISOString();
  const end = new Date(`${date}T23:59:59.999+08:00`).toISOString();
  const supabase = getAdminClient();

  try {
    const [lowResult, issueResult, sentResult] = await Promise.all([
      supabase
        .from("tools")
        .select("code, stock, safety_stock, location")
        .in("type", ["insert", "drill"])
        .order("stock"),
      supabase
        .from("issues")
        .select("action, quantity, operator_display_name, tools(code)")
        .gte("occurred_at", start)
        .lte("occurred_at", end)
        .order("occurred_at"),
      supabase
        .from("notifications")
        .select("id")
        .eq("type", "daily_report")
        .eq("recipient_line_user_id", managerId)
        .eq("notification_date", date)
        .maybeSingle()
    ]);
    if (lowResult.error) throw lowResult.error;
    if (issueResult.error) throw issueResult.error;
    if (sentResult.error) throw sentResult.error;
    if (sentResult.data) return response.json({ ok: true, skipped: "already_sent" });

    const low = lowResult.data.filter((tool) => Number(tool.stock) <= Number(tool.safety_stock));
    const lowText = low.length
      ? low.slice(0, 30).map((tool) =>
        `${tool.code}：${tool.stock}/${tool.safety_stock}（${tool.location || "未設定"}）`
      ).join("\n")
      : "無";
    const message = [
      `刀具庫存日報 ${date}`,
      "",
      "【低庫存品項】",
      lowText,
      "",
      "【今日領料】",
      summarizeIssues(issueResult.data, "out"),
      "",
      "【今日退庫】",
      summarizeIssues(issueResult.data, "return"),
      "",
      "【今日報廢】",
      summarizeIssues(issueResult.data, "scrap")
    ].join("\n");

    const { data: notification, error: insertError } = await supabase
      .from("notifications")
      .insert({
        type: "daily_report",
        recipient_line_user_id: managerId,
        notification_date: date,
        message
      })
      .select()
      .single();
    if (insertError?.code === "23505") return response.json({ ok: true, skipped: "already_sent" });
    if (insertError) throw insertError;

    try {
      await pushMessage(managerId, message);
      await supabase.from("notifications").update({
        status: "sent",
        sent_at: new Date().toISOString()
      }).eq("id", notification.id);
    } catch (pushError) {
      await supabase.from("notifications").update({
        status: "failed",
        error_message: pushError.message
      }).eq("id", notification.id);
      throw pushError;
    }

    return response.json({ ok: true, date, lowStockCount: low.length });
  } catch (error) {
    console.error("Daily report error", error);
    return response.status(500).json({ error: error.message });
  }
};

