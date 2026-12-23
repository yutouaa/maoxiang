import type { SpeciesCopy } from "../copy/schema";

/**
 * 结果页（ResultView）用到的文案：result、pet，以及输入页里选照片那两块（photo、photoErrors）。
 * 服务端页面只把这几块传给浏览器；首页、输入页其余部分、信息页、古籍的文案不进结果页的 HTML。
 * 完整的 SpeciesCopy 结构上兼容这个类型，测试里可以直接传。
 */
export type ResultViewCopy = Pick<SpeciesCopy, "result" | "pet"> & { input: Pick<SpeciesCopy["input"], "photo" | "photoErrors"> };

export function pickResultCopy(copy: SpeciesCopy): ResultViewCopy {
  return { result: copy.result, pet: copy.pet, input: { photo: copy.input.photo, photoErrors: copy.input.photoErrors } };
}
