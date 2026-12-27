<template>
  <el-config-provider :locale="locale" :z-index="3000">
    <div id="app">
      <Subconverter />
    </div>
  </el-config-provider>
</template>

<script>
import { ElConfigProvider } from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import Subconverter from '@/views/Subconverter.vue'

export default {
  name: 'App',
  components: {
    ElConfigProvider,
    Subconverter
  },
  computed: {
    locale() {
      return zhCn
    }
  }
}
</script>
