import { mkdir, readdir, readFile, writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";

const DATA_DIR = join(process.cwd(), "data", "orders");
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

await mkdir(DATA_DIR, { recursive: true });

function pathFor(id) {
  return join(DATA_DIR, `${id}.json`);
}

export async function saveOrder(order) {
  await writeFile(pathFor(order.id), JSON.stringify(order, null, 2));
  return order;
}

export async function getOrder(id) {
  try {
    const raw = await readFile(pathFor(id), "utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function deleteOrder(id) {
  try {
    await unlink(pathFor(id));
  } catch {
    /* ignore */
  }
}

export async function pruneOrders() {
  const now = Date.now();
  let files = [];
  try {
    files = await readdir(DATA_DIR);
  } catch {
    return;
  }
  await Promise.all(
    files
      .filter((f) => f.endsWith(".json"))
      .map(async (file) => {
        try {
          const raw = await readFile(join(DATA_DIR, file), "utf8");
          const order = JSON.parse(raw);
          if (now - (order.createdAt || 0) > MAX_AGE_MS) {
            await unlink(join(DATA_DIR, file));
          }
        } catch {
          /* ignore */
        }
      })
  );
}
