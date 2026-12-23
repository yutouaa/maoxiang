// 保存与分享用到的两个环境判断（服务端渲染时一律当作不支持）。
import { useSyncExternalStore } from "react";

const subscribeNothing = () => () => {};
const isWeChat = () => /MicroMessenger/i.test(navigator.userAgent);
const canShareFiles = () => {
  if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function") return false;
  try {
    return navigator.canShare({ files: [new File([], "probe.png", { type: "image/png" })] });
  } catch {
    return false;
  }
};

export const useWeChat = () => useSyncExternalStore(subscribeNothing, isWeChat, () => false);
export const useFileShare = () => useSyncExternalStore(subscribeNothing, canShareFiles, () => false);
