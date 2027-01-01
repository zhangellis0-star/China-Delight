import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { canCreateTestOrders, getDeliveryWorkflowMode } from "@/lib/delivery-workflow-mode";
import type { SandboxDeliveryOrder } from "@/lib/delivery-sandbox-types";

const root = path.join(process.cwd(), ".tools");
const file = path.join(root, "delivery-test-orders.json");
const globals = globalThis as typeof globalThis & { __deliverySandboxLock?: Promise<void> };

async function readOrders(): Promise<SandboxDeliveryOrder[]> {
  try {
    const parsed = JSON.parse(await readFile(file, "utf8"));
    if (!Array.isArray(parsed)) throw new Error("Invalid local order store");
    return parsed;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

async function saveOrders(orders: SandboxDeliveryOrder[]) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const temporary = path.join(root, `delivery-test-${randomUUID()}.tmp`);
  await writeFile(temporary, JSON.stringify(orders, null, 2), { mode: 0o600 });
  await rename(temporary, file);
}

// Serializes read/update/write within the single local Next development
// process, including across hot reloads. This is not a production database.
export async function withSandboxOrders<T>(fn: (orders: SandboxDeliveryOrder[]) => Promise<T> | T, write = true): Promise<T> {
  if (!canCreateTestOrders(getDeliveryWorkflowMode())) throw new Error("Sandbox store disabled");
  const previous = globals.__deliverySandboxLock ?? Promise.resolve();
  let release!: () => void;
  globals.__deliverySandboxLock = new Promise<void>((resolve) => { release = resolve; });
  await previous;
  try {
    const orders = await readOrders();
    const result = await fn(orders);
    if (write) await saveOrders(orders);
    return result;
  } finally { release(); }
}
