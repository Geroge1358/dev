const { getAdminClient } = require("../_lib/supabase");
const { getVerifiedLineProfile } = require("../_lib/line");
const { ensureUser } = require("../_lib/inventory");

async function requireAdmin(request) {
  const token = String(request.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const profile = await getVerifiedLineProfile(token);
  const supabase = getAdminClient();
  const user = await ensureUser(supabase, profile);
  if (user.role !== "admin") throw new Error("只有管理員可以維護刀具主檔");
  return supabase;
}

module.exports = async function handler(request, response) {
  if (!["POST", "PUT", "DELETE"].includes(request.method)) {
    response.setHeader("Allow", "POST, PUT, DELETE");
    return response.status(405).json({ error: "Method not allowed" });
  }

  try {
    const supabase = await requireAdmin(request);
    const payload = request.body || {};

    if (request.method === "POST") {
      const { data, error } = await supabase.from("tools").insert(payload).select().single();
      if (error) throw error;
      return response.status(201).json({ tool: data });
    }

    if (request.method === "PUT") {
      if (!payload.id) throw new Error("缺少刀具 id");
      const { id, created_at, updated_at, ...changes } = payload;
      const { data, error } = await supabase
        .from("tools")
        .update(changes)
        .eq("id", id)
        .select()
        .single();
      if (error) throw error;
      return response.json({ tool: data });
    }

    const id = request.query.id || payload.id;
    if (!id) throw new Error("缺少刀具 id");
    const { error } = await supabase.from("tools").delete().eq("id", id);
    if (error) throw error;
    return response.status(204).end();
  } catch (error) {
    const status = /登入|access token/.test(error.message) ? 401
      : /管理員/.test(error.message) ? 403
        : 400;
    return response.status(status).json({ error: error.message });
  }
};

