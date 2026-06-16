const { getAdminClient } = require("../_lib/supabase");
const { getVerifiedLineProfile } = require("../_lib/line");
const { ensureUser, recordInventoryAction } = require("../_lib/inventory");

module.exports = async function handler(request, response) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    return response.status(405).json({ error: "Method not allowed" });
  }

  try {
    const token = String(request.headers.authorization || "").replace(/^Bearer\s+/i, "");
    const profile = await getVerifiedLineProfile(token);
    const supabase = getAdminClient();
    const user = await ensureUser(supabase, profile);
    const result = await recordInventoryAction(supabase, request.body || {}, user);
    return response.status(201).json({ result });
  } catch (error) {
    return response.status(400).json({ error: error.message });
  }
};

