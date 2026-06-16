const { getAdminClient } = require("../_lib/supabase");
const { getVerifiedLineProfile } = require("../_lib/line");
const { ensureUser } = require("../_lib/inventory");

module.exports = async function handler(request, response) {
  if (request.method !== "POST") {
    response.setHeader("Allow", "POST");
    return response.status(405).json({ error: "Method not allowed" });
  }

  try {
    const token = String(request.headers.authorization || "").replace(/^Bearer\s+/i, "");
    const profile = await getVerifiedLineProfile(token);
    const user = await ensureUser(getAdminClient(), profile);
    return response.json({ user, profile });
  } catch (error) {
    return response.status(401).json({ error: error.message });
  }
};

