<script setup lang="ts">
import {
  Check,
  Crosshair,
  Download,
  RefreshCw,
  SquareDashedMousePointer,
  X,
} from 'lucide-vue-next';

const props = defineProps<{
  connected: boolean;
  instances: Array<{ instanceId: string }>;
  activeInstanceId: string;
  boeTypeCode?: string | undefined;
  boeStatus?: string | undefined;
  loading: boolean;
  aiBusy: boolean;
  pickerActive: boolean;
  pickerDestination: 'fields' | 'ai';
  hasReport: boolean;
}>();

const emit = defineEmits<{
  'update:activeInstanceId': [value: string];
  changeInstance: [];
  refresh: [];
  startPicker: [mode: 'field' | 'area'];
  cancelPicker: [];
  exportReport: [];
}>();

function onInstanceChange(event: { target: unknown }) {
  if (!(event.target instanceof window.HTMLSelectElement)) return;
  emit('update:activeInstanceId', event.target.value);
  emit('changeInstance');
}

function pickerTooltip(label: string) {
  return props.connected ? label : `连接页面后可用：${label}`;
}
</script>

<template>
  <header class="boe-header">
    <div class="boe-header-left">
      <span
        class="boe-status-dot"
        :class="{ online: connected }"
        :title="connected ? '已连接' : '未连接'"
        :aria-label="connected ? '已连接' : '未连接'"
      />
      <select
        v-if="instances.length"
        class="boe-instance-select"
        :value="activeInstanceId"
        :disabled="aiBusy"
        :title="activeInstanceId || '选择 BOE 实例'"
        aria-label="BOE 实例"
        @change="onInstanceChange"
      >
        <option v-for="instance in instances" :key="instance.instanceId" :value="instance.instanceId">
          {{ instance.instanceId }}
        </option>
      </select>
      <span v-else class="boe-header-status">
        {{ connected ? '已连接' : '未连接' }}
      </span>
      <span
        v-if="boeStatus"
        class="boe-badge boe-truncate"
        :title="`单据状态: ${boeStatus}`"
      >
        {{ boeStatus }}
      </span>
      <span
        v-if="boeTypeCode"
        class="boe-badge boe-badge-secondary boe-truncate"
        :title="`单据类型: ${boeTypeCode}`"
      >
        {{ boeTypeCode }}
      </span>
    </div>

    <div class="boe-header-actions">
      <div
        v-if="!pickerActive"
        class="boe-btn-group"
        :class="{ 'is-disabled': !connected || aiBusy }"
      >
        <button
          type="button"
          class="boe-btn boe-btn-secondary boe-btn-icon-collapsible"
          :disabled="!connected || aiBusy"
          :title="pickerTooltip('选择页面字段')"
          aria-label="选择页面字段"
          @click="emit('startPicker', 'field')"
        >
          <Crosshair :size="14" :stroke-width="1.75" />
          <span class="boe-btn-label">选择页面字段</span>
        </button>
        <button
          type="button"
          class="boe-btn boe-btn-secondary boe-btn-icon-collapsible"
          :disabled="!connected || aiBusy"
          :title="pickerTooltip('选择页面区域')"
          aria-label="选择页面区域"
          @click="emit('startPicker', 'area')"
        >
          <SquareDashedMousePointer :size="14" :stroke-width="1.75" />
          <span class="boe-btn-label">选择页面区域</span>
        </button>
      </div>
      <button
        v-else
        type="button"
        class="boe-btn boe-btn-danger"
        :title="pickerDestination === 'ai' ? '完成选择' : '取消选择'"
        @click="emit('cancelPicker')"
      >
        <Check v-if="pickerDestination === 'ai'" :size="14" :stroke-width="1.75" />
        <X v-else :size="14" :stroke-width="1.75" />
        <span class="boe-btn-keep-label">{{ pickerDestination === 'ai' ? '完成选择' : '取消选择' }}</span>
      </button>

      <button
        type="button"
        class="boe-btn boe-btn-secondary boe-btn-icon-collapsible"
        :disabled="!hasReport"
        title="导出报告"
        aria-label="导出报告"
        @click="emit('exportReport')"
      >
        <Download :size="14" :stroke-width="1.75" />
        <span class="boe-btn-label">导出报告</span>
      </button>

      <button
        type="button"
        class="boe-btn boe-btn-primary boe-btn-icon-collapsible"
        :disabled="loading || aiBusy || pickerActive"
        title="刷新快照 (R)"
        aria-label="刷新快照"
        @click="emit('refresh')"
      >
        <RefreshCw :size="14" :stroke-width="1.75" :class="{ 'boe-spin': loading }" />
        <span class="boe-btn-label">{{ loading ? '读取中…' : '刷新快照' }}</span>
        <kbd class="boe-kbd">R</kbd>
      </button>
    </div>
  </header>
</template>
