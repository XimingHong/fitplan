import { createSSRApp } from 'vue';
import App from './App.vue';
import { setupPinia } from './stores/index';

export function createApp() {
  const app = createSSRApp(App);
  setupPinia(app);
  return { app };
}
