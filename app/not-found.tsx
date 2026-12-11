import { LinkButton } from "@/components/ui/Button";
import PageShell from "@/components/ui/PageShell";

export const metadata = { title: "找不到这一页" };

/** 站点级 404：路径不存在，或物种没有登记。只有通用中文说明，不依赖任何物种文案 */
export default function NotFound() {
  return (
    <PageShell>
      <section className="pt-10">
        <h1 className="font-kai text-3xl text-paper">找不到这一页</h1>
        <p className="mt-4 leading-8 text-paper-dim">链接可能写错了，或者这一页已经不在了。回到首页，从头选一个入口吧。</p>
        <div className="mt-8">
          <LinkButton href="/">回到首页</LinkButton>
        </div>
      </section>
    </PageShell>
  );
}
