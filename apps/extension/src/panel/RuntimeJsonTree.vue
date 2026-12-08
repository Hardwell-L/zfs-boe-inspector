<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Check, ChevronDown, ChevronRight, Copy } from 'lucide-vue-next';
import type { JsonValue } from '@zfs-boe-inspector/shared-types';

const props = withDefaults(defineProps<{
  value: JsonValue;
  name?: string | undefined;
  depth?: number;
  expandSignal?: { mode: 'expand' | 'collapse'; tick: number } | undefined;
  defaultExpandDepth?: number;
}>(), { name: undefined, depth: 0, expandSignal: undefined, defaultExpandDepth: 1 });

const expanded = ref(props.expandSignal ? props.expandSignal.mode === 'expand' : props.depth < props.defaultExpandDepth);
const copyState = ref<'idle' | 'copied' | 'failed'>('idle');
const children = computed(() => props.value !== null && typeof props.value === 'object' ? Object.entries(props.value) : []);
const summary = computed(() => Array.isArray(props.value) ? `Array[${children.value.length}]` : `Object {${children.value.length}}`);
const valueType = computed(() => props.value === null ? 'null' : typeof props.value);
watch(() => props.expandSignal, (signal) => {
  if (signal) expanded.value = signal.mode === 'expand';
});
watch(() => props.value, () => { copyState.value = 'idle'; });

async function copyValue() {
  try {
    await window.navigator.clipboard.writeText(JSON.stringify(props.value, null, 2));
    copyState.value = 'copied';
  } catch {
    copyState.value = 'failed';
  }
}
</script>

<template>
  <div class="boe-runtime-tree">
    <div class="boe-runtime-tree-node">
      <button
        v-if="children.length"
        type="button"
        class="boe-btn boe-btn-ghost boe-runtime-tree-toggle"
        :aria-label="`${expanded ? '收起' : '展开'} ${name ?? summary}`"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <ChevronDown v-if="expanded" :size="12" aria-hidden="true" />
        <ChevronRight v-else :size="12" aria-hidden="true" />
      </button>
      <span v-else class="boe-runtime-tree-spacer" />
      <code v-if="name !== undefined" class="boe-runtime-tree-key">{{ name }}:</code>
      <code v-if="children.length" class="boe-badge">{{ summary }}</code>
      <code v-else :class="`boe-runtime-json-${valueType}`">{{ JSON.stringify(value) }}</code>
      <button
        type="button"
        class="boe-btn boe-btn-ghost boe-runtime-tree-copy"
        :title="copyState === 'copied' ? '已复制' : copyState === 'failed' ? '复制失败，点击重试' : '复制节点值'"
        :aria-label="copyState === 'copied' ? '已复制' : copyState === 'failed' ? '复制失败，点击重试' : '复制节点值'"
        @click="copyValue"
      >
        <Check v-if="copyState === 'copied'" :size="12" aria-hidden="true" />
        <Copy v-else :size="12" aria-hidden="true" />
      </button>
    </div>
    <div v-if="expanded && children.length" class="boe-runtime-tree-children">
      <RuntimeJsonTree
        v-for="[key, child] in children"
        :key="key"
        :name="key"
        :value="child"
        :depth="depth + 1"
        :expand-signal="expandSignal"
        :default-expand-depth="defaultExpandDepth"
      />
    </div>
  </div>
</template>
