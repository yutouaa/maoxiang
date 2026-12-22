/** 把文案里的 {name} 之类占位符换掉。浏览器端与服务端共用。 */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (all, key: string) => (key in values ? String(values[key]) : all))
}
