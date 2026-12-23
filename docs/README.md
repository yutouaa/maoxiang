# 毛相文档索引

| 文档 | 内容 | 维护 |
|---|---|---|
| [architecture.md](architecture.md) | 目录布局与归属、分支与 PR 规则、数据流 | T1 |
| [contracts.md](contracts.md) | 契约 v1、编排 API、事件流协议、适配器接口、物种包 | T1 |
| [chart-rules.md](chart-rules.md) | 排盘规则：年界月界、正午起算与交节日标记、三种生日模式、盘面事实、流年流月、取舍 | T3 |
| [chart-crosscheck.md](chart-crosscheck.md) | 排盘对拍报告（lunar-javascript、astronomy-engine），`npm run chart:crosscheck` 生成 | T3 |
| [card-fonts.md](card-fonts.md) | 分享卡字体子集管线、字符集、覆盖率检查 | T6 |
| [art.md](art.md) | 画面素材：画卷、织物、默认照片的登记与处理，怎么换 | T2 |
| [card-template.md](card-template.md) | 分享卡模板：尺寸、版式、剪影、溢出检测、版本号 | T6 |
| [card-route.md](card-route.md) | 出图路由、OG 图、缓存与限流、分享页 meta | T6 |
| [card-compose.md](card-compose.md) | 浏览器端照片合成、分享面板的挂载方式、e2e 测法 | T6 |
| [run-local.md](run-local.md) | 在 Windows 或 Linux 上本地运行：dev:mock、接真模型、常用命令、常见问题 | T6 |
| [model-capabilities.md](model-capabilities.md) | 中转站模型能力实测：谁能看图、怎么关推理、JSON 方式 | T4 |
| [vision-model-selection.md](vision-model-selection.md) | 看图模型与 JSON 方式选型：数据表与结论 | T4 |
| [vision-eval.md](vision-eval.md) | 照片面相评测台：测试集、运行器、质检与抽取的实测 | T4 |
| [auth.md](auth.md) | 账号：手机号验证码登录（Better Auth）、假短信、数据与隐私、安全约定、环境变量 | 账号线程 |
| [credits.md](credits.md) | 点数：免费次数、扣点与自动退回、账本、接支付时怎么到账、本机补点 | 点数线程 |
| [photo-safety.md](photo-safety.md) | 照片安全处理：解码再编码去元数据、限像素、不落盘、不宜内容自检 | T4 |
| [quiz.md](quiz.md) | 趣味人格测试与认定书：题库格式、出图接口、登录开关 | 趣味玩法线程 |

每个线程在自己的任务里往本目录加一页（规则、评测结果、使用说明），随 PR 提交，并在上表登记。
