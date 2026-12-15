import { healthResponse } from "@/lib/platform/health";

// 健康检查（存活与就绪合一）：见 lib/platform/health.ts 与 docs/platform.md
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return healthResponse(req);
}
