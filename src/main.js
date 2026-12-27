import { createApp } from 'vue'
import App from './App.vue'
import { setupElementPlus } from '@/plugins/element-plus'
import { setupAxios } from '@/plugins/axios'

const app = createApp(App)

setupElementPlus(app)
setupAxios(app)

app.mount('#app')
