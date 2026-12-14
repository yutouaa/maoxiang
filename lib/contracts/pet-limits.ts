/**
 * 宠物输入的数值上限。**不依赖 zod、不引任何别的契约模块**：输入页的表单校验只需要这几个数，
 * 从这里取就不会把整套校验器带进浏览器。pet.ts 重新导出，从 `@/lib/contracts` 取到的名字与值不变。
 */
export const MIN_BIRTH_YEAR = 1990;
export const MAX_BIRTH_YEAR = 2100;
export const NAME_MAX_LENGTH = 12;
