<template>
  <el-config-provider size="small">
    <div class="layout">
      <aside class="sidebar">
        <div class="brand">Oh-My-SSH</div>
        <router-link class="nav-item" to="/">仪表盘</router-link>
        <router-link class="nav-item" to="/hosts">SSH 主机</router-link>
        <router-link class="nav-item" to="/tunnels">隧道</router-link>
        <router-link class="nav-item" to="/logs">日志</router-link>
        <router-link class="nav-item" to="/settings">设置</router-link>
      </aside>
      <main class="content">
        <router-view />
      </main>
    </div>
  </el-config-provider>
</template>
