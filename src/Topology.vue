<script setup>
import { Server, UserRound, Bot } from 'lucide-vue-next'
</script>
<template>
  <div class="topology" role="img" aria-label="你的设备通过私人onebot服务器与 Agent 连接">
    <div class="orbit o1"></div>
    <div class="orbit o2"></div>
    <div class="wire w1"></div>
    <div class="wire w2"></div>
    <div class="node user-node"><UserRound /></div>
    <div class="node server-node"><Server /></div>
    <div class="node bot-node"><Bot /></div>
    <i class="spark s1">+</i>
    <i class="spark s2">+</i>
    <i class="spark s3">+</i>
  </div>
</template>
