import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function readJson(relativePath) {
  return JSON.parse(await readFile(path.join(rootDir, relativePath), 'utf8'));
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const manifests = await Promise.all([
  readJson('package.json'),
  readJson('packages/shared-types/package.json'),
  readJson('packages/adapter-vue3/package.json'),
  readJson('packages/core/package.json'),
  readJson('packages/rule-base/package.json'),
  readJson('apps/extension/package.json'),
  readJson('apps/extension/public/manifest.json'),
]);

const [
  rootPackage,
  sharedTypesPackage,
  adapterPackage,
  corePackage,
  ruleBasePackage,
  extensionPackage,
  extensionManifest,
] = manifests;
const version = rootPackage.version;
const semverPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

assert(semverPattern.test(version), `npm 版本 ${version} 不符合 SemVer`);
assert(
  semverPattern.test(extensionPackage.version),
  `Extension 版本 ${extensionPackage.version} 不符合 SemVer`,
);

for (const manifest of [
  rootPackage,
  sharedTypesPackage,
  adapterPackage,
  corePackage,
  ruleBasePackage,
]) {
  assert(
    manifest.version === version,
    `${manifest.name ?? 'Chrome Extension'} 版本 ${manifest.version} 与根版本 ${version} 不一致`,
  );
}

assert(
  extensionManifest.version === extensionPackage.version,
  `Chrome Extension manifest 版本 ${extensionManifest.version} 与 package 版本 ${extensionPackage.version} 不一致`,
);

assert(rootPackage.private === true, '根 workspace 必须保持 private');
assert(corePackage.private === true, '@zfs-boe-inspector/core 必须保持 private');
assert(ruleBasePackage.private === true, '@zfs-boe-inspector/rule-base 必须保持 private');
assert(extensionPackage.private === true, '@zfs-boe-inspector/extension 必须保持 private');
assert(sharedTypesPackage.private !== true, 'shared-types 必须允许发布');
assert(adapterPackage.private !== true, 'adapter-vue3 必须允许发布');

for (const manifest of [sharedTypesPackage, adapterPackage]) {
  for (const dependencyType of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const [dependencyName, specifier] of Object.entries(manifest[dependencyType] ?? {})) {
      assert(
        !String(specifier).startsWith('workspace:'),
        `${manifest.name} 的 ${dependencyType}.${dependencyName} 不能使用 workspace 协议`,
      );
    }
  }
}

assert(
  !Object.hasOwn(adapterPackage.peerDependencies ?? {}, '@zfs/boe'),
  '@zfs-boe-inspector/adapter-vue3 不得在 peerDependencies 中声明 @zfs/boe（避免项目预发布后缀冲突）',
);

const versionSource = await readFile(path.join(rootDir, 'packages/adapter-vue3/src/version.ts'), 'utf8');
const adapterVersionMatch = versionSource.match(/export const DEFAULT_ADAPTER_VERSION\s*=\s*'([^']+)'/);
assert(
  adapterVersionMatch?.[1] === adapterPackage.version,
  `DEFAULT_ADAPTER_VERSION (${adapterVersionMatch?.[1] ?? '未找到'}) 与 Adapter package.json 版本 (${adapterPackage.version}) 不一致`,
);
for (const file of ['runtime.ts', 'zfsBoe.ts', 'legacyZfsBoe.ts']) {
  const source = await readFile(path.join(rootDir, 'packages/adapter-vue3/src', file), 'utf8');
  assert(/adapterVersion:\s*options\.adapterVersion\s*\?\?\s*DEFAULT_ADAPTER_VERSION\b/.test(source)
    && !/adapterVersion:\s*(?:options\.adapterVersion\s*\?\?\s*)?['"`]\d+\.\d+\.\d+/.test(source),
  `${file} 必须统一使用 DEFAULT_ADAPTER_VERSION`);
}

const expectedExtensionTag = `extension-v${extensionPackage.version}`;
const currentTag = process.env.GITHUB_REF_TYPE === 'tag'
  ? process.env.GITHUB_REF_NAME
  : process.argv[2];
if (currentTag) {
  assert(
    currentTag === expectedExtensionTag,
    `Tag ${currentTag} 无效；仅允许与 Extension 版本一致的 ${expectedExtensionTag}`,
  );
}

console.log(`发布配置校验通过：${currentTag ?? `npm ${version} / ${expectedExtensionTag}`}`);
console.log('npm 包：@zfs-boe-inspector/shared-types、@zfs-boe-inspector/adapter-vue3');
console.log(`Extension：GitHub Release ZIP ${extensionPackage.version}`);
