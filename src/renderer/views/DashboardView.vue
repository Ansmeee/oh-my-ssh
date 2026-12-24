<template>
  <div class="page dashboard-page">
    <header class="dash-hero">
      <div>
        <h2>仪表盘</h2>
        <p class="dash-summary">{{ summaryText }}</p>
      </div>
      <div class="dash-hero-side">
        <span class="dash-ssh" :class="{ offline: !store.ssh.available }">
          <i></i>
          {{ store.ssh.available ? (store.ssh.version || 'OpenSSH 可用') : '未检测到 OpenSSH' }}
        </span>
        <router-link class="dash-link" to="/tunnels">管理隧道</router-link>
      </div>
    </header>

    <section class="dash-metrics">
      <div class="dash-metric">
        <span>主机</span>
        <strong>{{ store.hosts.length }}</strong>
      </div>
      <div class="dash-metric">
        <span>隧道</span>
        <strong>{{ store.tunnels.length }}</strong>
      </div>
      <div class="dash-metric">
        <span>运行中</span>
        <strong :class="{ live: store.runningCount > 0 }">{{ store.runningCount }}</strong>
      </div>
      <div class="dash-metric">
        <span>启动中</span>
        <strong :class="{ pending: store.startingCount > 0 }">{{ store.startingCount }}</strong>
      </div>
      <div class="dash-metric">
        <span>异常</span>
        <strong :class="{ alert: store.failedCount > 0 }">{{ store.failedCount }}</strong>
      </div>
    </section>

    <section class="dash-panel dash-tunnels">
      <div class="dash-panel-head">
        <h3>隧道状态</h3>
        <span class="muted">{{ statusTunnels.length }} 条</span>
      </div>
      <div v-if="statusTunnels.length === 0" class="dash-empty">暂无隧道，先到隧道页新增一条转发。</div>
      <div v-else class="dash-panel-body">
        <article v-for="item in statusTunnels" :key="item.tunnel.id" class="dash-tunnel">
          <i class="dash-dot" :class="item.runtime.status"></i>
          <div class="dash-tunnel-id">
            <strong :title="item.tunnel.name">{{ item.tunnel.name }}</strong>
            <span class="muted">{{ store.hostName(item.tunnel.hostId) }} · {{ typeLabel(item.tunnel.type) }}</span>
          </div>
          <div class="dash-tunnel-route" :title="forwardText(item.tunnel)">{{ forwardText(item.tunnel) }}</div>
          <span class="dash-tunnel-status" :class="item.runtime.status">{{ statusLabel(item.runtime.status) }}</span>
          <span class="dash-tunnel-meta">PID {{ item.runtime.pid ?? '-' }}</span>
          <span class="dash-tunnel-meta">{{ reachabilityLabel(item.runtime.targetReachability) }}</span>
          <div
            v-if="item.runtime.status === 'failed'"
            class="dash-error"
            :title="item.runtime.errorMessage || '启动失败'"
          >
            {{ item.runtime.errorMessage || '启动失败' }}
          </div>
        </article>
      </div>
    </section>

    <section class="dash-panel dash-events">
      <div class="dash-panel-head">
        <h3>最近动态</h3>
        <router-link class="dash-link" to="/logs">全部日志</router-link>
      </div>
      <div v-if="recentEvents.length === 0" class="dash-empty">暂无事件</div>
      <div v-else class="dash-panel-body">
        <article v-for="event in recentEvents" :key="event.id" class="dash-event">
          <i class="dash-dot" :class="event.level"></i>
          <strong>{{ event.tunnelName || '系统' }}</strong>
          <p :title="event.message">{{ event.message }}</p>
          <time>{{ formatEventTime(event.createdAt) }}</time>
        </article>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useAppStore, unwrap } from '../stores/app';
import type { TunnelConfig, TunnelRuntime, TunnelStatus, TunnelType } from '../../shared/types';

const store = useAppStore();
const statusOrder: Record<TunnelStatus, number> = {
  failed: 0,
  starting: 1,
  stopping: 2,
  running: 3,
  stopped: 4,
};

function runtimeOf(id: string): TunnelRuntime {
  return store.runtime[id] ?? { tunnelId: id, status: 'stopped', reconnectCount: 0, targetReachability: 'unknown' };
}

const statusTunnels = computed(() =>
  store.tunnels
    .map((tunnel) => ({ tunnel, runtime: runtimeOf(tunnel.id) }))
    .sort((left, right) => statusOrder[left.runtime.status] - statusOrder[right.runtime.status]),
);

const recentEvents = computed(() => store.logs.slice(0, 3));

const summaryText = computed(() => {
  if (!store.ssh.available) return '未检测到可用的 OpenSSH，隧道无法启动。';
  if (store.failedCount > 0) return `${store.failedCount} 条隧道异常，请先处理失败原因。`;
  if (store.startingCount > 0) return `${store.startingCount} 条隧道正在启动。`;
  if (store.runningCount > 0) return `${store.runningCount} 条隧道正在运行。`;
  if (store.tunnels.length > 0) return '隧道均已停止，可在隧道页重新启动。';
  return '还没有隧道，添加主机后即可建立转发。';
});

function typeLabel(type: TunnelType) {
  return type === 'local' ? 'Local' : type === 'remote' ? 'Remote' : 'Dynamic';
}

function statusLabel(status: TunnelStatus) {
  return { stopped: '已停止', starting: '启动中', running: '运行中', stopping: '停止中', failed: '失败' }[status];
}

function reachabilityLabel(value: TunnelRuntime['targetReachability']) {
  return { unknown: '未知', reachable: '可达', unreachable: '不可达', not_applicable: '不适用' }[value];
}

function forwardText(row: TunnelConfig) {
  if (row.type === 'dynamic') return `SOCKS5 ${row.localHost}:${row.localPort}`;
  if (row.type === 'local') return `${row.localHost}:${row.localPort} → ${row.remoteHost}:${row.remotePort}`;
  return `远程 ${row.remoteHost}:${row.remotePort} → ${row.localHost}:${row.localPort}`;
}

function formatEventTime(value: number) {
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString('zh-CN', { hour12: false });
  }
  return date.toLocaleString('zh-CN', { hour12: false });
}

onMounted(async () => {
  if (!store.ready) await store.bootstrap();
  else store.logs = unwrap(await window.desktop.log.list({ limit: 50 }));
});
</script>
