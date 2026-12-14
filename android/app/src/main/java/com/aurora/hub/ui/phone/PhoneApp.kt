package com.aurora.hub.ui.phone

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
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.GridView
import androidx.compose.material.icons.rounded.Home
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.VideoLibrary
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.aurora.hub.AppUiState
import com.aurora.hub.AppViewModel
import com.aurora.hub.data.HubMode
import com.aurora.hub.engine.EngineState
import com.aurora.hub.ui.theme.AuroraColors

private data class Tab(val route: String, val label: String, val icon: androidx.compose.ui.graphics.vector.ImageVector)

private val tabs = listOf(
    Tab("home", "首页", Icons.Rounded.Home),
    Tab("browse", "浏览", Icons.Rounded.GridView),
    Tab("search", "搜索", Icons.Rounded.Search),
    Tab("library", "片库", Icons.Rounded.VideoLibrary),
    Tab("settings", "设置", Icons.Rounded.Settings),
)

@Composable
fun PhoneApp(viewModel: AppViewModel) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    when {
        state.onboarding -> PhoneOnboarding(viewModel, state)
        state.connecting && !state.ready -> PhoneConnecting(state)
        state.error != null && !state.ready -> PhoneConnectError(viewModel, state)
        else -> PhoneShell(viewModel)
    }
}

@Composable
private fun PhoneShell(viewModel: AppViewModel) {
    val nav = rememberNavController()
    val backStack by nav.currentBackStackEntryAsState()
    val route = backStack?.destination?.route
    val showBar = route in setOf("home", "browse", "search", "library", "settings")

    Scaffold(
        containerColor = AuroraColors.Background,
        bottomBar = {
            if (showBar) {
                NavigationBar(containerColor = AuroraColors.Surface, tonalElevation = 0.dp) {
                    tabs.forEach { tab ->
                        val selected = route == tab.route
                        NavigationBarItem(
                            selected = selected,
                            onClick = {
                                nav.navigate(tab.route) {
                                    popUpTo(nav.graph.startDestinationId) { saveState = true }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = { Icon(tab.icon, tab.label, modifier = Modifier.size(21.dp)) },
                            label = { Text(tab.label, fontSize = 11.sp) },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = AuroraColors.GoldLight,
                                selectedTextColor = AuroraColors.GoldLight,
                                indicatorColor = AuroraColors.Gold.copy(alpha = 0.12f),
                                unselectedIconColor = AuroraColors.Muted,
                                unselectedTextColor = AuroraColors.Muted,
                            ),
                        )
                    }
                }
            }
        },
    ) { padding ->
        NavHost(
            navController = nav,
            startDestination = "home",
            modifier = Modifier.padding(padding),
        ) {
            composable("home") { PhoneHomeScreen(viewModel, nav) }
            composable("browse") { PhoneBrowseScreen(viewModel, nav) }
            composable("search") { PhoneSearchScreen(viewModel, nav) }
            composable("library") { PhoneLibraryScreen(viewModel, nav) }
            composable("settings") { PhoneSettingsScreen(viewModel, nav) }
            composable("detail/{source}/{id}") { entry ->
                PhoneDetailScreen(
                    viewModel = viewModel,
                    nav = nav,
                    sourceId = entry.arguments?.getString("source").orEmpty(),
                    vodId = entry.arguments?.getString("id").orEmpty(),
                )
            }
            composable("player") { PhonePlayerScreen(viewModel, nav) }
        }
    }
}

@Composable
private fun PhoneOnboarding(viewModel: AppViewModel, state: AppUiState) {
    var mode by remember { mutableStateOf(HubMode.LOCAL) }
    var server by remember { mutableStateOf(state.prefs.serverUrl) }

    Column(
        Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    listOf(Color(0xFF0B1312), AuroraColors.Background, AuroraColors.Background),
                ),
            )
            .verticalScroll(rememberScrollState())
            .statusBarsPadding()
            .padding(24.dp),
    ) {
        Spacer(Modifier.height(38.dp))
        Box(
            Modifier
                .size(56.dp)
                .clip(RoundedCornerShape(16.dp))
                .background(Color(0xFF161A20))
                .border(1.dp, AuroraColors.Gold.copy(alpha = 0.3f), RoundedCornerShape(16.dp)),
            contentAlignment = Alignment.Center,
        ) {
            Text("✦", color = AuroraColors.Gold, fontSize = 26.sp)
        }
        Spacer(Modifier.height(24.dp))
        Text("极光影视", color = AuroraColors.Ink, fontSize = 38.sp, fontFamily = androidx.compose.ui.text.font.FontFamily.Serif, fontWeight = FontWeight.SemiBold)
        Text("AURORA · MEDIA HUB", color = AuroraColors.Muted, fontSize = 9.sp, letterSpacing = 3.sp)
        Spacer(Modifier.height(18.dp))
        Text(
            "把散落的片源，收进一束光。\n先选择数据来自哪里，之后可以随时切换。",
            color = AuroraColors.Muted,
            fontSize = 12.sp,
            lineHeight = 21.sp,
        )
        Spacer(Modifier.height(34.dp))

        ModeCard(
            selected = mode == HubMode.LOCAL,
            title = "本机模式",
            badge = "推荐",
            desc = "在手机里直接运行 OmniBox 兼容引擎。无需 NAS，配置保存在本机。",
            onClick = { mode = HubMode.LOCAL },
        )
        Spacer(Modifier.height(10.dp))
        ModeCard(
            selected = mode == HubMode.REMOTE,
            title = "连接 NAS",
            desc = "连接已经在 Docker 中运行的 Aurora Hub，多端共享片源、收藏与进度。",
            onClick = { mode = HubMode.REMOTE },
        )

        if (mode == HubMode.REMOTE) {
            Spacer(Modifier.height(16.dp))
            OutlinedTextField(
                value = server,
                onValueChange = { server = it },
                label = { Text("Hub 地址") },
                placeholder = { Text("http://192.168.1.10:8080") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(10.dp),
            )
        }

        Spacer(Modifier.height(26.dp))
        Button(
            onClick = { viewModel.completeOnboarding(mode, server) },
            enabled = mode == HubMode.LOCAL || server.isNotBlank(),
            modifier = Modifier.fillMaxWidth().height(50.dp),
            shape = RoundedCornerShape(12.dp),
            colors = ButtonDefaults.buttonColors(containerColor = AuroraColors.Gold, contentColor = AuroraColors.GoldInk),
        ) {
            Text(if (mode == HubMode.LOCAL) "启动本机引擎" else "连接 Hub", fontWeight = FontWeight.SemiBold)
        }
        Spacer(Modifier.height(14.dp))
        Text(
            "本机模式首次启动需要几秒；脚本执行完全在设备内完成。",
            color = AuroraColors.Muted2,
            fontSize = 9.5.sp,
            textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

@Composable
private fun ModeCard(
    selected: Boolean,
    title: String,
    desc: String,
    onClick: () -> Unit,
    badge: String? = null,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(13.dp))
            .background(if (selected) AuroraColors.Gold.copy(alpha = 0.08f) else AuroraColors.Surface)
            .border(1.dp, if (selected) AuroraColors.Gold.copy(alpha = 0.5f) else AuroraColors.Line, RoundedCornerShape(13.dp))
            .clickable { onClick() }
            .padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        androidx.compose.foundation.layout.Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(title, color = AuroraColors.Ink, fontSize = 15.sp, fontWeight = FontWeight.Medium)
                if (badge != null) {
                    Spacer(Modifier.width(7.dp))
                    Text(
                        badge,
                        color = AuroraColors.GoldInk,
                        fontSize = 8.sp,
                        modifier = Modifier
                            .clip(RoundedCornerShape(4.dp))
                            .background(AuroraColors.Gold)
                            .padding(horizontal = 5.dp, vertical = 2.dp),
                    )
                }
            }
            Spacer(Modifier.height(5.dp))
            Text(desc, color = AuroraColors.Muted, fontSize = 10.5.sp, lineHeight = 17.sp)
        }
        Spacer(Modifier.width(12.dp))
        Box(
            Modifier
                .size(20.dp)
                .border(1.5.dp, if (selected) AuroraColors.Gold else AuroraColors.Muted2, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            if (selected) Box(Modifier.size(10.dp).clip(CircleShape).background(AuroraColors.Gold))
        }
    }
    // Clickable is attached via a wrapper below because Row above is not clickable.
}

@Composable
private fun PhoneConnecting(state: AppUiState) {
    val label = when (val engine = state.engineState) {
        is EngineState.Copying -> "正在释放本机引擎…"
        is EngineState.Starting -> "正在启动 Node 运行时…"
        is EngineState.Ready -> "正在读取片源与设置…"
        is EngineState.Failed -> engine.message
        else -> if (state.prefs.mode == HubMode.LOCAL) "正在准备本机引擎…" else "正在连接 Hub…"
    }
    Column(
        Modifier.fillMaxSize().padding(32.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        CircularProgressIndicator(color = AuroraColors.Gold, strokeWidth = 2.dp, modifier = Modifier.size(34.dp))
        Spacer(Modifier.height(20.dp))
        Text("AURORA", color = AuroraColors.Gold, fontSize = 10.sp, letterSpacing = 4.sp)
        Spacer(Modifier.height(8.dp))
        Text(label, color = AuroraColors.Ink, fontSize = 15.sp)
        Spacer(Modifier.height(6.dp))
        Text(
            if (state.prefs.mode == HubMode.LOCAL) "首次启动约 5–15 秒，之后会快很多。" else state.prefs.serverUrl,
            color = AuroraColors.Muted,
            fontSize = 10.sp,
        )
    }
}

@Composable
private fun PhoneConnectError(viewModel: AppViewModel, state: AppUiState) {
    Column(
        Modifier.fillMaxSize().padding(28.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("连接没有成功", color = AuroraColors.Ink, fontSize = 22.sp, fontFamily = androidx.compose.ui.text.font.FontFamily.Serif)
        Spacer(Modifier.height(10.dp))
        Text(state.error ?: "未知错误", color = AuroraColors.Muted, fontSize = 11.sp, textAlign = TextAlign.Center, lineHeight = 18.sp)
        Spacer(Modifier.height(24.dp))
        Button(
            onClick = { viewModel.retry() },
            colors = ButtonDefaults.buttonColors(containerColor = AuroraColors.Gold, contentColor = AuroraColors.GoldInk),
        ) { Text("重试") }
        Spacer(Modifier.height(8.dp))
        TextButton(onClick = { viewModel.switchServer(HubMode.LOCAL, state.prefs.serverUrl) }) {
            Text("改用本机引擎", color = AuroraColors.GoldLight)
        }
        TextButton(onClick = { viewModel.reopenOnboarding() }) {
            Text("重新选择数据来源", color = AuroraColors.Muted)
        }
    }
}
