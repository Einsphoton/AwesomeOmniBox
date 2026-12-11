package com.aurora.hub.ui.tv

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import com.aurora.hub.AppUiState
import com.aurora.hub.AppViewModel
import com.aurora.hub.cast.CastBus
import com.aurora.hub.data.HubMode
import com.aurora.hub.engine.EngineState
import com.aurora.hub.ui.theme.AuroraColors

@Composable
fun TvApp(viewModel: AppViewModel) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val cast by CastBus.request.collectAsStateWithLifecycle()
    if (cast != null) {
        key(cast) { TvCastPlayer(cast!!) { CastBus.clear() } }
        return
    }
    when {
        state.onboarding -> TvOnboarding(viewModel, state)
        state.connecting && !state.ready -> TvConnecting(state)
        state.error != null && !state.ready -> TvConnectError(viewModel, state)
        else -> TvShell(viewModel)
    }
}

@Composable
private fun TvShell(viewModel: AppViewModel) {
    val nav = rememberNavController()
    NavHost(navController = nav, startDestination = "home") {
        composable("home") { TvHomeScreen(viewModel, nav) }
        composable("browse") { TvBrowseScreen(viewModel, nav) }
        composable("search") { TvSearchScreen(viewModel, nav) }
        composable("library") { TvLibraryScreen(viewModel, nav) }
        composable("settings") { TvSettingsScreen(viewModel, nav) }
        composable("detail/{source}/{id}") { entry ->
            TvDetailScreen(
                viewModel = viewModel,
                nav = nav,
                sourceId = entry.arguments?.getString("source").orEmpty(),
                vodId = entry.arguments?.getString("id").orEmpty(),
            )
        }
        composable("player") { TvPlayerScreen(viewModel, nav) }
    }
}

@Composable
private fun TvOnboarding(viewModel: AppViewModel, state: AppUiState) {
    var mode by remember { mutableStateOf(HubMode.LOCAL) }
    var server by remember { mutableStateOf(state.prefs.serverUrl) }
    val localFocus = remember { FocusRequester() }

    androidx.compose.runtime.LaunchedEffect(Unit) {
        kotlinx.coroutines.delay(300)
        runCatching { localFocus.requestFocus() }
    }

    Row(
        Modifier
            .fillMaxSize()
            .background(
                Brush.horizontalGradient(
                    listOf(Color(0xFF0B1412), AuroraColors.Background, AuroraColors.Background),
                ),
            )
            .padding(horizontal = 72.dp, vertical = 56.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Box(
                Modifier.size(58.dp).clip(RoundedCornerShape(16.dp)).background(Color(0xFF161A20))
                    .border(1.dp, AuroraColors.Gold.copy(alpha = 0.3f), RoundedCornerShape(16.dp)),
                contentAlignment = Alignment.Center,
            ) { Text("✦", color = AuroraColors.Gold, fontSize = 28.sp) }
            Spacer(Modifier.height(22.dp))
            Text("极光影视", color = AuroraColors.Ink, fontSize = 54.sp, fontFamily = FontFamily.Serif, fontWeight = FontWeight.SemiBold)
            Text("AURORA TV · MEDIA HUB", color = AuroraColors.Gold, fontSize = 10.sp, letterSpacing = 4.sp)
            Spacer(Modifier.height(16.dp))
            Text(
                "把散落的片源，收进一束光。\n选择数据来自手机本机，还是家里的 NAS。",
                color = AuroraColors.Muted,
                fontSize = 14.sp,
                lineHeight = 25.sp,
            )
            Spacer(Modifier.height(34.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(7.dp).clip(CircleShape).background(AuroraColors.Ok))
                Spacer(Modifier.width(9.dp))
                Text("Android TV 7.0+ · 遥控器优化界面", color = AuroraColors.Muted2, fontSize = 10.sp)
            }
        }
        Spacer(Modifier.width(80.dp))
        Column(Modifier.width(520.dp)) {
            TvModeCard(
                selected = mode == HubMode.LOCAL,
                title = "本机模式",
                badge = "推荐",
                description = "在电视/盒子里直接运行 OmniBox 兼容引擎，无需 NAS。首次启动需要几秒。",
                modifier = Modifier.focusRequester(localFocus),
                onClick = { mode = HubMode.LOCAL },
            )
            Spacer(Modifier.height(12.dp))
            TvModeCard(
                selected = mode == HubMode.REMOTE,
                title = "连接 NAS",
                description = "连接 Docker 中运行的 Aurora Hub，多端共享片源、收藏与观看进度。",
                onClick = { mode = HubMode.REMOTE },
            )
            if (mode == HubMode.REMOTE) {
                Spacer(Modifier.height(14.dp))
                OutlinedTextField(
                    value = server,
                    onValueChange = { server = it },
                    label = { Text("Hub 地址") },
                    placeholder = { Text("http://192.168.1.10:8080") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                )
            }
            Spacer(Modifier.height(24.dp))
            Button(
                onClick = { viewModel.completeOnboarding(mode, server) },
                modifier = Modifier.fillMaxWidth().height(50.dp),
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(containerColor = AuroraColors.Gold, contentColor = AuroraColors.GoldInk),
            ) {
                Text(if (mode == HubMode.LOCAL) "启动本机引擎" else "连接 Hub", fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Composable
private fun TvModeCard(
    selected: Boolean,
    title: String,
    description: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    badge: String? = null,
) {
    var focused by remember { mutableStateOf(false) }
    Row(
        modifier
            .fillMaxWidth()
            .onFocusChanged { focused = it.isFocused }
            .clip(RoundedCornerShape(12.dp))
            .background(
                if (selected) AuroraColors.Gold.copy(alpha = 0.09f) else if (focused) Color.White.copy(alpha = 0.06f) else AuroraColors.Surface,
            )
            .border(
                2.dp,
                if (focused) AuroraColors.Gold else if (selected) AuroraColors.Gold.copy(alpha = 0.4f) else AuroraColors.Line,
                RoundedCornerShape(12.dp),
            )
            .clickable { onClick() }
            .padding(18.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, color = AuroraColors.Ink, fontSize = 16.sp, fontWeight = FontWeight.Medium)
                if (badge != null) {
                    Spacer(Modifier.width(8.dp))
                    Text(
                        badge,
                        color = AuroraColors.GoldInk,
                        fontSize = 8.sp,
                        modifier = Modifier.clip(RoundedCornerShape(4.dp)).background(AuroraColors.Gold).padding(horizontal = 6.dp, vertical = 2.dp),
                    )
                }
            }
            Spacer(Modifier.height(5.dp))
            Text(description, color = AuroraColors.Muted, fontSize = 10.5.sp, lineHeight = 17.sp)
        }
        Box(
            Modifier.size(22.dp).border(1.5.dp, if (selected) AuroraColors.Gold else AuroraColors.Muted2, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            if (selected) Box(Modifier.size(11.dp).clip(CircleShape).background(AuroraColors.Gold))
        }
    }
}

@Composable
private fun TvConnecting(state: AppUiState) {
    val label = when (val engine = state.engineState) {
        is EngineState.Copying -> "正在释放本机引擎…"
        is EngineState.Starting -> "正在启动 Node 运行时…"
        is EngineState.Ready -> "正在读取片源与设置…"
        is EngineState.Failed -> engine.message
        else -> if (state.prefs.mode == HubMode.LOCAL) "正在准备本机引擎…" else "正在连接 Hub…"
    }
    Column(
        Modifier.fillMaxSize().background(AuroraColors.Background),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        CircularProgressIndicator(color = AuroraColors.Gold, strokeWidth = 2.dp, modifier = Modifier.size(38.dp))
        Spacer(Modifier.height(20.dp))
        Text("AURORA TV", color = AuroraColors.Gold, fontSize = 10.sp, letterSpacing = 4.sp)
        Spacer(Modifier.height(10.dp))
        Text(label, color = AuroraColors.Ink, fontSize = 16.sp)
        Spacer(Modifier.height(6.dp))
        Text(
            if (state.prefs.mode == HubMode.LOCAL) "首次启动约 5–15 秒" else state.prefs.serverUrl,
            color = AuroraColors.Muted,
            fontSize = 10.sp,
        )
    }
}

@Composable
private fun TvConnectError(viewModel: AppViewModel, state: AppUiState) {
    Column(
        Modifier.fillMaxSize().background(AuroraColors.Background),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("连接没有成功", color = AuroraColors.Ink, fontSize = 30.sp, fontFamily = FontFamily.Serif)
        Spacer(Modifier.height(10.dp))
        Text(state.error ?: "未知错误", color = AuroraColors.Muted, fontSize = 12.sp, textAlign = TextAlign.Center)
        Spacer(Modifier.height(24.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            TvActionButton("重试") { viewModel.retry() }
            TvActionButton("重新选择", primary = false) { viewModel.reopenOnboarding() }
            TvActionButton("改用本机", primary = false) { viewModel.switchServer(HubMode.LOCAL, state.prefs.serverUrl) }
        }
    }
}
