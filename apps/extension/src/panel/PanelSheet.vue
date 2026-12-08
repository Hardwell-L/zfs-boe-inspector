<script setup lang="ts">
import { onBeforeUnmount, watch } from 'vue';
import { X } from 'lucide-vue-next';

const props = defineProps<{
  open: boolean;
  title: string;
  subtitle?: string | undefined;
}>();

const emit = defineEmits<{
  close: [];
}>();

function onKeydown(event: InstanceType<typeof window.KeyboardEvent>) {
  if (event.key === 'Escape') {
    event.preventDefault();
    emit('close');
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) window.addEventListener('keydown', onKeydown);
    else window.removeEventListener('keydown', onKeydown);
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <div
    v-if="open"
    class="boe-sheet-backdrop"
    role="dialog"
    aria-modal="true"
    :aria-label="title"
    @click.self="emit('close')"
  >
    <aside class="boe-sheet">
      <header class="boe-sheet-header">
        <div class="boe-sheet-titles">
          <h3 class="boe-sheet-title boe-truncate" :title="title">
            {{ title }}
          </h3>
          <p v-if="subtitle" class="boe-sheet-subtitle boe-mono boe-truncate" :title="subtitle">
            {{ subtitle }}
          </p>
        </div>
        <button
          type="button"
          class="boe-btn boe-btn-ghost boe-sheet-close"
          aria-label="关闭抽屉"
          title="关闭 (Esc)"
          @click="emit('close')"
        >
          <X :size="14" :stroke-width="1.75" />
        </button>
      </header>
      <div class="boe-sheet-body">
        <slot />
      </div>
      <footer v-if="$slots.footer" class="boe-sheet-footer">
        <slot name="footer" />
      </footer>
    </aside>
  </div>
</template>
