let accessToken = "";

export function setLineAccessToken(token) {
  accessToken = token || "";
}

export async function apiRequest(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...(options.headers || {})
    }
  });

  const data = response.status === 204 ? null : await response.json();
  if (!response.ok) throw new Error(data?.error || "系統操作失敗");
  return data;
}

export function syncLineUser() {
  return apiRequest("/api/users/sync", { method: "POST", body: "{}" });
}

export function saveTool(tool, isUpdate) {
  return apiRequest("/api/tools", {
    method: isUpdate ? "PUT" : "POST",
    body: JSON.stringify(tool)
  });
}

export function deleteTool(id) {
  return apiRequest(`/api/tools?id=${encodeURIComponent(id)}`, { method: "DELETE" });
}

export function submitInventoryAction(payload) {
  return apiRequest("/api/issues/action", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

