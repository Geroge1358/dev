import { getPublicConfig } from "./supabaseClient.js";
import { setLineAccessToken, syncLineUser } from "./lineClient.js";

function withTimeout(promise, milliseconds, message) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), milliseconds);
    })
  ]).finally(() => clearTimeout(timer));
}

export async function initializeLiff(onStatus = () => {}) {
  const config = await getPublicConfig();

  if (!window.liff) {
    throw new Error("LIFF SDK 載入失敗，請檢查網路連線或瀏覽器封鎖設定。");
  }

  // LINE 規範要求 LIFF 頁面每次開啟都呼叫 liff.init()。
  await withTimeout(
    window.liff.init({
      liffId: config.liffId,
      withLoginOnExternalBrowser: true
    }),
    15000,
    "LIFF 初始化逾時，請確認 LIFF_ID 與 Endpoint URL 設定正確。"
  );

  if (!window.liff.isLoggedIn()) {
    onStatus("正在前往 LINE 登入...");
    window.liff.login();
    return null;
  }

  const accessToken = window.liff.getAccessToken();
  if (!accessToken) throw new Error("無法取得 LINE 登入憑證");
  setLineAccessToken(accessToken);

  const [profile, syncResult] = await Promise.all([
    window.liff.getProfile(),
    syncLineUser()
  ]);

  return {
    profile,
    user: syncResult.user,
    config
  };
}

export function getDeepLinkedToolId() {
  const params = new URLSearchParams(window.location.search);
  if (params.get("toolId")) return params.get("toolId");

  const liffState = params.get("liff.state");
  if (!liffState) return "";
  const stateParams = new URLSearchParams(liffState.replace(/^\?/, ""));
  return stateParams.get("toolId") || "";
}
