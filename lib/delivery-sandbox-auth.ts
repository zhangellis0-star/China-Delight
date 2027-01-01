import { createHmac, timingSafeEqual } from "node:crypto";
import { canCreateTestOrders, getDeliveryWorkflowMode } from "@/lib/delivery-workflow-mode";

export const SANDBOX_ADMIN_COOKIE = "cd_delivery_test_admin";
export const SANDBOX_SESSION_SECONDS = 4 * 60 * 60;
function password() {
  return canCreateTestOrders(getDeliveryWorkflowMode()) ? process.env.DELIVERY_TEST_ADMIN_PASSWORD?.trim() ?? "" : "";
}
function digest(value: string) {
  return createHmac("sha256", password()).update(value).digest("hex");
}
function same(a: string, b: string) {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
export function sandboxAdminConfigured() { return password().length >= 12; }
export function sandboxPasswordMatches(value: unknown) {
  return sandboxAdminConfigured() && typeof value === "string" && value.length <= 256 && same(digest(value), digest(password()));
}
export function signSandboxAdmin(now = Date.now()) {
  const expiry = now + SANDBOX_SESSION_SECONDS * 1000;
  return `${expiry}.${digest(`sandbox:${expiry}`)}`;
}
export function isSandboxAdmin(token: string | undefined, now = Date.now()) {
  if (!sandboxAdminConfigured() || !token) return false;
  const [expiry, signature, extra] = token.split(".");
  if (extra || !signature || !/^\d+$/.test(expiry) || Number(expiry) <= now) return false;
  return same(signature, digest(`sandbox:${expiry}`));
}
