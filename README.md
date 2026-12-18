# QQ 聊天分类

在 QQ NT 的最近会话中切换全部聊天、私人聊天、群组聊天和自定义分组。插件适用于 SnowLora 0.3.0 及以上版本，已适配琉璃主题（`qqnt-liuli-theme`）。

**[下载 1.2.0 安装包](https://github.com/LouisXaYu/qq-chat-categories/releases/download/v1.2.0/qq-chat-categories-1.2.0.zip)** · [查看发布记录](https://github.com/LouisXaYu/qq-chat-categories/releases)

## 安装

1. 下载发布页附件 `qq-chat-categories-1.2.0.zip`。GitHub 自动生成的 `Source code` 压缩包用于查看源码。
2. 在 SnowLora 中从本地安装该 ZIP，启用「QQ 聊天分类」。如果管理器提示重启，请完全退出 QQ 后重新打开。
3. 登录 QQ，点击左侧导航栏的文件夹图标。想把分类固定在搜索框下方，可选择「分类位置」→「搜索栏下方」。

## 日常使用

| 想做什么 | 操作 |
| --- | --- |
| 建立自己的分组 | 打开「管理分组」→「新建分组」，输入名称，搜索并勾选最近会话，保存。 |
| 快速切换分类 | 在搜索框下方的分类栏滚动鼠标滚轮或按住左键横向拖动。点击「⋯」可查看全部分类，有自定义分组时还可以按名称搜索。 |
| 只看未读 | 在分类菜单开启「只看未读」。切换分类时仍保留筛选，可在菜单关闭，或点击分类栏的「未读 ×」。 |
| 调整角标 | 打开「未读角标」，选择未读会话数或未读消息数。两种模式可分别设置是否包含免打扰会话，未读筛选沿用当前模式的设置。 |

置顶区跟随分类筛选。私人聊天只显示置顶私聊，群组聊天只显示置顶群聊，自定义分组只显示已选中的置顶会话。没有匹配项时，置顶区会隐藏。

## 兼容性与本地数据

- 筛选和计数基于 QQ 当前已加载的最近会话。QQ 更新后，列表结构变化可能影响兼容性。
- 自定义分组保存在本机，按 QQ 账号区分。当前版本通过琉璃主题的 `LiuliQQ.selfUid()` 识别账号。如果「管理分组」不可用，请先确认已登录并启用该主题。
- 日常使用无需启用 `ll-cdp` 调试接口。

## 测试与打包

在仓库根目录使用 Node.js 24 运行单元测试，无需安装第三方依赖。

```sh
node --test tests/*.test.cjs
```

可选的界面测试使用模拟会话。登录 QQ、打开主窗口并启用本机 `ll-cdp` 后，运行 `node tests/ll-cdp-smoke.cjs`。默认端口为 9333，可通过 `LL_CDP_PORT` 指定其他端口。

打包时只压缩 `qq-chat-categories/` 目录内的文件，确保 `snowlora-plugin.json` 位于 ZIP 根目录。可在 PowerShell 中执行以下命令。

```powershell
Compress-Archive -Path .\qq-chat-categories\* -DestinationPath .\qq-chat-categories-local.zip
```
