import * as kv from "./kv.js";

const MAX_AGE_SEC = 7 * 24 * 60 * 60;

export async function saveOrder(order) {
  await kv.put("orders", order.id, order, { ttl: MAX_AGE_SEC });
  return order;
}

export function getOrder(id) {
  return kv.get("orders", id);
}

export function deleteOrder(id) {
  return kv.del("orders", id);
}

export async function pruneOrders() {
  const now = Date.now();
  for (const { id, value } of await kv.list("orders")) {
    if (now - (value.createdAt || 0) > MAX_AGE_SEC * 1000) await kv.del("orders", id);
  }
}
