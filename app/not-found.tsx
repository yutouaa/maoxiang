import { listCopySpecies, loadCopy } from "@/components/copy/load";
import { LinkButton } from "@/components/ui/Button";
import PageHead from "@/components/ui/PageHead";
import PageShell from "@/components/ui/PageShell";
import { loadPortraits, toPicture } from "@/lib/portraits";

export const metadata = { title: "找不到这一页" };

/**
 * 站点级 404：路径不存在，或物种没有登记。
 * 说明文字是通用中文；入口按物种注册表列出（与首页同一套来源，取各物种自己的 home.enter），一步进到输入页，
 * 不必先回首页再选。页面代码里不出现任何物种名。
 */
export default function NotFound() {
  const entries = listCopySpecies().flatMap((id) => {
    const copy = loadCopy(id);
    return copy ? [{ id, label: copy.home.enter }] : [];
  });

  const portraits = entries.length > 0 ? loadPortraits(entries[0].id) : null;

  return (
    <PageShell>
      <PageHead title="找不到这一页" pet={{ species: entries[0]?.id, portrait: portraits && toPicture(portraits.window) }} />
      <section className="pt-10">
        <p className="text-lg leading-9 text-paper">链接可能写错了，或者这一页已经不在了。可以从下面直接开始，也可以回到首页。</p>
        {/* 入口是主路径（直达输入页），回首页退为次要；每个都是 44px 高的按钮 */}
        <nav aria-label="继续浏览" className="mt-8 flex flex-wrap gap-3">
          {entries.map(({ id, label }) => (
            <LinkButton key={id} href={`/${id}`}>
              {label}
            </LinkButton>
          ))}
          <LinkButton href="/" variant="secondary">
            回到首页
          </LinkButton>
        </nav>
      </section>
    </PageShell>
  );
}
