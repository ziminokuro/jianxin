<script setup>
import { ref } from 'vue'
import { ArrowRight, KeyRound, Radio, Eye, EyeOff, Server } from 'lucide-vue-next'
import { address, token, status, authError, login, desktop, openLocal } from './useRelay'
import Topology from './Topology.vue'
const server = ref(address.value),
  key = ref(token.value),
  show = ref(false)
</script>
<template>
  <main class="login-shell">
    <section class="login-card">
      <div class="login-art">
        <div class="brand">
          <img src="/mark.svg" alt="" />
          间信
        </div>
        <div class="login-copy">
          <span class="mono">ONEBOT WORKSPACE</span>
          <h1>
            你的私人
            <br />
            Agent 工作区
            <span>。</span>
          </h1>
          <p>通过自己的onebot服务器，在一个地方与所有 Agent 对话。</p>
        </div>
        <Topology />
        <div class="login-foot">
          <Radio :size="15" />
          OneBot v11
        </div>
      </div>
      <form class="login-form" @submit.prevent="login(server, key)">
        <span class="login-icon"><KeyRound :size="23" /></span>
        <h2>连接工作区</h2>
        <template v-if="desktop">
          <p>第一次使用？在这台电脑上创建或打开私人工作区。</p>
          <button
            type="button"
            class="primary"
            :disabled="status === 'connecting'"
            @click="openLocal"
          >
            <Server :size="16" />
            打开本机工作区
          </button>
          <div class="remote-divider">或连接已有的 onebot 服务器</div>
        </template>
        <p v-else>使用onebot服务器启动时生成的令牌登录。</p>
        <label>
          服务器地址
          <input
            v-model="server"
            placeholder="https://chat.example.com"
            type="url"
            required
            spellcheck="false"
          />
        </label>
        <label>
          工作区令牌
          <div class="password">
            <input
              v-model="key"
              :type="show ? 'text' : 'password'"
              placeholder="输入工作区令牌"
              required
              autocomplete="current-password"
            />
            <button
              type="button"
              @click="show = !show"
              :aria-label="show ? '隐藏令牌' : '显示令牌'"
            >
              <component :is="show ? EyeOff : Eye" :size="17" />
            </button>
          </div>
        </label>
        <p v-if="authError" class="error" role="alert">{{ authError }}</p>
        <button
          :class="desktop ? 'secondary remote-login' : 'primary'"
          :disabled="status === 'connecting'"
        >
          {{ status === 'connecting' ? '正在连接…' : '进入工作区' }}
          <ArrowRight :size="16" />
        </button>
        <small v-if="!desktop">
          <Server :size="14" />
          本机令牌保存在服务器的 data/owner.key
        </small>
      </form>
    </section>
  </main>
</template>
