/**
 * 站点级常量：品牌名与跨物种通用的短句。
 * 与物种有关的文案一律放 species/<id>/copy.json，不要写在这里。
 */
export const SITE_NAME = "毛相";
export const SITE_SLOGAN = "以古籍为据 · 观相知命";
export const SITE_DISCLAIMER_SHORT = "仅供娱乐，不构成任何决策建议";

/** 首页的「怎么用」三步，品牌层面的通用说法；各物种输入页上的三步在各自的 copy.json 里 */
export const SITE_STEPS = [
  { n: "壹", title: "起盘立柱", body: "填生日，排年、月、日三柱与五行。" },
  { n: "贰", title: "观相定征", body: "选一张正脸照，识别面相特征，可自行修改。" },
  { n: "叁", title: "引古籍成文", body: "依盘面与面相，引古籍原文写成解读，句句注明出处。" },
] as const;

/** 登记了多个物种时，首页主按钮落到物种列表 */
export const SITE_PICK = "选一位开始";

/** 首页「起盘立柱」配图里的干支：2022 年 3 月 18 日的年、月、日三柱，和排盘引擎算出来的一致 */
export const SAMPLE_PILLARS = ["壬寅", "癸卯", "庚午"] as const;

/** 首页末尾的一句，引向起盘 */
export const SITE_CLOSING = "知道生日就能起盘，记得到家那天也行";
