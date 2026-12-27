const TOKEN_KEY = "sslgenro_token";

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

async function request(path, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(path, {
    credentials: "include",
    ...options,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || data.message || "Request failed.");
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export function signup(payload) {
  return request("/api/auth/signup", { method: "POST", body: JSON.stringify(payload) });
}

export function login(payload) {
  return request("/api/auth/login", { method: "POST", body: JSON.stringify(payload) });
}

export function logout() {
  return request("/api/auth/logout", { method: "POST", body: "{}" });
}

export function me() {
  return request("/api/auth/me");
}

export function createOrder(payload) {
  return request("/api/orders", { method: "POST", body: JSON.stringify(payload) });
}

export function getOrder(id) {
  return request(`/api/orders/${id}`);
}

export function checkOrder(id) {
  return request(`/api/orders/${id}/check`, { method: "POST", body: "{}" });
}

export function issueOrder(id) {
  return request(`/api/orders/${id}/issue`, { method: "POST", body: "{}" });
}

export function listCerts() {
  return request("/api/certs");
}

export function getCert(id) {
  return request(`/api/certs/${id}`);
}

export function revokeCert(id) {
  return request(`/api/certs/${id}/revoke`, { method: "POST", body: "{}" });
}

export function deleteCert(id) {
  return request(`/api/certs/${id}`, { method: "DELETE" });
}

export function saveSettings(payload) {
  return request("/api/settings", { method: "PATCH", body: JSON.stringify(payload) });
}

export function testMail() {
  return request("/api/settings/test-mail", { method: "POST", body: "{}" });
}

export function testDns() {
  return request("/api/settings/test-dns", { method: "POST", body: "{}" });
}

export function siteInfo() {
  return request("/api/site");
}

export function googleStatus() {
  return request("/api/settings/google");
}

export function connectGoogle(payload) {
  return request("/api/settings/google", { method: "POST", body: JSON.stringify(payload) });
}

export function setGoogleEnabled(enabled) {
  return request("/api/settings/google", { method: "PATCH", body: JSON.stringify({ enabled }) });
}

export function confirmEmail(token) {
  return request("/api/auth/confirm", { method: "POST", body: JSON.stringify({ token }) });
}

export function resendConfirm() {
  return request("/api/auth/confirm/resend", { method: "POST", body: "{}" });
}

export function adminRevokeCert(id) {
  return request(`/api/admin/certs/${id}/revoke`, { method: "POST", body: "{}" });
}

export function confirmAccount(userId) {
  return request("/api/admin/confirm", { method: "POST", body: JSON.stringify({ userId }) });
}

export function listApiKeys() {
  return request("/api/keys");
}

export function createApiKey(name) {
  return request("/api/keys", { method: "POST", body: JSON.stringify({ name }) });
}

export function deleteApiKey(id) {
  return request(`/api/keys/${id}`, { method: "DELETE" });
}

export function renewCert(id) {
  return request(`/api/certs/${id}/renew`, { method: "POST", body: "{}" });
}

export function forgotPassword(email) {
  return request("/api/auth/forgot", { method: "POST", body: JSON.stringify({ email }) });
}

export function resetPassword(payload) {
  return request("/api/auth/reset", { method: "POST", body: JSON.stringify(payload) });
}

export function changePassword(payload) {
  return request("/api/auth/password", { method: "POST", body: JSON.stringify(payload) });
}

export function listUsers() {
  return request("/api/admin/users");
}

export function listAllCerts() {
  return request("/api/admin/certs");
}

export function suspendAccount(userId, suspended) {
  return request("/api/admin/suspend", { method: "POST", body: JSON.stringify({ userId, suspended }) });
}

export function listBlocks() {
  return request("/api/admin/blocks");
}

export function addBlock(domain) {
  return request("/api/admin/blocks", { method: "POST", body: JSON.stringify({ domain }) });
}

export function removeBlock(domain) {
  return request("/api/admin/blocks", { method: "DELETE", body: JSON.stringify({ domain }) });
}

export function adminReset(payload) {
  return request("/api/admin/reset", { method: "POST", body: JSON.stringify(payload) });
}
