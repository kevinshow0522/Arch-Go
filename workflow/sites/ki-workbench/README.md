# KI 建筑项目云端服务

仅所有者可访问。旧网页和侧栏已撤下，根地址返回空的 HTTP 410 响应。保留原域名、数据接口和存储绑定。

## 读取与发布

- `/mcp` 使用 Sites 的客户端 OAuth。四个工具仅供对话调用，不声明页面资源。
- `ki_cloud_list_projects` 列出发布版本。`ki_cloud_get_project` 分页读取项目快照和附件目录。
- 发布前先读取当前 revision，再以真实来源版本调用 `ki_cloud_publish_progress`。同一请求重试沿用 request_id。旧版本、同版不同内容和并发覆盖均会被拒绝。
- `ki_cloud_publish_artifact` 上传用户选定的成果，单个文件最多 6 MB。只有图片和 PDF 可内联显示。

服务端通过 `OAI-Sites-Authorization` 使用原有平台服务授权，由平台验证并消耗该请求头。`POST /api/publication` 只接收 JSON，拒绝带 Origin 的浏览器写请求。读取使用现有的 GET 项目和附件接口。保持所有者私有访问策略。

D1 保存进度快照与发布历史，R2 保存选定文件。发布不会回写本机项目库、创建设计确认、完成任务或运行本地软件。

## 验证

使用 Node.js 24，依次运行 `npm ci`、`node --test tests/*.test.mjs` 和 `npm run build`。测试使用隔离数据。
