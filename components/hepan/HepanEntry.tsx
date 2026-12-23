// 首页上的合盘入口。物种有 hepan.json 才出现。
import Link from "next/link";
import { loadHepan } from "@/lib/hepan/load";

export default function HepanEntry({ species }: { species: string[] }) {
  return species.map((id) => {
    const data = loadHepan(id);
    if (!data) return null;
    return (
      <Link key={id} href={`/${id}/hepan`} className="frame card-hover scroll-reveal mt-4 flex flex-col px-6 py-6 sm:px-9">
        <span className="font-song block text-lg leading-8 font-semibold tracking-[0.06em] text-paper sm:text-xl">{data.copy.homeEntry}</span>
        <span className="mt-1 block text-[0.9375rem] leading-7 text-paper-dim">{data.copy.homeNote}</span>
      </Link>
    );
  });
}
