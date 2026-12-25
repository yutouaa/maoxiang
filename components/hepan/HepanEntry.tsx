// 首页上的合盘入口。物种有 hepan.json 才出现。
import Link from "next/link";
import { loadHepan } from "@/lib/hepan/load";

export default function HepanEntry({ species }: { species: string[] }) {
  return species.map((id) => {
    const data = loadHepan(id);
    if (!data) return null;
    return (
      <Link key={id} href={`/${id}/hepan`} className="entry-card frame card-hover scroll-reveal">
        <span className="min-w-0 flex-1">
          <span className="font-song block text-item text-balance text-paper">{data.copy.homeEntry}</span>
          <span className="mt-1.5 block text-paper-dim">{data.copy.homeNote}</span>
        </span>
      </Link>
    );
  });
}
