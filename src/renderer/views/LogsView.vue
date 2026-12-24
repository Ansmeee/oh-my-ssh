<template>
  <div class="page logs-page">
    <div class="page-header">
      <h2>日志</h2>
      <div>
        <el-select v-model="level" clearable placeholder="级别" style="width: 120px; margin-right: 8px" @change="reload">
          <el-option label="debug" value="debug" />
          <el-option label="info" value="info" />
          <el-option label="warn" value="warn" />
          <el-option label="error" value="error" />
        </el-select>
        <el-input v-model="keyword" placeholder="错误检索" style="width: 200px; margin-right: 8px" @keyup.enter="reload" />
        <el-button @click="reload">查询</el-button>
        <el-button type="danger" @click="clear">清理日志</el-button>
      </div>
    </div>
    <div class="surface">
      <div class="surface-head">实时事件</div>
      <el-table :data="filteredLive" size="small" max-height="240">
        <el-table-column label="时间" width="180">
          <template #default="{ row }">{{ formatTime(row.timestamp) }}</template>
        </el-table-column>
        <el-table-column prop="level" label="级别" width="90" />
        <el-table-column prop="eventType" label="事件" width="140" />
        <el-table-column prop="message" label="内容" />
      </el-table>
    </div>
    <div class="surface">
      <div class="surface-head">历史日志</div>
      <el-table :data="rows" size="small">
        <el-table-column label="时间" width="180">
          <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
        </el-table-column>
        <el-table-column prop="level" label="级别" width="90" />
        <el-table-column prop="tunnelName" label="隧道" width="140" />
        <el-table-column prop="eventType" label="事件" width="140" />
        <el-table-column prop="message" label="内容" />
      </el-table>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { useAppStore, unwrap } from '../stores/app';
import type { LogLevel, TunnelLogRecord } from '../../shared/types';

const store = useAppStore();
const level = ref<LogLevel | ''>('');
const keyword = ref('');
const rows = ref<TunnelLogRecord[]>([]);

const filteredLive = computed(() =>
  store.liveLogs.filter((item) => {
    if (level.value && item.level !== level.value) return false;
    if (keyword.value && !item.message.includes(keyword.value)) return false;
    return true;
  }),
);

function formatTime(value: number) {
  return new Date(value).toLocaleString('zh-CN', { hour12: false });
}

async function reload() {
  rows.value = unwrap(
    await window.desktop.log.list({
      level: level.value || undefined,
      keyword: keyword.value || undefined,
      limit: 300,
    }),
  );
}

async function clear() {
  unwrap(await window.desktop.log.clear());
  store.liveLogs = [];
  await reload();
  ElMessage.success('日志已清理');
}

onMounted(async () => {
  if (!store.ready) await store.bootstrap();
  await reload();
});
</script>
