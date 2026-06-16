let client;
let publicConfig;

export async function getPublicConfig() {
  if (publicConfig) return publicConfig;

  if (window.location.protocol === "file:") {
    throw new Error("系統不能直接雙擊 HTML 開啟，請使用 Vercel 網址或執行 vercel dev。");
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  let response;
  try {
    response = await fetch("/api/config", {
      signal: controller.signal,
      headers: { Accept: "application/json" }
    });
  } catch (error) {
    if (error.name === "AbortError") {
      throw new Error("讀取系統設定逾時，請確認 Vercel API 可以正常運作。");
    }
    throw new Error("無法連接 /api/config，請確認目前是從 Vercel 或 vercel dev 開啟。");
  } finally {
    clearTimeout(timeout);
  }

  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new Error("/api/config 沒有回傳 JSON，請確認不是使用一般靜態網頁伺服器。");
  }

  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "無法載入系統設定");
  publicConfig = data;
  return data;
}

export async function getSupabase() {
  if (client) return client;
  const config = await getPublicConfig();
  if (!window.supabase?.createClient) {
    throw new Error("Supabase SDK 載入失敗，請檢查網路連線或瀏覽器封鎖設定。");
  }
  client = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  return client;
}
