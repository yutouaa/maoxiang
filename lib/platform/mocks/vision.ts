import { createHash } from "node:crypto";
import {
  PHOTO_ACCEPTED_TYPES,
  SCHEMA_VERSION,
  photoReasonSchema,
  type FeaturesJSON,
  type PhotoReason,
  type VisionAdapter,
} from "@/lib/contracts";
import { getSpeciesPack } from "@/lib/species";

/**
 * 假的看图适配器（mock 模式、E2E、狗桩管线测试用）：不联网，按图片字节的哈希从词表里挑几个可观察特征。
 * 测试钩子：图片开头 128 字节里出现 ASCII 的 `MOCK-REJECT:<原因码>` 时，返回对应原因的 rejected（原因码须在 PHOTO_REASONS 里）。
 * 正式实现是 lib/vision（T4）。
 */
const MOCK_MODEL = { provider: "mock", name: "mock-vision", promptVersion: "mock-v1" };
const REJECT_PREFIX = "MOCK-REJECT:";

interface VocabEntry {
  values: string[];
  photo_observable?: string;
}

export function createMockVisionAdapter(): VisionAdapter {
  return {
    async analyze(species, photo): Promise<FeaturesJSON> {
      const reject = (reasons: PhotoReason[]): FeaturesJSON => ({
        schemaVersion: SCHEMA_VERSION,
        species,
        status: "rejected",
        quality: {
          isTarget: !reasons.includes("not_target"),
          single: !reasons.includes("multiple_subjects"),
          frontal: !reasons.includes("not_frontal"),
          sharp: !reasons.includes("blurry"),
          safe: !reasons.includes("unsafe_content"),
          reasons,
        },
        features: [],
        model: MOCK_MODEL,
      });

      const head = Buffer.from(photo.bytes.subarray(0, 128)).toString("latin1");
      const at = head.indexOf(REJECT_PREFIX);
      if (at !== -1) {
        const parsed = photoReasonSchema.safeParse(head.slice(at + REJECT_PREFIX.length).split(/[^a-z_]/)[0]);
        return reject([parsed.success ? parsed.data : "not_target"]);
      }
      if (!(PHOTO_ACCEPTED_TYPES as readonly string[]).includes(photo.mimeType) || photo.bytes.byteLength < 16) {
        return reject(["unreadable"]);
      }

      const pack = getSpeciesPack(species);
      let vocabulary: Record<string, VocabEntry> = {};
      try {
        vocabulary = pack.readJson<Record<string, VocabEntry>>("lore/04-特征词表.json");
      } catch {
        /* 没有词表就没有可识别的特征 */
      }
      const digest = createHash("sha256").update(photo.bytes).digest();
      const observable = Object.entries(vocabulary)
        .filter(([, v]) => v.photo_observable === "是" && v.values.length > 0)
        .sort(([a], [b]) => a.localeCompare(b));
      const picks = observable.slice(0, 3).map(([feature, v], i) => ({
        feature,
        value: v.values[digest[i] % v.values.length],
        confidence: Math.round((0.6 + (digest[i + 8] % 40) / 100) * 100) / 100,
        source: "model" as const,
      }));
      return {
        schemaVersion: SCHEMA_VERSION,
        species,
        status: picks.length === observable.length ? "ok" : "partial",
        quality: { isTarget: true, single: true, frontal: true, sharp: true, safe: true, reasons: [] },
        features: picks,
        model: MOCK_MODEL,
      };
    },
  };
}
