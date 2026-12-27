# SubWeb

基于上游 [CareyWang/sub-web](https://github.com/CareyWang/sub-web) 精简与深度定制的 [subconverter](https://github.com/tindy2013/subconverter) 前端界面，采用 Vue 3 + Element Plus + Vite 8 构建。

## 相对上游的主要改动

- **页面与交互定制**：默认进阶模式，移除多余控件与路由；新增 Clash / Mihomo、sing-box、Surge、Quantumult X、Loon、Surfboard 一键导入，支持 UDP / TFO 三态策略及自定义参数覆盖与回填。
- **配置自动化管理**：受信任用户可通过 GitHub Issue 模板自助提交、更新或删除远程配置；GitHub Actions 自动校验权限、规则安全与构建后入库关闭 Issue，前端运行时动态拉取最新 `remote-configs/registry.json`（离线自动回退内置清单），无需重启容器。
- **容器运行时变量注入**：通过 `docker/40-subweb-config.sh` 在容器启动时生成 `config.js`，后端地址等参数从静态构建产物中剥离，无需为修改环境变量重新构建镜像。
- **极致精简与依赖升级**：清理旧版图标、多余工具与无用依赖（移除 `vue-router`、`sass`、Babel 解析器等），升级至最新 Vite 8 / Vue 3 / ESLint 10。

## Docker 部署

```yaml
services:
  subweb:
    image: misakamoe/subweb:latest
    restart: unless-stopped
    environment:
      # Subconverter 后端地址（必填；写裸域名即可，自动补全 /sub?）
      VITE_SUBCONVERTER_DEFAULT_BACKEND: https://your-backend.example
      # 以下均为可选；短链与配置上传默认留空隐藏，填上自建接口即自动启用：
      # VITE_MYURLS_API: https://your-short-url.example/short
      # VITE_CONFIG_UPLOAD_API: https://your-upload.example/upload
      # VITE_REMOTE_CONFIG_REGISTRY_URL: https://raw.githubusercontent.com/Misakamoe/SubWeb/master/remote-configs/registry.json
      # VITE_REMOTE_CONFIG_BASE_URL: https://raw.githubusercontent.com/Misakamoe/SubWeb/master/remote-configs/files/
```

本地构建：

```bash
docker build -t misakamoe/subweb:latest .
```

## 远程配置管理（Issue 自动化）

1. **添加信任账号**：在 [remote-configs/trusted-users.json](remote-configs/trusted-users.json) 中加入 GitHub 用户名，或在仓库 **Settings -> Secrets and variables -> Actions -> Variables** 添加 `TRUSTED_CONFIG_USERS`（逗号分隔用户名）。仓库所有者默认拥有权限。
2. **提交 / 更新 / 删除**：在仓库 **Issues -> New issue** 选择「提交 / 更新配置」或「删除配置」按提示填写即可。
   - 新增配置统一归入网页的 `Extra` 分组；
   - 支持直接粘贴配置全文（托管至 `remote-configs/files/`）或填写 GitHub Raw / Gist 直链（`.ini` / `.txt` / `.conf`）；
   - 仅原作者本人或仓库管理员可更新/删除对应配置，内置预设只读不可覆盖。

## 本地开发与校验

需要 Node.js 24.x 与 Yarn：

```bash
yarn install
yarn dev
yarn lint
node --test tests/subscription-workflows.test.mjs
node --test tests/remote-config-automation.test.mjs
yarn build
```

## 致谢与许可证

- 上游项目：[CareyWang/sub-web](https://github.com/CareyWang/sub-web)
- 转换后端：[tindy2013/subconverter](https://github.com/tindy2013/subconverter)
- 许可证：MIT License（见 [LICENSE](LICENSE)）
