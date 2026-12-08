<template>
  <div class="boe-frame">
    <div class="boe-frame-card">
      <slot />
    </div>
    <div v-if="$slots.footer" class="boe-frame-footer">
      <slot name="footer" />
    </div>
  </div>
</template>
