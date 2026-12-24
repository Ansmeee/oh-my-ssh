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
        <el-button type="primary" size="small" @click="openCreate">新增隧道</el-button>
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
        <h3>隧道</h3>
        <span class="muted">{{ statusTunnels.length }} 条</span>
      </div>
      <div v-if="statusTunnels.length === 0" class="dash-empty">暂无隧道，点击右上角新增一条转发。</div>
      <div v-else class="dash-panel-body dash-tunnel-grid">
        <TunnelCard
          v-for="item in statusTunnels"
          :key="item.tunnel.id"
          :tunnel="item.tunnel"
          :runtime="item.runtime"
          :host-name="store.hostName(item.tunnel.hostId)"
          @start="start(item.tunnel.id)"
          @stop="stop(item.tunnel.id)"
          @restart="restart(item.tunnel.id)"
          @edit="openEdit(item.tunnel)"
          @remove="remove(item.tunnel.id)"
        />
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

    <el-dialog v-model="dialogVisible" :title="editingId ? '编辑隧道' : '新增隧道'" width="620px">
      <el-form label-width="140px">
        <el-form-item label="隧道名称"><el-input v-model="form.name" /></el-form-item>
        <el-form-item label="SSH 主机">
          <el-select v-model="form.hostId" style="width: 100%">
            <el-option v-for="host in store.hosts" :key="host.id" :label="host.name" :value="host.id" />
          </el-select>
        </el-form-item>
        <el-form-item label="类型">
          <el-radio-group v-model="form.type">
            <el-radio value="local">Local</el-radio>
            <el-radio value="remote">Remote</el-radio>
            <el-radio value="dynamic">Dynamic</el-radio>
          </el-radio-group>
        </el-form-item>
        <template v-if="form.type === 'local'">
          <el-form-item label="本地监听地址"><el-input v-model="form.localHost" /></el-form-item>
          <el-form-item label="本地监听端口"><el-input-number v-model="form.localPort" :min="1" :max="65535" /></el-form-item>
          <el-form-item label="远程目标地址"><el-input v-model="form.remoteHost" /></el-form-item>
          <el-form-item label="远程目标端口"><el-input-number v-model="form.remotePort" :min="1" :max="65535" /></el-form-item>
        </template>
        <template v-else-if="form.type === 'remote'">
          <el-form-item label="远程监听地址"><el-input v-model="form.remoteHost" /></el-form-item>
          <el-form-item label="远程监听端口"><el-input-number v-model="form.remotePort" :min="1" :max="65535" /></el-form-item>
          <el-form-item label="本地目标地址"><el-input v-model="form.localHost" /></el-form-item>
          <el-form-item label="本地目标端口"><el-input-number v-model="form.localPort" :min="1" :max="65535" /></el-form-item>
        </template>
        <template v-else>
          <el-form-item label="本地监听地址"><el-input v-model="form.localHost" /></el-form-item>
          <el-form-item label="本地监听端口"><el-input-number v-model="form.localPort" :min="1" :max="65535" /></el-form-item>
        </template>
        <p v-if="exposeWarning" class="warn-text">当前监听地址不是回环地址，代理或转发端口可能暴露到局域网，请确认安全风险。</p>
        <el-form-item label="自动重连"><el-switch v-model="form.autoReconnect" /></el-form-item>
        <el-form-item label="启用"><el-switch v-model="form.enabled" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" @click="save">保存</el-button>
      </template>
    </el-dialog>

    <HostKeyDialog
      :visible="hostKeyVisible"
      :candidate="candidate"
      :loading="confirming"
      @cancel="hostKeyVisible = false"
      @confirm="confirmHostKey"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { useAppStore, unwrap } from '../stores/app';
import HostKeyDialog from '../components/HostKeyDialog.vue';
import TunnelCard from '../components/TunnelCard.vue';
import type { HostKeyCandidate, TunnelConfig, TunnelRuntime, TunnelStatus, TunnelType } from '../../shared/types';

const store = useAppStore();
const dialogVisible = ref(false);
const editingId = ref<string | null>(null);
const hostKeyVisible = ref(false);
const confirming = ref(false);
const pendingTunnelId = ref<string | null>(null);
const candidate = ref<HostKeyCandidate | null>(null);
const form = reactive({
  name: '',
  hostId: '',
  type: 'local' as TunnelType,
  localHost: '127.0.0.1',
  localPort: 13306,
  remoteHost: '127.0.0.1',
  remotePort: 3306,
  autoReconnect: false,
  enabled: true,
});

const statusOrder: Record<TunnelStatus, number> = {
  failed: 0,
  starting: 1,
  stopping: 2,
  running: 3,
  stopped: 4,
};

const exposeWarning = computed(() => !['127.0.0.1', 'localhost', '::1'].includes(form.localHost) && form.type !== 'remote'
  || (form.type === 'remote' && !['127.0.0.1', 'localhost', '::1'].includes(form.remoteHost)));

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
  if (store.tunnels.length > 0) return '隧道均已停止，可直接在下方卡片启动。';
  return '还没有隧道，添加主机后即可建立转发。';
});

function formatEventTime(value: number) {
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString('zh-CN', { hour12: false });
  }
  return date.toLocaleString('zh-CN', { hour12: false });
}

async function refresh() {
  store.tunnels = unwrap(await window.desktop.tunnel.list());
  const runtime = unwrap(await window.desktop.tunnel.runtime());
  store.runtime = Object.fromEntries(runtime.map((item) => [item.tunnelId, item]));
}

function openCreate() {
  editingId.value = null;
  form.name = '';
  form.hostId = store.hosts[0]?.id ?? '';
  form.type = 'local';
  form.localHost = '127.0.0.1';
  form.localPort = 13306;
  form.remoteHost = '127.0.0.1';
  form.remotePort = 3306;
  form.autoReconnect = false;
  form.enabled = true;
  dialogVisible.value = true;
}

function openEdit(row: TunnelConfig) {
  editingId.value = row.id;
  form.name = row.name;
  form.hostId = row.hostId;
  form.type = row.type;
  form.localHost = row.localHost;
  form.localPort = row.localPort;
  form.remoteHost = row.remoteHost ?? '127.0.0.1';
  form.remotePort = row.remotePort ?? 3306;
  form.autoReconnect = row.autoReconnect;
  form.enabled = row.enabled;
  dialogVisible.value = true;
}

async function save() {
  try {
    const payload = {
      name: form.name,
      hostId: form.hostId,
      type: form.type,
      localHost: form.localHost,
      localPort: form.localPort,
      remoteHost: form.type === 'dynamic' ? undefined : form.remoteHost,
      remotePort: form.type === 'dynamic' ? undefined : form.remotePort,
      autoReconnect: form.autoReconnect,
      enabled: form.enabled,
    };
    if (editingId.value) unwrap(await window.desktop.tunnel.update(editingId.value, payload));
    else unwrap(await window.desktop.tunnel.create(payload));
    dialogVisible.value = false;
    await refresh();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '保存失败');
  }
}

async function start(id: string) {
  try {
    unwrap(await window.desktop.tunnel.start(id));
  } catch (error) {
    const err = error as Error & { code?: string; details?: HostKeyCandidate };
    if (err.code === 'HOST_KEY_UNKNOWN') {
      pendingTunnelId.value = id;
      candidate.value = err.details ?? null;
      hostKeyVisible.value = true;
      return;
    }
    ElMessage.error(err.message);
  }
}

async function confirmHostKey() {
  const tunnel = store.tunnels.find((item) => item.id === pendingTunnelId.value);
  if (!tunnel) return;
  confirming.value = true;
  try {
    unwrap(await window.desktop.ssh.confirmHostKey(tunnel.hostId));
    hostKeyVisible.value = false;
    unwrap(await window.desktop.tunnel.start(tunnel.id));
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '启动失败');
  } finally {
    confirming.value = false;
  }
}

async function stop(id: string) {
  try {
    unwrap(await window.desktop.tunnel.stop(id));
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '停止失败');
  }
}

async function restart(id: string) {
  try {
    unwrap(await window.desktop.tunnel.restart(id));
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '重启失败');
  }
}

async function remove(id: string) {
  const status = runtimeOf(id).status;
  if (status === 'running' || status === 'starting' || status === 'stopping') {
    ElMessage.warning('运行中的隧道禁止直接删除，请先停止');
    return;
  }
  await ElMessageBox.confirm('确认删除该隧道？', '删除隧道', { type: 'warning' });
  try {
    unwrap(await window.desktop.tunnel.delete(id));
    await refresh();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '删除失败');
  }
}

onMounted(async () => {
  if (!store.ready) await store.bootstrap();
  else store.logs = unwrap(await window.desktop.log.list({ limit: 50 }));
});
</script>
