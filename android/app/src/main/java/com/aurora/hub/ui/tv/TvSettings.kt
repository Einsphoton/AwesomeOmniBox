package com.aurora.hub.ui.tv

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.aurora.hub.AppUpdateState
import com.aurora.hub.AppViewModel
import com.aurora.hub.BuildConfig
import com.aurora.hub.data.HubMode
import com.aurora.hub.data.SourceInfo
import com.aurora.hub.ui.theme.AuroraColors

@Composable
fun TvSettingsScreen(viewModel: AppViewModel, nav: NavHostController) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val appUpdate by viewModel.appUpdate.collectAsStateWithLifecycle()
    var reload by remember { mutableStateOf(0) }

    LaunchedEffect(reload) { viewModel.refreshSources() }

    Column(Modifier.fillMaxSize().background(AuroraColors.Background).padding(horizontal = 56.dp, vertical = 30.dp)) {
        TvTopNav(
            current = "settings",
            serverLabel = if (state.prefs.mode == HubMode.LOCAL) "本机引擎" else state.prefs.serverUrl,
            online = state.ready,
            onNavigate = nav::openTvTab,
        )
        Spacer(Modifier.height(20.dp))
        Row(verticalAlignment = Alignment.Bottom) {
            Column(Modifier.weight(1f)) {
                Text("设置", color = AuroraColors.Ink, fontSize = 30.sp, fontFamily = FontFamily.Serif)
                Text("连接、播放行为与片源", color = AuroraColors.Muted, fontSize = 9.sp)
            }
            Text(
                "按确认键操作 · 返回键退出",
                color = AuroraColors.Muted2,
                fontSize = 8.sp,
            )
        }
        Spacer(Modifier.height(12.dp))
        LazyColumn(
            contentPadding = PaddingValues(bottom = 20.dp),
            verticalArrangement = Arrangement.spacedBy(9.dp),
        ) {
            item {
                TvSettingsCard("连接方式") {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(
                                if (state.prefs.mode == HubMode.LOCAL) "本机引擎" else "NAS · 远程 Hub",
                                color = AuroraColors.Ink,
                                fontSize = 13.sp,
                            )
                            Text(
                                if (state.prefs.mode == HubMode.LOCAL) "运行在设备内 · 无需 NAS" else state.prefs.serverUrl,
                                color = AuroraColors.Muted,
                                fontSize = 9.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                if (state.ready) "已连接 · ${state.health?.engine ?: ""} · v${state.health?.version ?: ""}" else "未连接",
                                color = if (state.ready) AuroraColors.Ok else AuroraColors.Danger,
                                fontSize = 8.5.sp,
                            )
                        }
                        TvActionButton("重新配置", primary = false) { viewModel.reopenOnboarding() }
                    }
                }
            }
            item {
                TvSettingsCard("应用更新") {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("当前版本 v${BuildConfig.VERSION_NAME}", color = AuroraColors.Ink, fontSize = 13.sp)
                            appUpdate.message?.let { Text(it, color = AuroraColors.Muted, fontSize = 10.sp) }
                        }
                        TvActionButton(
                            if (appUpdate is AppUpdateState.Available) "查看更新" else "检查更新",
                            primary = false,
                            onClick = viewModel::onAppUpdateClick,
                        )
                    }
                }
            }
            item {
                TvSettingsCard("播放与外观") {
                    TvToggleRow("自动连播", state.settings.playback.autoPlayNext) { value ->
                        viewModel.updateSettings(mapOf("playback" to mapOf("autoPlayNext" to value)))
                    }
                    TvToggleRow("记录进度", state.settings.playback.rememberProgress) { value ->
                        viewModel.updateSettings(mapOf("playback" to mapOf("rememberProgress" to value)))
                    }
                    TvToggleRow("代理封面", state.settings.imageProxy) { value ->
                        viewModel.updateSettings(mapOf("imageProxy" to value))
                    }
                    TvToggleRow("自动更新片源", state.settings.autoUpdateSources) { value ->
                        viewModel.updateSettings(mapOf("autoUpdateSources" to value))
                    }
                }
            }
            item {
                Text(
                    "片源 · ${state.sources.count { it.enabled }} / ${state.sources.size} 已启用",
                    color = AuroraColors.Ink,
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(top = 10.dp, bottom = 2.dp),
                )
            }
            items(state.sources.sortedBy { it.order }, key = { "src-${it.id}" }) { source ->
                TvSourceRow(source) { value -> viewModel.updateSource(source.id, mapOf("enabled" to value)) }
            }
            item {
                Column(Modifier.padding(top = 14.dp)) {
                    Text("AURORA TV", color = AuroraColors.Gold, fontSize = 8.sp, letterSpacing = 2.sp)
                    Spacer(Modifier.height(5.dp))
                    Text(
                        "深度片源管理（导入仓库、环境变量、聚合搜索开关）请在手机端或网页端完成；电视端专注浏览与播放。",
                        color = AuroraColors.Muted2,
                        fontSize = 8.5.sp,
                        lineHeight = 14.sp,
                    )
                }
            }
        }
    }
}

@Composable
private fun TvSettingsCard(title: String, content: @Composable () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(AuroraColors.Surface).padding(14.dp),
    ) {
        Text(title, color = AuroraColors.Muted2, fontSize = 8.sp, letterSpacing = 2.sp)
        Spacer(Modifier.height(8.dp))
        content()
    }
}

@Composable
private fun TvToggleRow(title: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    var focused by remember { mutableStateOf(false) }
    Row(
        Modifier.fillMaxWidth().padding(vertical = 3.dp).onFocusChanged { focused = it.isFocused }
            .clip(RoundedCornerShape(6.dp))
            .background(if (focused) Color.White.copy(alpha = 0.06f) else Color.Transparent)
            .clickable { onChange(!checked) }
            .padding(horizontal = 6.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(title, color = AuroraColors.InkDim, fontSize = 11.sp, modifier = Modifier.weight(1f))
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
private fun TvSourceRow(source: SourceInfo, onToggle: (Boolean) -> Unit) {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) 1.01f else 1f, label = "sourceRow")
    Row(
        Modifier.fillMaxWidth().scale(scale).onFocusChanged { focused = it.isFocused }
            .clip(RoundedCornerShape(8.dp))
            .background(if (focused) AuroraColors.Gold.copy(alpha = 0.09f) else AuroraColors.Surface)
            .border(2.dp, if (focused) AuroraColors.Gold else Color.Transparent, RoundedCornerShape(8.dp))
            .clickable { onToggle(!source.enabled) }
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier.size(30.dp).clip(RoundedCornerShape(7.dp)).background(Color(0xFF1C2029)),
            contentAlignment = Alignment.Center,
        ) { Text(source.name.take(1), color = AuroraColors.GoldLight, fontSize = 12.sp) }
        Spacer(Modifier.width(11.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(source.name, color = AuroraColors.Ink, fontSize = 11.5.sp)
                Spacer(Modifier.width(6.dp))
                Text("v${source.version}", color = AuroraColors.Muted2, fontSize = 7.5.sp)
                if (source.indexs) {
                    Spacer(Modifier.width(6.dp))
                    Text("聚合搜索", color = AuroraColors.Teal, fontSize = 7.5.sp)
                }
            }
            Text(
                source.status?.message ?: source.group,
                color = if (source.status?.ok == false) AuroraColors.Danger else AuroraColors.Muted2,
                fontSize = 8.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Text(if (source.enabled) "已启用" else "已停用", color = if (source.enabled) AuroraColors.Ok else AuroraColors.Muted2, fontSize = 8.sp)
        Spacer(Modifier.width(10.dp))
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
}
