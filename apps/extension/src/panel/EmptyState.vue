<script setup lang="ts">
import { History, RefreshCw, Unplug } from 'lucide-vue-next';
import PanelFrame from './PanelFrame.vue';

defineProps<{
  loading: boolean;
  aiBusy: boolean;
}>();

const emit = defineEmits<{
  refresh: [];
  openAiHistory: [];
}>();
</script>

<template>
  <div class="boe-empty-wrap">
    <PanelFrame class="boe-empty-frame">
      <div class="boe-empty-body">
        <div class="boe-empty-icon" aria-hidden="true">
          <Unplug :size="16" :stroke-width="1.75" />
        </div>
        <h2 class="boe-empty-title">
          尚未检测到 BOE Runtime Adapter
        </h2>
        <p class="boe-empty-desc">
          请在已接入 Adapter 的 BOE 页面刷新快照，或查看已有 AI 历史会话。
        </p>
        <div class="boe-empty-actions">
          <button
            type="button"
            class="boe-btn boe-btn-primary"
            :disabled="loading || aiBusy"
            @click="emit('refresh')"
          >
            <RefreshCw :size="14" :stroke-width="1.75" :class="{ 'boe-spin': loading }" />
            <span>{{ loading ? '检测中…' : '重新检测快照' }}</span>
          </button>
          <button
            type="button"
            class="boe-btn boe-btn-secondary"
            @click="emit('openAiHistory')"
          >
            <History :size="14" :stroke-width="1.75" />
            <span>打开 AI 历史会话</span>
          </button>
        </div>
      </div>

      <template #footer>
        <div
          class="boe-mono boe-truncate"
          title="Adapter: Not Found · window.__ZFS_BOE_INSPECTOR__"
        >
          Adapter: Not Found · window.__ZFS_BOE_INSPECTOR__
        </div>
      </template>
    </PanelFrame>
  </div>
</template>
