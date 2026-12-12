<script setup>
import { Bot, Users, Orbit, Origami, Hexagon, Sparkles } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'
import { agentAvatars, endpoint, status, model, profile } from './useRelay'
const props = defineProps({
  avatar: String,
  id: Number,
  group: Boolean,
  online: { type: Boolean, default: undefined },
  small: Boolean,
})
const owner = computed(() => !props.group && props.id === model.value.userId)
const initial = computed(() => Array.from(profile.value.nickname)[0])
const key = computed(() => {
  if (owner.value) return profile.value.avatar
  return props.avatar ?? (props.group ? null : agentAvatars.value.get(props.id))
})
const imageUrl = computed(() => (key.value ? endpoint() + '/media/' + key.value : ''))
const failed = ref(false)
watch([imageUrl, status], () => {
  failed.value = false
})
const symbols = [Orbit, Origami, Hexagon, Sparkles]
</script>
<template>
  <span
    class="avatar"
    :class="[
      owner
        ? 'personal'
        : group
          ? 'lavender'
          : id === 10000
            ? 'mint'
            : ['apricot', 'lavender', 'sky', 'mint'][id % 4],
      { small },
    ]"
  >
    <img v-if="imageUrl && !failed" :key="imageUrl" :src="imageUrl" alt="" @error="failed = true" />
    <span v-else-if="owner">{{ initial }}</span>
    <component
      v-else
      :is="group ? Users : id === 10000 ? Bot : symbols[id % 4]"
      :size="small ? 18 : 23"
      :stroke-width="1.7"
    />
    <i v-if="online !== undefined" class="presence" :class="{ on: online }" />
  </span>
</template>
