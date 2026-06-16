const crypto = require("crypto");

function verifyLineSignature(rawBody, signature) {
  if (!process.env.LINE_CHANNEL_SECRET || !signature) return false;
  const expected = crypto
    .createHmac("sha256", process.env.LINE_CHANNEL_SECRET)
    .update(rawBody)
    .digest("base64");

  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  return actualBuffer.length === expectedBuffer.length
    && crypto.timingSafeEqual(actualBuffer, expectedBuffer);
}

async function lineRequest(path, body) {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) throw new Error("缺少 LINE_CHANNEL_ACCESS_TOKEN");

  const response = await fetch(`https://api.line.me${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    throw new Error(`LINE API ${response.status}: ${await response.text()}`);
  }
}

function replyMessage(replyToken, text) {
  return lineRequest("/v2/bot/message/reply", {
    replyToken,
    messages: [{ type: "text", text: text.slice(0, 5000) }]
  });
}

function pushMessage(to, text) {
  return lineRequest("/v2/bot/message/push", {
    to,
    messages: [{ type: "text", text: text.slice(0, 5000) }]
  });
}

async function getVerifiedLineProfile(accessToken) {
  if (!accessToken) throw new Error("缺少 LINE access token");
  const response = await fetch("https://api.line.me/v2/profile", {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (!response.ok) throw new Error("LINE 登入已失效，請重新開啟 LIFF");
  return response.json();
}

async function getBotUserProfile(userId) {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  const response = await fetch(`https://api.line.me/v2/bot/profile/${encodeURIComponent(userId)}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!response.ok) return { userId, displayName: "LINE 使用者", pictureUrl: null };
  return response.json();
}

module.exports = {
  verifyLineSignature,
  replyMessage,
  pushMessage,
  getVerifiedLineProfile,
  getBotUserProfile
};
