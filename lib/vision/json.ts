/** 解析模型回答里的 JSON；提示词模式下模型偶尔包一层 ```json 围栏，剥掉再试。失败返回 null。 */
export function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    const m = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/.exec(text);
    if (!m) return null;
    try {
      return JSON.parse(m[1]);
    } catch {
      return null;
    }
  }
}

/** 调用方取消：抛 AbortError，不当作失败。 */
export function abortError(): Error {
  const e = new Error("调用方已取消");
  e.name = "AbortError";
  return e;
}
