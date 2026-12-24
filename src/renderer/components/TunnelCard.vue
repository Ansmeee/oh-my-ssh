<template>
  <article class="tunnel-tile" :class="runtime.status">
    <header class="tunnel-tile-head">
      <div class="tunnel-tile-id">
        <strong :title="tunnel.name">{{ tunnel.name }}</strong>
        <span class="muted">{{ hostName }} · {{ typeLabel }}</span>
      </div>
      <span class="tunnel-status" :class="runtime.status">{{ statusLabel }}</span>
    </header>
    <div class="tunnel-tile-route" :title="forwardText">{{ forwardText }}</div>
    <div class="tunnel-tile-meta">
      <span>PID {{ runtime.pid ?? '-' }}</span>
      <span>{{ reachabilityLabel }}</span>
    </div>
    <div v-if="runtime.status === 'failed'" class="dash-error" :title="runtime.errorMessage || '启动失败'">
      {{ runtime.errorMessage || '启动失败' }}
    </div>
    <div class="tunnel-actions">
      <el-button size="small" :disabled="busy || runtime.status === 'running'" @click="$emit('start')">启动</el-button>
      <el-button size="small" :disabled="runtime.status === 'stopped' || runtime.status === 'stopping'" @click="$emit('stop')">停止</el-button>
      <el-button size="small" :disabled="busy" @click="$emit('restart')">重启</el-button>
      <el-button size="small" @click="$emit('edit')">编辑</el-button>
      <el-button size="small" type="danger" @click="$emit('remove')">删除</el-button>
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { TunnelConfig, TunnelRuntime } from '../../shared/types';

const props = defineProps<{
  tunnel: TunnelConfig;
  runtime: TunnelRuntime;
  hostName: string;
}>();

defineEmits<{
  start: [];
  stop: [];
  restart: [];
  edit: [];
  remove: [];
}>();

const busy = computed(() => props.runtime.status === 'starting' || props.runtime.status === 'stopping');

const typeLabel = computed(() =>
  props.tunnel.type === 'local' ? 'Local' : props.tunnel.type === 'remote' ? 'Remote' : 'Dynamic',
);

const statusLabel = computed(
  () =>
    ({ stopped: '已停止', starting: '启动中', running: '运行中', stopping: '停止中', failed: '失败' })[
      props.runtime.status
    ],
);

const reachabilityLabel = computed(
  () =>
    ({ unknown: '未知', reachable: '可达', unreachable: '不可达', not_applicable: '不适用' })[
      props.runtime.targetReachability
    ],
);

const forwardText = computed(() => {
  const row = props.tunnel;
  if (row.type === 'dynamic') return `SOCKS5 ${row.localHost}:${row.localPort}`;
  if (row.type === 'local') return `${row.localHost}:${row.localPort} → ${row.remoteHost}:${row.remotePort}`;
  return `远程 ${row.remoteHost}:${row.remotePort} → ${row.localHost}:${row.localPort}`;
});
</script>
