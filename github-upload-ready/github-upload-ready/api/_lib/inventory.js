const { pushMessage } = require("./line");

async function findToolByCode(supabase, code) {
  const { data, error } = await supabase
    .from("tools")
    .select("*")
    .ilike("code", code)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function ensureUser(supabase, profile) {
  const managerId = process.env.LINE_MANAGER_USER_ID;
  const { data: existing, error: findError } = await supabase
    .from("users")
    .select("*")
    .eq("line_user_id", profile.userId)
    .maybeSingle();
  if (findError) throw findError;

  const values = {
    line_user_id: profile.userId,
    display_name: profile.displayName || existing?.display_name || "LINE 使用者",
    picture_url: profile.pictureUrl || existing?.picture_url || null
  };
  if (!existing) values.role = profile.userId === managerId ? "admin" : "employee";

  const { data, error } = await supabase
    .from("users")
    .upsert(values, { onConflict: "line_user_id" })
    .select()
    .single();
  if (error) throw error;
  if (!data.is_active) throw new Error("此員工帳號已停用");
  return data;
}

async function notifyLowStock(supabase, tool, newStock) {
  const managerId = process.env.LINE_MANAGER_USER_ID;
  if (!managerId || !["insert", "drill"].includes(tool.type)) return false;
  if (Number(newStock) > Number(tool.safety_stock)) return false;

  const notificationDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei"
  }).format(new Date());
  const message = `低庫存提醒\n${tool.code}\n目前庫存：${newStock}\n安全庫存：${tool.safety_stock}\n儲位：${tool.location || "未設定"}`;

  const { data, error } = await supabase
    .from("notifications")
    .insert({
      type: "low_stock",
      tool_id: tool.id,
      recipient_line_user_id: managerId,
      notification_date: notificationDate,
      message
    })
    .select()
    .single();

  if (error?.code === "23505") return false;
  if (error) throw error;

  try {
    await pushMessage(managerId, message);
    await supabase.from("notifications").update({
      status: "sent",
      sent_at: new Date().toISOString()
    }).eq("id", data.id);
  } catch (pushError) {
    await supabase.from("notifications").update({
      status: "failed",
      error_message: pushError.message
    }).eq("id", data.id);
    throw pushError;
  }
  return true;
}

async function recordInventoryAction(supabase, payload, user) {
  const tool = payload.toolId
    ? await supabase.from("tools").select("*").eq("id", payload.toolId).single()
    : { data: await findToolByCode(supabase, payload.code), error: null };
  if (tool.error) throw tool.error;
  if (!tool.data) throw new Error(`找不到品號 ${payload.code || payload.toolId}`);

  const { data, error } = await supabase.rpc("record_inventory_action", {
    p_action: payload.action,
    p_quantity: Number(payload.quantity),
    p_work_order: payload.workOrder || "LINE",
    p_product: payload.product || "",
    p_machine: payload.machine || "",
    p_note: payload.note || "",
    p_tool_id: tool.data.id,
    p_user_id: user.id,
    p_operator_line_user_id: user.line_user_id,
    p_operator_display_name: user.display_name
  });
  if (error) throw error;

  const result = data[0];
  let notificationError = null;
  if (result.is_low_stock) {
    try {
      await notifyLowStock(supabase, tool.data, result.new_stock);
    } catch (error) {
      notificationError = error.message;
    }
  }
  return { tool: tool.data, ...result, notificationError };
}

module.exports = {
  findToolByCode,
  ensureUser,
  notifyLowStock,
  recordInventoryAction
};
