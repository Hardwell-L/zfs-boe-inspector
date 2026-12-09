<script setup lang="ts">
import type { Component } from 'vue';
import {
  Activity,
  CircleAlert,
  Database,
  LayoutDashboard,
  ListChecks,
  Plane,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-vue-next';

type ViewKey = 'overview' | 'fields' | 'issues' | 'rules' | 'travel' | 'runtime' | 'trace' | 'ai';

interface NavItem {
  key: ViewKey;
  label: string;
  icon: Component;
}

interface NavGroup {
  id: string;
  label: string;
  dividerBefore?: boolean;
  items: NavItem[];
}

defineProps<{
  modelValue: ViewKey;
  issueCount?: number | undefined;
  ruleCount?: number | undefined;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: ViewKey];
}>();

const navGroups: NavGroup[] = [
  {
    id: 'diagnose',
    label: '诊断',
    items: [
      { key: 'overview', label: '单据概览', icon: LayoutDashboard },
      { key: 'issues', label: '问题列表', icon: CircleAlert },
      { key: 'rules', label: '规则清单', icon: ListChecks },
    ],
  },
  {
    id: 'data',
    label: '数据',
    items: [
      { key: 'fields', label: '字段配置', icon: SlidersHorizontal },
      { key: 'travel', label: '差旅标准', icon: Plane },
      { key: 'runtime', label: '运行时数据', icon: Database },
      { key: 'trace', label: '过程记录', icon: Activity },
    ],
  },
  {
    id: 'ai',
    label: '智能',
    dividerBefore: true,
    items: [
      { key: 'ai', label: 'AI 分析', icon: Sparkles },
    ],
  },
];
</script>

<template>
  <nav class="boe-nav" aria-label="主导航">
    <template v-for="group in navGroups" :key="group.id">
      <div v-if="group.dividerBefore" class="boe-nav-divider" aria-hidden="true" />
      <div class="boe-nav-group">
        <div class="boe-nav-group-label">
          {{ group.label }}
        </div>
        <button
          v-for="item in group.items"
          :key="item.key"
          type="button"
          class="boe-nav-item"
          :class="{ active: modelValue === item.key }"
          :aria-current="modelValue === item.key ? 'page' : undefined"
          @click="emit('update:modelValue', item.key)"
        >
          <span class="boe-nav-item-main">
            <component :is="item.icon" class="boe-nav-icon" :size="14" :stroke-width="1.75" />
            <span>{{ item.label }}</span>
          </span>
          <span
            v-if="item.key === 'issues' && issueCount !== undefined"
            class="boe-nav-count"
            :class="{ 'has-issues': issueCount > 0 }"
          >
            {{ issueCount }}
          </span>
          <span v-else-if="item.key === 'rules' && ruleCount !== undefined" class="boe-nav-count">{{ ruleCount }}</span>
        </button>
      </div>
    </template>
  </nav>
</template>
