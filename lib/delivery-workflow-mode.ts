import { getUberDirectTestConfig } from "@/lib/uber-direct";
export type DeliveryWorkflowMode = "mock" | "uber" | "quote";
type Env = Record<string, string | undefined>;

// Production can never activate this test workflow, regardless of env values.
export function getDeliveryWorkflowMode(env: Env = process.env): DeliveryWorkflowMode | null {
  if (env.NODE_ENV !== "development") return null;
  if (env.DELIVERY_TEST_MODE === "mock") return "mock";
  if (!getUberDirectTestConfig(env)) return null;
  return env.DELIVERY_TEST_MODE === "uber" ? "uber" : "quote";
}
export function canCreateTestOrders(mode: DeliveryWorkflowMode | null): mode is "mock" | "uber" {
  return mode === "mock" || mode === "uber";
}
export function canRequestUberSandbox(env: Env = process.env): boolean {
  return getDeliveryWorkflowMode(env) === "uber" && env.UBER_SANDBOX_DISPATCH_ENABLED === "true";
}
