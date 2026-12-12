import { createApp } from 'vue'
import App from './App.vue'
import './style.css'
createApp(App).mount('#app')

if (
  import.meta.env.PROD &&
  location.protocol !== 'jianxin:' &&
  'serviceWorker' in navigator &&
  !window.Capacitor?.isNativePlatform?.()
) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
}
