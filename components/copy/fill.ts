/** 把文案里的 {key} 占位符换成实际值；缺的键原样保留，便于测试发现 */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => (key in values ? String(values[key]) : whole));
}
