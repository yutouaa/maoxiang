import AccountView from "@/components/account/AccountView";
import { listCopySpecies, loadCopy } from "@/components/copy/load";
import PageShell from "@/components/ui/PageShell";

export const metadata = {
  title: "账号",
  description: "用手机号登录，把生成的结果记在账号名下，换设备也能找回。",
  // 登录页不进搜索
  robots: { index: false, follow: false },
};

/**
 * 账号页（/account）：手机号验证码登录，登录后看「我的结果」、收入本机记着的匿名结果、退出与注销。
 * 页面本身是静态的，登录状态由浏览器端向 /api/auth/session 问。物种名与入口文字取自各物种的文案，页面代码里不写物种名。
 */
export default function AccountPage() {
  const species = listCopySpecies().flatMap((id) => {
    const copy = loadCopy(id);
    return copy ? [{ id, label: copy.name, enter: copy.home.enter }] : [];
  });

  return (
    <PageShell>
      <section className="pt-10">
        <h1 className="font-kai text-3xl text-paper">账号</h1>
        <p className="mt-4 mb-8 leading-8 text-paper-dim">
          不登录也能用，结果只记在这台设备上。登录后，生成的结果会记在账号名下，换设备、清了浏览器数据也能找回。
        </p>
        <AccountView species={species} />
      </section>
    </PageShell>
  );
}
