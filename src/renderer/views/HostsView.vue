<template>
  <div class="page">
    <div class="page-header">
      <h2>SSH 主机</h2>
      <el-button type="primary" @click="openCreate">新增主机</el-button>
    </div>
    <div class="surface">
    <el-table :data="store.hosts" size="small">
      <el-table-column prop="name" label="名称" />
      <el-table-column prop="host" label="地址" />
      <el-table-column prop="port" label="端口" width="80" />
      <el-table-column prop="username" label="用户" width="120" />
      <el-table-column label="认证" width="80">
        <template #default="{ row }">{{ row.authType === 'password' ? '密码' : '私钥' }}</template>
      </el-table-column>
      <el-table-column label="操作" width="280">
        <template #default="{ row }">
          <el-button size="small" @click="test(row.id)">测试连接</el-button>
          <el-button size="small" @click="openEdit(row)">编辑</el-button>
          <el-button size="small" type="danger" @click="remove(row.id)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
    </div>

    <el-dialog v-model="dialogVisible" :title="editingId ? '编辑主机' : '新增主机'" width="560px">
      <el-form label-width="110px">
        <el-form-item label="显示名称"><el-input v-model="form.name" /></el-form-item>
        <el-form-item label="SSH 地址"><el-input v-model="form.host" /></el-form-item>
        <el-form-item label="端口"><el-input-number v-model="form.port" :min="1" :max="65535" /></el-form-item>
        <el-form-item label="用户名"><el-input v-model="form.username" /></el-form-item>
        <el-form-item label="认证方式">
          <el-radio-group v-model="form.authType">
            <el-radio value="private_key">私钥</el-radio>
            <el-radio value="password">密码</el-radio>
          </el-radio-group>
        </el-form-item>
        <template v-if="form.authType === 'private_key'">
          <el-form-item label="私钥路径">
            <el-input v-model="form.privateKeyPath">
              <template #append><el-button @click="pickKey">浏览</el-button></template>
            </el-input>
          </el-form-item>
          <el-form-item label="私钥口令">
            <el-input v-model="form.passphrase" type="password" show-password placeholder="可选，保存到系统密钥库" />
          </el-form-item>
        </template>
        <el-form-item v-else label="登录密码">
          <el-input
            v-model="form.password"
            type="password"
            show-password
            :placeholder="editingId ? '留空则保持原密码' : '保存到系统密钥库'"
          />
        </el-form-item>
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
import { onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { useAppStore, unwrap } from '../stores/app';
import HostKeyDialog from '../components/HostKeyDialog.vue';
import type { AuthType, HostConfig, HostKeyCandidate } from '../../shared/types';

const store = useAppStore();
const dialogVisible = ref(false);
const editingId = ref<string | null>(null);
const hostKeyVisible = ref(false);
const confirming = ref(false);
const pendingHostId = ref<string | null>(null);
const candidate = ref<HostKeyCandidate | null>(null);
const form = reactive({
  name: '',
  host: '127.0.0.1',
  port: 22,
  username: '',
  authType: 'private_key' as AuthType,
  privateKeyPath: '',
  passphrase: '',
  password: '',
});

onMounted(async () => {
  if (!store.ready) await store.bootstrap();
});

function resetForm() {
  form.name = '';
  form.host = '127.0.0.1';
  form.port = 22;
  form.username = '';
  form.authType = 'private_key';
  form.privateKeyPath = '';
  form.passphrase = '';
  form.password = '';
}

function openCreate() {
  editingId.value = null;
  resetForm();
  dialogVisible.value = true;
}

function openEdit(row: HostConfig) {
  editingId.value = row.id;
  form.name = row.name;
  form.host = row.host;
  form.port = row.port;
  form.username = row.username;
  form.authType = row.authType;
  form.privateKeyPath = row.privateKeyPath ?? '';
  form.passphrase = '';
  form.password = '';
  dialogVisible.value = true;
}

async function pickKey() {
  const result = await window.desktop.dialog.openPrivateKey();
  if (result.success && result.data) form.privateKeyPath = result.data;
}

async function refresh() {
  store.hosts = unwrap(await window.desktop.host.list());
}

async function save() {
  try {
    const payload =
      form.authType === 'password'
        ? {
            name: form.name,
            host: form.host,
            port: form.port,
            username: form.username,
            authType: 'password' as const,
            password: form.password || undefined,
          }
        : {
            name: form.name,
            host: form.host,
            port: form.port,
            username: form.username,
            authType: 'private_key' as const,
            privateKeyPath: form.privateKeyPath,
            passphrase: form.passphrase || undefined,
          };
    if (editingId.value) unwrap(await window.desktop.host.update(editingId.value, payload));
    else unwrap(await window.desktop.host.create(payload));
    dialogVisible.value = false;
    await refresh();
    ElMessage.success('已保存');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '保存失败');
  }
}

async function test(id: string) {
  try {
    unwrap(await window.desktop.ssh.testConnection(id));
    ElMessage.success('连接成功');
  } catch (error) {
    const err = error as Error & { code?: string; details?: HostKeyCandidate };
    if (err.code === 'HOST_KEY_UNKNOWN') {
      pendingHostId.value = id;
      candidate.value = err.details ?? unwrap(await window.desktop.ssh.inspectHostKey(id));
      hostKeyVisible.value = true;
      return;
    }
    ElMessage.error(err.message);
  }
}

async function confirmHostKey() {
  if (!pendingHostId.value) return;
  confirming.value = true;
  try {
    unwrap(await window.desktop.ssh.confirmHostKey(pendingHostId.value));
    hostKeyVisible.value = false;
    unwrap(await window.desktop.ssh.testConnection(pendingHostId.value));
    ElMessage.success('已信任 Host Key，连接成功');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '确认失败');
  } finally {
    confirming.value = false;
  }
}

async function remove(id: string) {
  await ElMessageBox.confirm('删除主机将同时删除其隧道配置，确认继续？', '删除主机', { type: 'warning' });
  try {
    unwrap(await window.desktop.host.delete(id));
    await refresh();
    store.tunnels = unwrap(await window.desktop.tunnel.list());
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '删除失败');
  }
}
</script>
