# 毛相 maoxiang

对标青囊 qingnang.cc 的宠物命理站。第一版做猫：生日三柱（无时柱）+ 照片面相 + 古籍依据解读。物种是一等字段，以后扩展到狗只补数据和配置。

核心原则：确定性计算（排盘、特征、古籍匹配）由代码完成，模型只负责措辞；引文由代码按编号插入，不由模型输出。仅供娱乐。

## 快速开始

需要 Node 22。

```
npm ci
npm run dev        # 开发服务器 http://localhost:3000
npm test           # 单元测试
npm run build
```

模型配置见 `.env.example`；本地复制成 `.env.local` 再填值（已被 git 忽略，绝不提交）。

## 文档

- [开发约定（AGENTS.md）](AGENTS.md)
- [架构与协作约定](docs/architecture.md)
- [文档索引](docs/README.md)
- [第三方代码与资源登记](THIRD_PARTY_NOTICES.md)
