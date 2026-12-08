# ZFS BOE Inspector

面向开发和实施人员的只读 Chrome Side Panel 扩展（兼容 DevTools Panel），用于检查 BOE 运行时最终字段配置、差旅标准、校验/计算/动态规则和关联申请映射。

## 工程要求

- Node.js `>=22.12.0`（见 `.nvmrc`）
- pnpm `10.14.0`
- Chrome/Chromium `114+`

## 本地开发与校验

```bash
nvm use
pnpm install --frozen-lockfile
pnpm release:check
pnpm lint
pnpm test
pnpm typecheck
pnpm build
```

构建产物位于 `apps/extension/dist`，在 `chrome://extensions` 开启开发者模式后选择“加载已解压的扩展程序”加载即可。

## BOE 项目接入

```bash
npm install @zfs-boe-inspector/adapter-vue3
```

在 local `billTemplate.vue` 中任选一种方式接入（零参数即可自动读取元数据并发现标准差旅宿主）：

```javascript
import { createBillTemplateInspectorMixin } from '@zfs-boe-inspector/adapter-vue3/zfs-boe';

export default {
  mixins: [createBillTemplateInspectorMixin()],
};
```

```javascript
import { useBillTemplateInspector } from '@zfs-boe-inspector/adapter-vue3/zfs-boe';

export default {
  setup() {
    useBillTemplateInspector();
  },
};
```

更多接入参数与示例见 [packages/adapter-vue3/README.md](packages/adapter-vue3/README.md) 与 [examples/vue3-boe-integration/README.md](examples/vue3-boe-integration/README.md)。

## 发布打包

- npm tarball：`pnpm pack:npm`（输出 `release/npm/*.tgz`，仅发布 `@zfs-boe-inspector/shared-types` 与 `@zfs-boe-inspector/adapter-vue3`，由 `.github/workflows/release.yml` 执行；禁止直接在 workspace 子目录执行 `npm publish`）。
- Extension ZIP：`pnpm pack:extension`（输出 `release/*.zip` 及 `.sha256`，由 `extension-v<SemVer>` Tag 触发 `.github/workflows/extension-release.yml`）。

## Workspace

- `apps/extension`：Manifest V3 Side Panel / DevTools Panel
- `packages/shared-types`：Snapshot、Bridge、Rule 协议类型
- `packages/core`：Snapshot 校验、规则执行与诊断模型
- `packages/rule-base`：字段、差旅、校验、计算、动态与关联申请规则
- `packages/adapter-vue3`：Vue 2/3 Runtime Collector、Bridge 与字段选择器
