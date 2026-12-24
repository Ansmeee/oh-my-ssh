<template>
  <div class="page tunnel-page">
    <div class="page-header">
      <h2>隧道</h2>
      <el-button type="primary" @click="openCreate">新增隧道</el-button>
    </div>
    <div v-if="store.tunnels.length === 0" class="empty-state">暂无隧道，点击右上角新增。</div>
    <div v-else class="tunnel-list">
      <article v-for="row in store.tunnels" :key="row.id" class="tunnel-card">
        <div class="tunnel-identity">
          <strong class="tunnel-name" :title="row.name">{{ row.name }}</strong>
          <span class="muted">{{ store.hostName(row.hostId) }} · {{ typeLabel(row.type) }}</span>
        </div>
        <div class="tunnel-route">
          <div class="tunnel-forward" :title="forwardText(row)">{{ forwardText(row) }}</div>
          <div class="muted">PID {{ runtimeOf(row.id).pid ?? '-' }} · {{ reachabilityLabel(runtimeOf(row.id).targetReachability) }}</div>
        </div>
        <span class="tunnel-status" :class="runtimeOf(row.id).status">{{ statusLabel(runtimeOf(row.id).status) }}</span>
        <div class="tunnel-actions">
          <el-button size="small" :disabled="busy(row.id) || runtimeOf(row.id).status === 'running'" @click="start(row.id)">启动</el-button>
          <el-button size="small" :disabled="runtimeOf(row.id).status === 'stopped' || runtimeOf(row.id).status === 'stopping'" @click="stop(row.id)">停止</el-button>
          <el-button size="small" :disabled="busy(row.id)" @click="restart(row.id)">重启</el-button>
          <el-button size="small" @click="openEdit(row)">编辑</el-button>
          <el-button size="small" type="danger" @click="remove(row.id)">删除</el-button>
        </div>
      </article>
    </div>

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

const exposeWarning = computed(() => !['127.0.0.1', 'localhost', '::1'].includes(form.localHost) && form.type !== 'remote'
  || (form.type === 'remote' && !['127.0.0.1', 'localhost', '::1'].includes(form.remoteHost)));

onMounted(async () => {
  if (!store.ready) await store.bootstrap();
});

function runtimeOf(id: string): TunnelRuntime {
  return store.runtime[id] ?? { tunnelId: id, status: 'stopped', reconnectCount: 0, targetReachability: 'unknown' };
}

function busy(id: string) {
  const status = runtimeOf(id).status;
  return status === 'starting' || status === 'stopping';
}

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

async function refresh() {
  store.tunnels = unwrap(await window.desktop.tunnel.list());
  const runtime = unwrap(await window.desktop.tunnel.runtime());
  store.runtime = Object.fromEntries(runtime.map((item) => [item.tunnelId, item]));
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
</script>
