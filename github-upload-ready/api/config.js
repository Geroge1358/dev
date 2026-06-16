module.exports = function handler(request, response) {
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    return response.status(405).json({ error: "Method not allowed" });
  }

  const required = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "LIFF_ID"];
  const missing = required.filter((key) => !process.env[key]);
  if (missing.length) {
    return response.status(500).json({ error: `缺少環境變數：${missing.join(", ")}` });
  }

  response.setHeader("Cache-Control", "public, max-age=300, s-maxage=300");
  return response.json({
    supabaseUrl: process.env.SUPABASE_URL,
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY,
    liffId: process.env.LIFF_ID,
    appBaseUrl: process.env.APP_BASE_URL || ""
  });
};

