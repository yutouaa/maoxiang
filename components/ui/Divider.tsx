import { cx } from "./cx";

/** 金线分隔；传 glyph 时中间带一个字（如「◆」「壹」） */
export default function Divider({ glyph, className }: { glyph?: string; className?: string }) {
  if (!glyph) return <hr className={cx("hairline", className)} />;
  return (
    <div role="separator" className={cx("flex items-center gap-4 text-gold", className)}>
      <span className="hairline flex-1" />
      <span aria-hidden="true" className="font-song text-label">
        {glyph}
      </span>
      <span className="hairline flex-1" />
    </div>
  );
}
