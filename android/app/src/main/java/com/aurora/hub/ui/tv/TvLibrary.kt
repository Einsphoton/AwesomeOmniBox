package com.aurora.hub.ui.tv

import android.net.Uri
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
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.aurora.hub.AppViewModel
import com.aurora.hub.data.FavoriteItem
import com.aurora.hub.data.HistoryItem
import com.aurora.hub.ui.common.AuroraImage
import com.aurora.hub.ui.common.EmptyPane
import com.aurora.hub.ui.common.formatDuration
import com.aurora.hub.ui.common.formatRelative
import com.aurora.hub.ui.common.imageUrl
import com.aurora.hub.ui.theme.AuroraColors

@Composable
fun TvLibraryScreen(viewModel: AppViewModel, nav: NavHostController) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val base = viewModel.repository.baseUrl
    var tab by remember { mutableStateOf(0) }
    var history by remember { mutableStateOf<List<HistoryItem>>(emptyList()) }
    var favorites by remember { mutableStateOf<List<FavoriteItem>>(emptyList()) }

    LaunchedEffect(Unit) {
        viewModel.repository.history().onSuccess { history = it }
        viewModel.repository.favorites().onSuccess { favorites = it }
    }

    Column(Modifier.fillMaxSize().background(AuroraColors.Background).padding(horizontal = 56.dp, vertical = 30.dp)) {
        TvTopNav(
            current = "library",
            serverLabel = if (state.prefs.mode == com.aurora.hub.data.HubMode.LOCAL) "本机引擎" else state.prefs.serverUrl,
            online = state.ready,
            onNavigate = { route -> if (route != "library") nav.navigate(route) },
        )
        Spacer(Modifier.height(20.dp))
        Row(verticalAlignment = Alignment.Bottom) {
            Column {
                Text("我的片库", color = AuroraColors.Ink, fontSize = 30.sp, fontFamily = FontFamily.Serif)
                Text("${history.size} 条记录 · ${favorites.size} 部收藏", color = AuroraColors.Muted, fontSize = 9.sp)
            }
            Spacer(Modifier.width(40.dp))
            listOf("观看记录", "我的片单").forEachIndexed { index, label ->
                Text(
                    label,
                    color = if (tab == index) AuroraColors.GoldLight else AuroraColors.Muted,
                    fontSize = 12.sp,
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(if (tab == index) AuroraColors.Gold.copy(alpha = 0.1f) else Color.Transparent)
                        .clickable { tab = index }
                        .padding(horizontal = 14.dp, vertical = 8.dp),
                )
                Spacer(Modifier.width(4.dp))
            }
        }
        Spacer(Modifier.height(16.dp))
        when {
            tab == 0 && history.isEmpty() -> EmptyPane("还没有观看记录", "播放任意内容后，进度会自动保存在这里。")
            tab == 1 && favorites.isEmpty() -> EmptyPane("片单还是空的", "在详情页按确认键即可加入片单。")
            tab == 0 -> LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(history, key = { it.key }) { item ->
                    TvHistoryRow(item, base, state.settings.imageProxy) {
                        nav.navigate("detail/${Uri.encode(item.sourceId)}/${Uri.encode(item.vodId)}")
                    }
                }
            }
            else -> LazyVerticalGrid(
                columns = GridCells.Fixed(6),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                items(favorites, key = { it.key }) { item ->
                    TvPosterCard(
                        vod = item.vod.copy(sourceId = item.sourceId, sourceName = item.sourceName),
                        baseUrl = base,
                        imageProxy = state.settings.imageProxy,
                        focused = false,
                        onClick = { nav.navigate("detail/${Uri.encode(item.sourceId)}/${Uri.encode(item.vod.vodId)}") },
                        onFocused = {},
                        cardWidth = 154,
                    )
                }
            }
        }
    }
}

@Composable
private fun TvHistoryRow(item: HistoryItem, base: String?, proxy: Boolean, onClick: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) 1.015f else 1f, label = "tvHistory")
    Row(
        Modifier
            .fillMaxWidth()
            .scale(scale)
            .onFocusChanged { focused = it.isFocused }
            .clip(RoundedCornerShape(9.dp))
            .background(if (focused) AuroraColors.Gold.copy(alpha = 0.1f) else AuroraColors.Surface)
            .border(2.dp, if (focused) AuroraColors.Gold else Color.Transparent, RoundedCornerShape(9.dp))
            .clickable { onClick() }
            .padding(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.width(150.dp).aspectRatio(16f / 9f).clip(RoundedCornerShape(5.dp)).background(AuroraColors.SurfaceHigh)) {
            AuroraImage(
                url = imageUrl(item.vodPic, base, proxy),
                contentDescription = item.vodName,
                modifier = Modifier.fillMaxSize(),
                fallbackText = item.vodName,
            )
            Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(3.dp).background(Color.White.copy(alpha = 0.2f))) {
                val fraction = if (item.duration > 0) (item.position.toFloat() / item.duration).coerceIn(0f, 1f) else 0f
                Box(Modifier.fillMaxWidth(fraction).height(3.dp).background(AuroraColors.Gold))
            }
        }
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Text(item.vodName, color = AuroraColors.Ink, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text("${item.episodeName} · ${item.sourceName}", color = AuroraColors.Muted, fontSize = 8.5.sp, maxLines = 1)
            Text(
                "${formatDuration(item.position)} / ${formatDuration(item.duration)} · ${formatRelative(item.updatedAt)}",
                color = AuroraColors.Muted2,
                fontSize = 8.sp,
            )
        }
        Text("继续观看", color = if (focused) AuroraColors.GoldLight else AuroraColors.Muted, fontSize = 9.sp)
    }
}
