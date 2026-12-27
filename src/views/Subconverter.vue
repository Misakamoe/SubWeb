<template>
  <div>
    <el-row style="margin-top: 10px">
      <el-col>
        <el-card ref="converterCard">
          <template #header>
            <div class="page-header">
              <span class="page-title">
                Subscription Converter
                <svg-icon icon-class="github" @click="goToProject" />
              </span>
              <span class="backend-version">{{ backendVersion }}</span>
            </div>
          </template>
          <el-container>
            <el-form class="converter-form" :model="form" label-width="5rem" label-position="left" style="width: 100%">
              <el-form-item label="模式设置:">
                <el-radio v-model="advanced" value="2">进阶模式</el-radio>
              </el-form-item>
              <el-form-item label="订阅链接:">
                <el-input v-model="form.sourceSubUrl" type="textarea" :rows="5"
                  placeholder="订阅或节点链接（SS / VLESS / HY2 / TUIC 等），每行一个或用 | 分隔" @blur="saveSubUrl" />
              </el-form-item>
              <el-form-item label="客户端:">
                <el-select v-model="form.clientType" style="width: 100%">
                  <el-option v-for="(v, k) in options.clientTypes" :key="k" :label="k" :value="v"></el-option>
                </el-select>
              </el-form-item>

              <div v-if="advanced === '2'">
                <el-form-item label="远程配置:">
                  <el-select v-model="form.remoteConfig" allow-create filterable placeholder="请选择" popper-class="remote-config-menu" style="width: 100%">
                    <el-option-group v-for="group in options.remoteConfig" :key="group.label" :label="group.label">
                      <el-option v-for="item in group.options" :key="item.value" :label="item.label"
                        :value="item.value"></el-option>
                    </el-option-group>
                  </el-select>
                </el-form-item>
                <el-form-item label="Include:">
                  <el-input v-model="form.includeRemarks" placeholder="节点名包含的关键字，支持正则" />
                </el-form-item>
                <el-form-item label="Exclude:">
                  <el-input v-model="form.excludeRemarks" placeholder="节点名不包含的关键字，支持正则" />
                </el-form-item>
                <el-form-item label="FileName:">
                  <el-input v-model="form.filename" placeholder="返回的订阅文件名" />
                </el-form-item>

                <!-- 避免名称输入框所在的 label 插槽将点击转发给右侧值框。 -->
                <el-form-item v-for="(param, i) in customParams" :key="i" label-width="50%" for="">
                  <template #label>
                    <el-input v-model="param.name" placeholder="自定义参数名" aria-label="自定义参数名">
                      <template #suffix>
                        <div style="width: 10px;">:</div>
                      </template>
                    </el-input>
                  </template>
                  <el-input v-model="param.value" placeholder="自定义参数内容" aria-label="自定义参数内容">
                    <template #suffix>
                      <el-button link :icon="Delete" style="margin-right: 5px" @click="customParams.splice(i, 1)" />
                    </template>
                  </el-input>
                </el-form-item>

                <el-form-item label-width="0px">
                  <el-row class="options-row">
                    <el-col>
                      <el-checkbox v-model="form.nodeList" border>Node List</el-checkbox>
                    </el-col>
                    <el-popover placement="bottom-end" trigger="click" :width="260" :popper-options="popoverOptions" v-model:visible="form.extraset">
                      <template #reference>
                        <el-button>更多选项</el-button>
                      </template>
                      <el-row>
                        <el-checkbox v-model="form.emoji">Emoji</el-checkbox>
                      </el-row>
                      <el-row>
                        <el-checkbox v-model="form.scv">跳过证书验证</el-checkbox>
                      </el-row>
                      <div class="transport-settings">
                        <div v-for="field in ['udp', 'tfo']" :key="field" class="transport-setting">
                          <span :title="field === 'tfo' ? 'TCP Fast Open' : 'UDP 转发'">{{ field.toUpperCase() }}</span>
                          <el-radio-group
                            :model-value="form[field] === null ? 'default' : form[field]"
                            @change="form[field] = $event === 'default' ? null : $event"
                            :aria-label="field.toUpperCase() + ' 策略'"
                          >
                            <el-radio-button value="default">默认</el-radio-button>
                            <el-radio-button :value="true">开启</el-radio-button>
                            <el-radio-button :value="false">关闭</el-radio-button>
                          </el-radio-group>
                        </div>
                        <small>默认不传参数，沿用后端及源节点设置</small>
                      </div>
                      <el-row>
                        <el-checkbox v-model="form.expand">展开规则</el-checkbox>
                      </el-row>
                      <el-row>
                        <el-checkbox v-model="form.appendType">节点类型</el-checkbox>
                      </el-row>
                      <el-row>
                        <el-checkbox v-model="form.sort">排序节点</el-checkbox>
                      </el-row>
                    </el-popover>
                    <el-popover placement="top-end" title="自定义转换参数" trigger="hover">
                      <template #reference>
                        <el-button @click="addCustomParam" aria-label="添加自定义转换参数">
                          <el-icon><Plus /></el-icon>
                        </el-button>
                      </template>
                      <el-link type="primary" :href="subDocAdvanced" target="_blank" :icon="InfoFilled">参考文档</el-link>
                    </el-popover>
                  </el-row>
                </el-form-item>
              </div>

              <div style="margin-top: 20px"></div>

              <el-divider content-position="center">
                <el-icon><MagicStick /></el-icon>
              </el-divider>

              <el-form-item label="定制订阅:">
                <el-input class="copy-content" disabled :model-value="customSubUrl">
                  <template #append>
                    <el-button :icon="DocumentCopy" @click="copyToClipboard(customSubUrl)">复制</el-button>
                  </template>
                </el-input>
              </el-form-item>
              <el-form-item v-if="hasShortUrlApi" label="订阅短链:">
                <el-input class="copy-content" disabled :model-value="curtomShortSubUrl">
                  <template #append>
                    <el-button :icon="DocumentCopy" @click="copyToClipboard(curtomShortSubUrl)">复制</el-button>
                  </template>
                </el-input>
              </el-form-item>

              <!-- 操作按钮组 -->
              <el-form-item class="actions-row" label-width="0px" style="margin-top: 20px">
                <el-button
                  :style="hasShortUrlApi ? buttonStyle : wideButtonStyle"
                  type="danger"
                  @click="makeUrlClick"
                  :disabled="!canGenerateUrl">
                  生成订阅链接
                </el-button>
                <el-button
                  v-if="hasShortUrlApi"
                  :style="buttonStyle"
                  type="danger"
                  @click="makeShortUrlClick"
                  :loading="loading"
                  :disabled="!canGenerateShortUrl">
                  生成短链接
                </el-button>
              </el-form-item>

              <el-form-item class="actions-row" label-width="0px">
                <el-button
                  v-if="hasConfigUploadApi"
                  :style="buttonStyle"
                  type="primary"
                  @click="dialogUploadConfigVisible = true"
                  :icon="UploadFilled"
                  :loading="loading">
                  上传配置
                </el-button>
                <el-button
                  :class="['client-import-button', { 'client-import-button--wide': !hasConfigUploadApi }]"
                  type="primary"
                  @click="importToClient"
                  :icon="Connection"
                  :title="clientImport.hint || '需要已安装支持对应导入协议的客户端'"
                  :disabled="!clientImport.href">
                  {{ clientImport.label }}
                </el-button>
                <small v-if="clientImport.hint" class="import-hint">{{ clientImport.hint }}</small>
              </el-form-item>

              <el-form-item class="actions-row" label-width="0px">
                <el-button
                  :style="{ width: '290px' }"
                  type="primary"
                  @click="dialogLoadConfigVisible = true"
                  :icon="CopyDocument"
                  :loading="loading">
                  从 URL 解析
                </el-button>
              </el-form-item>
            </el-form>
          </el-container>
        </el-card>
      </el-col>
    </el-row>

    <!-- 配置上传对话框 -->
    <ConfigUploadDialog
      v-model:visible="dialogUploadConfigVisible"
      :upload-config="uploadConfig"
      :result-url="uploadResultUrl"
      :loading="uploading"
      @cancel="handleUploadCancel"
      @confirm="handleConfigUpload"
    />

    <!-- URL解析对话框 -->
    <UrlParseDialog
      v-model:visible="dialogLoadConfigVisible"
      :load-config="loadConfig"
      :loading="parsing"
      @cancel="handleLoadCancel"
      @confirm="handleUrlParse"
    />
  </div>
</template>

<script>
import { h, markRaw } from 'vue';
import {
  Connection,
  CopyDocument,
  Delete,
  DocumentCopy,
  InfoFilled,
  MagicStick,
  Plus,
  UploadFilled
} from '@element-plus/icons-vue';

// 导入配置
import { CONSTANTS } from '@/config/constants';
import { CLIENT_TYPES, getClientImport } from '@/config/client-types';
import { REMOTE_CONFIGS } from '@/config/remote-configs';

// 导入Composables
import { useSubscriptionForm, addCustomParam, saveSubUrl as saveSubscriptionUrl } from '@/composables/useSubscriptionForm';
import { useSubscription } from '@/composables/useSubscription';
import { useGeneratedLinks } from '@/composables/useGeneratedLinks'

// 导入工具函数
import { getLocalStorageItem } from '@/utils/storage';
import { copyText } from '@/utils/clipboard';
import { formatErrorMessage } from '@/utils/formatters'

// 导入服务
import { BackendService } from '@/services/backendService';
import { ShortUrlService } from '@/services/shortUrlService';
import { ConfigUploadService } from '@/services/configUploadService';
import { RemoteConfigService } from '@/services/remoteConfigService';

// 导入组件
import ConfigUploadDialog from '@/components/ConfigUploadDialog.vue';
import SvgIcon from '@/components/SvgIcon/index.vue';
import UrlParseDialog from '@/components/UrlParseDialog.vue';

export default {
  name: 'Subconverter',
  components: {
    ConfigUploadDialog,
    SvgIcon,
    UrlParseDialog,
    MagicStick,
    Plus
  },
  data() {
    const subscriptionForm = useSubscriptionForm();

    return {
      // 配置选项
      options: {
        clientTypes: CLIENT_TYPES,
        remoteConfig: REMOTE_CONFIGS
      },

      // 状态
      backendVersion: "",
      popoverOptions: null,
      generatedLinks: useGeneratedLinks(),
      uploading: false,
      parsing: false,
      dialogUploadConfigVisible: false,
      loadConfig: "",
      dialogLoadConfigVisible: false,
      uploadConfig: "",
      uploadResultUrl: "",
      subDocAdvanced: CONSTANTS.DOC_ADVANCED,
      shortUrlApi: CONSTANTS.SHORT_URL_API,
      configUploadApi: CONSTANTS.CONFIG_UPLOAD_API,

      // 合并表单状态
      ...subscriptionForm
    };
  },
  computed: {
    // 图标组件经 computed 暴露，避免放入 data 被转换为响应式对象
    Connection() {
      return Connection;
    },

    CopyDocument() {
      return CopyDocument;
    },

    Delete() {
      return Delete;
    },

    DocumentCopy() {
      return DocumentCopy;
    },

    InfoFilled() {
      return InfoFilled;
    },

    UploadFilled() {
      return UploadFilled;
    },

    // 按钮统一样式
    buttonStyle() {
      return { width: '140px' };
    },

    wideButtonStyle() {
      return { width: '290px' };
    },

    hasShortUrlApi() {
      return Boolean(this.shortUrlApi);
    },

    hasConfigUploadApi() {
      return Boolean(this.configUploadApi);
    },

    canGenerateShortUrl() {
      return this.hasShortUrlApi && this.customSubUrl.length > 0 && !this.loading;
    },

    canGenerateUrl() {
      return this.form.sourceSubUrl.length > 0 && this.form.clientType;
    },

    clientImport() {
      return getClientImport(this.customSubUrl, this.generatedLinks.importUrl)
    },

    customSubUrl() {
      return this.generatedLinks.longUrl
    },

    curtomShortSubUrl() {
      return this.generatedLinks.shortUrl
    },

    loading() {
      return this.uploading || this.parsing || this.generatedLinks.pending
    }
  },
  watch: {
    dialogUploadConfigVisible(visible) {
      if (!visible) {
        this.uploadResultUrl = "";
      }
    }
  },
  created() {
    document.title = "Subscription Converter";

    // 获取 url cache
    if (CONSTANTS.USE_STORAGE) {
      const cachedUrl = getLocalStorageItem('sourceSubUrl');
      if (cachedUrl) {
        this.form.sourceSubUrl = cachedUrl;
      }
    }
  },
  mounted() {
    const boundary = this.$refs.converterCard.$el
    this.popoverOptions = markRaw({
      modifiers: [
        { name: 'preventOverflow', options: { boundary, padding: 20 } },
        { name: 'flip', options: { boundary, padding: 20 } }
      ]
    })
    this.form.clientType = CONSTANTS.DEFAULT_CLIENT_TYPE;
    this.getBackendVersion();
    this.refreshRemoteConfigs();

    // 延迟加载隐私提示，避免阻塞页面初始化
    this.notifyTimer = setTimeout(() => {
      this.notify();
    }, 1000);
  },
  beforeUnmount() {
    clearTimeout(this.notifyTimer);
  },
  methods: {
    async copyToClipboard(text, successMessage = "Copied!") {
      if (!text) {
        return false;
      }

      const copied = await copyText(text);
      if (copied) {
        this.$message.success({ message: successMessage, grouping: true });
      } else {
        this.$message.error("复制失败，请手动选中链接复制");
      }

      return copied;
    },

    goToProject() {
      window.open(CONSTANTS.PROJECT, '_blank', 'noopener,noreferrer');
    },

    importToClient() {
      const { href, hint } = this.clientImport
      if (!href) {
        this.$message.error(hint || '请先生成订阅链接')
        return false
      }

      window.open(href, '_self')
      return true
    },

    makeUrlClick() {
      const url = this.makeUrl(this.form, this.advanced, this.customParams)
      if (url) {
        this.generatedLinks.setLongUrl(url)
        this.copyToClipboard(this.customSubUrl, "定制订阅已复制到剪贴板")
      } else if (!this.form.customBackend && !CONSTANTS.DEFAULT_BACKEND) {
        this.$message.error("未配置转换后端，请先设置环境变量 VITE_SUBCONVERTER_DEFAULT_BACKEND")
      } else {
        this.$message.error("订阅链接与客户端为必填项")
      }
    },

    async makeShortUrlClick() {
      if (!this.hasShortUrlApi) {
        this.$message.warning('当前未启用短链接服务')
        return false
      }
      if (this.customSubUrl === '') {
        this.$message.warning('请先生成订阅链接，再获取对应短链接')
        return false
      }
      try {
        const shortUrl = await this.generatedLinks.shorten(
          url => ShortUrlService.generateShortUrl(this.$axios, url, this.shortUrlApi)
        )
        if (shortUrl) await this.copyToClipboard(shortUrl, '短链接已复制到剪贴板')
      } catch (error) {
        this.$message.error('短链接获取失败：' + formatErrorMessage(error))
      }
    },

    async confirmUploadConfig() {
      if (this.uploading) return
      if (!this.hasConfigUploadApi) {
        this.$message.warning('当前未启用远程配置上传服务')
        return false
      }
      if (this.uploadConfig.trim() === '') {
        this.$message.warning('远程配置不能为空')
        return false
      }
      this.uploading = true
      try {
        const result = await ConfigUploadService.uploadConfig(this.$axios, this.uploadConfig, copyText, this.configUploadApi)
        this.form.remoteConfig = result.url
        if (result.copied) {
          this.$message.success('远程配置上传成功，配置链接已复制到剪贴板，有效期三个月望知悉')
          this.dialogUploadConfigVisible = false
          this.uploadConfig = ''
          this.uploadResultUrl = ''
        } else {
          this.$message.error('复制失败，请手动选中链接复制')
          this.uploadResultUrl = result.url
        }
      } catch (error) {
        this.$message.error('远程配置上传失败: ' + formatErrorMessage(error))
      } finally {
        this.uploading = false
      }
    },

    handleUploadCancel() {
      if (this.uploading) return
      this.uploadConfig = ""
      this.uploadResultUrl = ""
      this.dialogUploadConfigVisible = false
    },

    handleConfigUpload(configContent) {
      if (this.uploading) return
      this.uploadConfig = configContent
      return this.confirmUploadConfig()
    },

    handleLoadCancel() {
      if (this.parsing) return
      this.loadConfig = ""
      this.dialogLoadConfigVisible = false
    },

    handleUrlParse(url) {
      if (this.parsing) return
      this.loadConfig = url
      return this.confirmLoadConfig()
    },

    async confirmLoadConfig() {
      if (this.parsing) return
      this.parsing = true
      try {
        const url = await ShortUrlService.resolveUrl(this.loadConfig)
        const result = this.parseUrl(url)
        if (!result.success) {
          this.$message.error(result.message)
          return false
        }
        this.form = result.form
        this.customParams = result.customParams
        this.dialogLoadConfigVisible = false
        this.loadConfig = ''
        this.$message.success('长/短链接已成功解析为订阅信息')
        return true
      } catch (error) {
        this.$message.error(formatErrorMessage(error))
        return false
      } finally {
        this.parsing = false
      }
    },

    async getBackendVersion() {
      this.backendVersion = await BackendService.getBackendVersion(this.$axios);
    },

    async refreshRemoteConfigs() {
      const latest = await RemoteConfigService.fetchRemoteConfigs(this.$axios);
      if (latest) {
        this.options.remoteConfig = latest;
      }
    },

    notify() {
      this.$notify({
        title: "FBI WARNING",
        type: "warning",
        customClass: 'subscription-notice',
        message: h(
          "i",
          { style: "color: teal" },
          "你正在使用原神自助下载服务"
        )
      });
    },

    // 表单相关方法
    saveSubUrl() {
      saveSubscriptionUrl(this.form);
    },

    addCustomParam() {
      addCustomParam(this.customParams);
    },

    // 使用 composables
    ...useSubscription(CONSTANTS.DEFAULT_BACKEND)
  }
};
</script>

<style scoped>
:global(.subscription-notice) {
  max-width: calc(100vw - 32px);
}

:global(.remote-config-menu .el-select-group__title) {
  border-bottom: 1px solid var(--el-border-color-lighter);
}

:global(.remote-config-menu .el-select-group .el-select-dropdown__item) {
  padding-left: 28px;
}

.converter-form :deep(label.el-form-item__label) {
  pointer-events: none;
}

.page-header,
.page-title {
  display: flex;
  align-items: center;
  gap: 12px;
}

.page-header {
  justify-content: space-between;
  flex-wrap: wrap;
}

.backend-version {
  overflow-wrap: anywhere;
}

.transport-settings {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 6px 0;
  padding: 10px 0;
  border-block: 1px solid var(--el-border-color-lighter);
}

.transport-setting {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.transport-settings small,
.import-hint {
  color: var(--el-text-color-regular);
  font-size: 12px;
  line-height: 1.5;
}

.import-hint {
  width: 100%;
  text-align: center;
}

.actions-row :deep(.client-import-button) {
  width: 140px;
  min-width: max-content;
}

.actions-row :deep(.client-import-button--wide) {
  width: 290px;
}

/* el-form-item__content 在 Element Plus 中是 flex 容器，text-align 无法居中按钮 */
.actions-row :deep(.el-form-item__content) {
  justify-content: center;
  gap: 10px;
}

.actions-row :deep(.el-button) {
  max-width: 100%;
  margin-left: 0;
}

/* el-form-item__content 为 flex 容器，行宽默认由内容撑开，需显式占满 */
.options-row {
  width: 100%;
  align-items: center;
  gap: 10px;
}

.options-row :deep(.el-button) {
  margin-left: 0;
}

/* 占满剩余空间，将右侧选项按钮推至行尾 */
.options-row :deep(.el-col) {
  flex: 1;
}

@media (max-width: 600px) {
  .options-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
  }

  .options-row :deep(.el-button),
  .options-row :deep(.el-checkbox) {
    width: 100%;
    margin: 0;
    justify-content: center;
  }

  .actions-row :deep(.el-button) {
    flex: 1 1 140px;
  }
}
</style>
