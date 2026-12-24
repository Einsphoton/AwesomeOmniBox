package com.aurora.hub.ui.phone

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Key
import androidx.compose.material.icons.rounded.Language
import androidx.compose.material.icons.rounded.PlayCircle
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.aurora.hub.AppUpdateState
import com.aurora.hub.AppViewModel
import com.aurora.hub.BuildConfig
import com.aurora.hub.data.HubMode
import com.aurora.hub.data.PublicSettings
import com.aurora.hub.data.SourceInfo
import com.aurora.hub.ui.theme.AuroraColors

@Composable
fun PhoneSettingsScreen(viewModel: AppViewModel, nav: NavHostController) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val appUpdate by viewModel.appUpdate.collectAsStateWithLifecycle()
    val context = LocalContext.current
    var editingServer by remember { mutableStateOf(false) }
    var editingEnvOf by remember { mutableStateOf<SourceInfo?>(null) }
    var addOpen by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) { viewModel.refreshHealth() }

    LazyColumn(
        Modifier.fillMaxSize().background(AuroraColors.Background).statusBarsPadding(),
        contentPadding = PaddingValues(horizontal = 18.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Column(Modifier.padding(top = 4.dp, bottom = 8.dp)) {
                Text("设置", color = AuroraColors.Ink, fontSize = 28.sp, fontFamily = FontFamily.Serif)
                Text("连接、播放与片源", color = AuroraColors.Muted, fontSize = 9.5.sp)
            }
        }
        item {
            SettingsCard(title = "连接", icon = Icons.Rounded.Language) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            if (state.prefs.mode == HubMode.LOCAL) "本机引擎" else "NAS · 远程 Hub",
                            color = AuroraColors.Ink,
                            fontSize = 13.sp,
                        )
                        Text(
                            if (state.prefs.mode == HubMode.LOCAL) "http://127.0.0.1:8899" else state.prefs.serverUrl,
                            color = AuroraColors.Muted,
                            fontSize = 9.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            state.error ?: if (state.ready) "已连接" else "未连接",
                            color = if (state.error != null) AuroraColors.Danger else AuroraColors.Ok,
                            fontSize = 8.5.sp,
                        )
                    }
                    OutlinedButton(onClick = { editingServer = true }, shape = RoundedCornerShape(8.dp)) {
                        Text("切换", fontSize = 10.sp)
                    }
                }
                Spacer(Modifier.height(10.dp))
                Text(
                    "引擎：${state.health?.engine ?: "—"} · 版本 ${state.health?.version ?: "—"} · ${state.health?.platform ?: ""}",
                    color = AuroraColors.Muted2,
                    fontSize = 8.5.sp,
                )
                TextButton(onClick = { viewModel.refreshHealth() }) {
                    Text("刷新状态", color = AuroraColors.GoldLight, fontSize = 10.sp)
                }
            }
        }
        item {
            SettingsCard(title = "应用更新", icon = Icons.Rounded.Refresh) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("当前版本 v${BuildConfig.VERSION_NAME}", color = AuroraColors.Ink, fontSize = 13.sp)
                        appUpdate.message?.let { Text(it, color = AuroraColors.Muted, fontSize = 10.sp) }
                    }
                    OutlinedButton(
                        onClick = viewModel::onAppUpdateClick,
                        enabled = appUpdate != AppUpdateState.Checking,
                        shape = RoundedCornerShape(8.dp),
                    ) {
                        Text(if (appUpdate is AppUpdateState.Available) "查看更新" else "检查更新", fontSize = 10.sp)
                    }
                }
            }
        }
        item {
            SettingsCard(title = "播放与外观", icon = Icons.Rounded.PlayCircle) {
                SettingSwitch("自动连播", "本集结束后自动进入下一集", state.settings.playback.autoPlayNext) { value ->
                    viewModel.updateSettings(mapOf("playback" to mapOf("autoPlayNext" to value)))
                }
                SettingSwitch("记录进度", "在片源之间同步观看位置", state.settings.playback.rememberProgress) { value ->
                    viewModel.updateSettings(mapOf("playback" to mapOf("rememberProgress" to value)))
                }
                SettingSwitch("代理封面", "解决图片防盗链", state.settings.imageProxy) { value ->
                    viewModel.updateSettings(mapOf("imageProxy" to value))
                }
                SettingSwitch("自动更新片源", "每 6 小时检查内置与导入脚本", state.settings.autoUpdateSources) { value ->
                    viewModel.updateSettings(mapOf("autoUpdateSources" to value))
                }
            }
        }
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("片源", color = AuroraColors.Ink, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                    Text("${state.sources.size} 个片源 · ${state.sources.count { it.enabled }} 个已启用", color = AuroraColors.Muted2, fontSize = 8.5.sp)
                }
                IconButton(onClick = { addOpen = true }) {
                    Icon(Icons.Rounded.Add, "添加片源", tint = AuroraColors.Gold)
                }
                IconButton(onClick = { viewModel.refreshSources() }) {
                    Icon(Icons.Rounded.Refresh, "刷新", tint = AuroraColors.Muted)
                }
            }
        }
        items(state.sources.sortedBy { it.order }, key = { it.id }) { source ->
            SourceSettingsRow(
                source = source,
                onToggle = { value -> viewModel.updateSource(source.id, mapOf("enabled" to value)) },
                onIndex = { value -> viewModel.updateSource(source.id, mapOf("indexs" to value)) },
                onProbe = {
                    viewModel.probeSource(source.id) { message, ok ->
                        Toast.makeText(context, message, Toast.LENGTH_SHORT).show()
                    }
                },
                onEnv = { editingEnvOf = source },
            )
        }
        item {
            Column(Modifier.padding(vertical = 14.dp)) {
                Text("AURORA HUB", color = AuroraColors.Gold, fontSize = 8.sp, letterSpacing = 2.sp)
                Spacer(Modifier.height(6.dp))
                Text(
                    "本应用不存储、不转码任何影片。所有元数据与播放地址均来自你自行配置的第三方脚本。请遵守当地法律法规，尊重内容版权。",
                    color = AuroraColors.Muted2,
                    fontSize = 8.5.sp,
                    lineHeight = 14.sp,
                )
            }
        }
    }

    if (editingServer) {
        ServerDialog(
            currentMode = state.prefs.mode,
            currentUrl = state.prefs.serverUrl,
            onDismiss = { editingServer = false },
            onApply = { mode, url ->
                editingServer = false
                viewModel.switchServer(mode, url)
            },
        )
    }

    if (editingEnvOf != null) {
        val target = editingEnvOf!!
        EnvDialog(
            source = target,
            onDismiss = { editingEnvOf = null },
            onSave = { env ->
                editingEnvOf = null
                viewModel.updateSource(target.id, mapOf("env" to env))
                Toast.makeText(context, "环境变量已保存", Toast.LENGTH_SHORT).show()
            },
        )
    }

    if (addOpen) {
        AddSourceDialog(
            onDismiss = { addOpen = false },
            onAdd = { url, name ->
                addOpen = false
                viewModel.importScript(url, name) { result ->
                    result.onSuccess {
                        Toast.makeText(context, "已导入：新增 ${it.added} 个", Toast.LENGTH_SHORT).show()
                    }.onFailure {
                        Toast.makeText(context, it.message, Toast.LENGTH_LONG).show()
                    }
                }
            },
        )
    }
}

@Composable
private fun SettingsCard(
    title: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    content: @Composable () -> Unit,
) {
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(AuroraColors.Surface)
            .padding(14.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(icon, null, tint = AuroraColors.Gold, modifier = Modifier.size(16.dp))
            Spacer(Modifier.width(7.dp))
            Text(title, color = AuroraColors.Ink, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        }
        Spacer(Modifier.height(10.dp))
        content()
    }
}

@Composable
private fun SettingSwitch(title: String, subtitle: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(title, color = AuroraColors.InkDim, fontSize = 11.5.sp)
            Text(subtitle, color = AuroraColors.Muted2, fontSize = 8.5.sp)
        }
        Switch(
            checked = checked,
            onCheckedChange = onChange,
            colors = SwitchDefaults.colors(
                checkedThumbColor = AuroraColors.GoldInk,
                checkedTrackColor = AuroraColors.Gold,
                uncheckedThumbColor = AuroraColors.Muted,
                uncheckedTrackColor = Color.White.copy(alpha = 0.08f),
            ),
        )
    }
}

@Composable
private fun SourceSettingsRow(
    source: SourceInfo,
    onToggle: (Boolean) -> Unit,
    onIndex: (Boolean) -> Unit,
    onProbe: () -> Unit,
    onEnv: () -> Unit,
) {
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(AuroraColors.Surface)
            .padding(12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(source.name, color = AuroraColors.Ink, fontSize = 12.5.sp, fontWeight = FontWeight.Medium)
                    Spacer(Modifier.width(6.dp))
                    Text("v${source.version}", color = AuroraColors.Muted2, fontSize = 7.5.sp)
                    if (source.builtin) Text(" 内置", color = AuroraColors.Gold, fontSize = 7.5.sp)
                }
                Text(
                    source.status?.message ?: source.group,
                    color = if (source.status?.ok == false) AuroraColors.Danger else AuroraColors.Muted2,
                    fontSize = 8.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Switch(
                checked = source.enabled,
                onCheckedChange = onToggle,
                colors = SwitchDefaults.colors(
                    checkedThumbColor = AuroraColors.GoldInk,
                    checkedTrackColor = AuroraColors.Gold,
                    uncheckedThumbColor = AuroraColors.Muted,
                    uncheckedTrackColor = Color.White.copy(alpha = 0.08f),
                ),
            )
        }
        Spacer(Modifier.height(6.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                if (source.indexs) "聚合搜索：开" else "聚合搜索：关",
                color = if (source.indexs) AuroraColors.Teal else AuroraColors.Muted2,
                fontSize = 8.5.sp,
                modifier = Modifier.clickable { onIndex(!source.indexs) },
            )
            Spacer(Modifier.weight(1f))
            TextButton(onClick = onProbe) { Text("测试", fontSize = 9.sp, color = AuroraColors.GoldLight) }
            TextButton(onClick = onEnv) {
                Icon(Icons.Rounded.Key, null, tint = AuroraColors.Muted, modifier = Modifier.size(13.dp))
                Spacer(Modifier.width(3.dp))
                Text("变量", fontSize = 9.sp, color = AuroraColors.Muted)
            }
        }
    }
}

@Composable
private fun ServerDialog(
    currentMode: HubMode,
    currentUrl: String,
    onDismiss: () -> Unit,
    onApply: (HubMode, String) -> Unit,
) {
    var mode by remember { mutableStateOf(currentMode) }
    var url by remember { mutableStateOf(currentUrl) }
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = AuroraColors.Surface,
        title = { Text("数据来源", color = AuroraColors.Ink, fontSize = 16.sp) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(9.dp)).background(Color.White.copy(alpha = 0.03f)).clickable { mode = HubMode.LOCAL }.padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text("本机模式", color = AuroraColors.Ink, fontSize = 12.sp)
                        Text("在手机内运行引擎，无需 NAS", color = AuroraColors.Muted2, fontSize = 8.5.sp)
                    }
                    if (mode == HubMode.LOCAL) Icon(Icons.Rounded.Check, null, tint = AuroraColors.Gold, modifier = Modifier.size(16.dp))
                }
                Row(
                    Modifier.fillMaxWidth().clip(RoundedCornerShape(9.dp)).background(Color.White.copy(alpha = 0.03f)).clickable { mode = HubMode.REMOTE }.padding(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text("连接 NAS", color = AuroraColors.Ink, fontSize = 12.sp)
                        Text("远程 Hub，多端共享数据", color = AuroraColors.Muted2, fontSize = 8.5.sp)
                    }
                    if (mode == HubMode.REMOTE) Icon(Icons.Rounded.Check, null, tint = AuroraColors.Gold, modifier = Modifier.size(16.dp))
                }
                if (mode == HubMode.REMOTE) {
                    OutlinedTextField(
                        value = url,
                        onValueChange = { url = it },
                        label = { Text("Hub 地址") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        },
        confirmButton = {
            TextButton(onClick = { onApply(mode, url) }) { Text("应用", color = AuroraColors.Gold) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消", color = AuroraColors.Muted) } },
    )
}

@Composable
private fun EnvDialog(source: SourceInfo, onDismiss: () -> Unit, onSave: (Map<String, String>) -> Unit) {
    var text by remember {
        mutableStateOf(source.env.entries.joinToString("\n") { "${it.key}=${it.value}" })
    }
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = AuroraColors.Surface,
        title = { Text("${source.name} · 环境变量", color = AuroraColors.Ink, fontSize = 15.sp) },
        text = {
            Column {
                Text("每行一个 KEY=VALUE，注入到脚本 process.env。", color = AuroraColors.Muted, fontSize = 9.sp)
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(
                    value = text,
                    onValueChange = { text = it },
                    modifier = Modifier.fillMaxWidth().height(150.dp),
                    textStyle = androidx.compose.ui.text.TextStyle(fontSize = 10.sp, fontFamily = FontFamily.Monospace),
                )
            }
        },
        confirmButton = {
            TextButton(onClick = {
                val env = text.lines().mapNotNull { line ->
                    val index = line.indexOf('=')
                    if (index <= 0) null else line.substring(0, index).trim() to line.substring(index + 1).trim()
                }.toMap()
                onSave(env)
            }) { Text("保存", color = AuroraColors.Gold) }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消", color = AuroraColors.Muted) } },
    )
}

@Composable
private fun AddSourceDialog(onDismiss: () -> Unit, onAdd: (String, String?) -> Unit) {
    var url by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = AuroraColors.Surface,
        title = { Text("添加片源", color = AuroraColors.Ink, fontSize = 15.sp) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("粘贴 OmniBox 兼容脚本 URL，或 JSON 清单地址。", color = AuroraColors.Muted, fontSize = 9.sp)
                OutlinedTextField(
                    value = url,
                    onValueChange = { url = it },
                    label = { Text("脚本 URL") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text("显示名称（可选）") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = {
            TextButton(onClick = { if (url.isNotBlank()) onAdd(url.trim(), name.trim().ifBlank { null }) }) {
                Text("导入", color = AuroraColors.Gold)
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消", color = AuroraColors.Muted) } },
    )
}
