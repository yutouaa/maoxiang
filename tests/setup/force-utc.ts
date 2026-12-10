// 验收 5：服务器时区为 UTC 时排盘测试仍须通过。
// globalSetup 运行在主进程，worker 继承这里设置的环境变量。
export default function setup(): void {
  process.env.TZ = "UTC";
}
