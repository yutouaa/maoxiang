// 冒烟检查清单：整站启动后逐条请求。各线程的页面和接口落地后，往这里加一行即可。
// 字段：name 显示名；path 请求路径；status 允许的状态码（数字或数组）；
//       type 响应 Content-Type 需要包含的片段（可选）；contains 响应正文需要包含的文字（可选）。
export const CHECKS = [
  { name: '首页', path: '/', status: 200, type: 'text/html', contains: '<html' },
  // 页面：输入页、两个信息页（路由按物种分，文案在各物种的 copy.json 里）
  { name: '输入页', path: '/cat', status: 200, type: 'text/html', contains: '起盘' },
  { name: '关于页', path: '/cat/about', status: 200, type: 'text/html' },
  { name: '说明页', path: '/cat/legal', status: 200, type: 'text/html' },
  { name: '不存在的物种', path: '/none', status: 404 },
  // 出图路由已挂上：编号格式不对时回 404，不能是 500，也不能是页面
  { name: '出图路由（坏编号）', path: '/api/none/card/not-an-id.png', status: [400, 404] },
  // 健康检查：运行时与存储都通；请求 id 由 proxy 写进响应头
  { name: '健康检查', path: '/api/health', status: 200, type: 'application/json', contains: '"status":"ok"', header: ['x-request-id', '-'] },
  { name: '页面带请求 id', path: '/cat', status: 200, header: ['x-request-id', '-'] },
  // 安全响应头（CSP）在位
  { name: '首页带 CSP', path: '/', status: 200, header: ['content-security-policy', "default-src 'self'"] },
]
