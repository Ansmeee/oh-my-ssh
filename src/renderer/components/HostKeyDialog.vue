<template>
  <el-dialog :model-value="visible" title="确认 Host Key" width="640px" @close="$emit('cancel')">
    <p>首次连接或尚未信任该主机。请通过可信渠道核对下列指纹，确认后再写入应用专用 known_hosts。</p>
    <p class="muted">ssh-keyscan 只能获取候选公钥，不能证明对端身份真实。</p>
    <el-table :data="candidate?.keys ?? []" size="small">
      <el-table-column prop="keyType" label="类型" width="140" />
      <el-table-column prop="fingerprintSha256" label="SHA256 指纹" />
    </el-table>
    <template #footer>
      <el-button @click="$emit('cancel')">取消</el-button>
      <el-button type="primary" :loading="loading" @click="$emit('confirm')">已核对，信任此主机</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import type { HostKeyCandidate } from '../../shared/types';

defineProps<{
  visible: boolean;
  loading?: boolean;
  candidate: HostKeyCandidate | null;
}>();

defineEmits<{
  cancel: [];
  confirm: [];
}>();
</script>
