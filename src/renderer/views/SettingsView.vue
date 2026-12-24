<template>
  <div class="page">
    <div class="page-header">
      <h2>设置</h2>
    </div>
    <div class="surface settings-panel">
      <el-form label-width="160px">
        <el-form-item label="SSH 可执行文件">
          <el-input v-model="form.sshPath" placeholder="留空则自动检测系统 ssh" />
        </el-form-item>
        <el-form-item label="当前检测结果">
          <span v-if="store.ssh.available">{{ store.ssh.path }}（{{ store.ssh.version }}）</span>
          <span v-else class="warn-text">{{ store.ssh.error || '未检测到 OpenSSH' }}</span>
        </el-form-item>
        <el-form-item label="日志级别">
          <el-select v-model="form.logLevel">
            <el-option label="debug" value="debug" />
            <el-option label="info" value="info" />
            <el-option label="warn" value="warn" />
            <el-option label="error" value="error" />
          </el-select>
        </el-form-item>
        <el-form-item label="日志保留天数">
          <el-input-number v-model="form.logRetentionDays" :min="1" :max="365" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="save">保存</el-button>
          <el-button @click="detect">重新检测 SSH</el-button>
        </el-form-item>
      </el-form>
      <p class="muted">关闭主窗口后应用仍留在任务栏，隧道继续运行。任务栏会显示当前运行隧道、运行时长和上下行速率。从任务栏、托盘或菜单栏可重新打开窗口；退出应用时会回收全部 SSH 子进程。</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive } from 'vue';
import { ElMessage } from 'element-plus';
import { useAppStore, unwrap } from '../stores/app';
import type { LogLevel } from '../../shared/types';

const store = useAppStore();
const form = reactive({
  sshPath: '',
  logLevel: 'info' as LogLevel,
  logRetentionDays: 14,
});

onMounted(async () => {
  if (!store.ready) await store.bootstrap();
  form.sshPath = store.settings.sshPath;
  form.logLevel = store.settings.logLevel;
  form.logRetentionDays = store.settings.logRetentionDays;
});

async function save() {
  try {
    store.settings = unwrap(await window.desktop.settings.update({ ...form }));
    store.ssh = unwrap(await window.desktop.ssh.detect());
    ElMessage.success('设置已保存');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '保存失败');
  }
}

async function detect() {
  store.ssh = unwrap(await window.desktop.ssh.detect());
}
</script>
