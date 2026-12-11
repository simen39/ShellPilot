# ShellPilot Web（Linux 部署）

ShellPilot Web 将 SSH、SFTP 连接运行在 Linux 服务器上；Windows 浏览器通过 HTTP/HTTPS 访问。

## 部署

1. 安装 Docker Engine 和 Docker Compose 插件。
2. 解压本发布包，在解压目录执行：
   ```sh
   cd deploy/web
   cp .env.example .env
   ```
3. 编辑 `.env`，将 `SHELLPILOT_WEB_PASSWORD` 换成至少 12 字节的高强度密码。不要把 `.env` 提交到代码仓库。
4. 在 `deploy/web` 目录启动：
   ```sh
   docker compose up -d --build
   ```
5. Windows 浏览器访问 `http://Linux服务器IP:<SHELLPILOT_WEB_PORT>` 并输入访问密码。`.env` 中的 `SHELLPILOT_WEB_PORT` 同时设置容器监听端口与 Docker 发布端口。生产环境建议用 Nginx/Caddy 配置 HTTPS，再将 `SHELLPILOT_COOKIE_SECURE=1`，反向代理需支持 WebSocket。

应用数据库、上传到服务器的本地文件和 SSH 私钥保存在 Docker 持久卷 `shellpilot-data` 中。备份时先用 `docker volume ls` 找到 Compose 创建的 `*_shellpilot-data` 卷名，再运行 `docker run --rm -v <卷名>:/data -v "$PWD":/backup alpine tar czf /backup/shellpilot-data.tgz -C /data .`。

Web 版点击“选择文件”后，浏览器会将用户选中的 Windows 文件上传到 Linux 容器的 `/data/local` 暂存，再通过 SFTP 上传到远程主机。远程文件框显示 SSH 目标主机的目录；下载文件会先保存到容器目录，并同时下载到浏览器。浏览器不会直接枚举 Windows 磁盘或目录。

服务端只监听配置端口。首次访问前请在 Linux 防火墙中按需开放端口；公网部署请优先使用 HTTPS 反向代理并限制网络访问。停止服务：`docker compose down`；数据卷不会被删除。