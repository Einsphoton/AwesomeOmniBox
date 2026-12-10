package com.aurora.hub.ui.phone

import android.net.Uri
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.statusBarsPadding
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
import kotlinx.coroutines.launch
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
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
import com.aurora.hub.ui.common.LoadingPane
import com.aurora.hub.ui.common.VodPoster
import com.aurora.hub.ui.common.formatDuration
import com.aurora.hub.ui.common.formatRelative
import com.aurora.hub.ui.common.imageUrl
import com.aurora.hub.ui.theme.AuroraColors

@Composable
fun PhoneLibraryScreen(viewModel: AppViewModel, nav: NavHostController) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val base = viewModel.repository.baseUrl
    var tab by remember { mutableStateOf(0) }
    var history by remember { mutableStateOf<List<HistoryItem>>(emptyList()) }
    var favorites by remember { mutableStateOf<List<FavoriteItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(Unit) {
        viewModel.repository.history().onSuccess { history = it }
        viewModel.repository.favorites().onSuccess { favorites = it }
        loading = false
    }

    Column(Modifier.fillMaxSize().background(AuroraColors.Background).statusBarsPadding()) {
        Column(Modifier.padding(horizontal = 18.dp, vertical = 14.dp)) {
            Text("我的片库", color = AuroraColors.Ink, fontSize = 28.sp, fontFamily = FontFamily.Serif)
            Text("跨片源的进度与收藏", color = AuroraColors.Muted, fontSize = 9.5.sp)
        }
        Row(Modifier.padding(horizontal = 18.dp), horizontalArrangement = Arrangement.spacedBy(18.dp)) {
            listOf("观看记录" to history.size, "我的片单" to favorites.size).forEachIndexed { index, pair ->
                Column(Modifier.clickable { tab = index }) {
                    Text(
                        "${pair.first} ${pair.second}",
                        color = if (tab == index) AuroraColors.GoldLight else AuroraColors.Muted,
                        fontSize = 12.sp,
                        fontWeight = if (tab == index) FontWeight.SemiBold else FontWeight.Normal,
                    )
                    Spacer(Modifier.height(5.dp))
                    Box(
                        Modifier
                            .width(if (tab == index) 22.dp else 0.dp)
                            .height(2.dp)
                            .background(AuroraColors.Gold),
                    )
                }
            }
        }
        Spacer(Modifier.height(10.dp))

        when {
            loading -> LoadingPane("正在读取片库…")
            tab == 0 && history.isEmpty() -> EmptyPane("还没有观看记录", "播放任意内容后，进度会自动保存在这里。")
            tab == 1 && favorites.isEmpty() -> EmptyPane("片单还是空的", "在详情页点一下收藏，就能在这里找到。")
            tab == 0 -> LazyColumn(
                contentPadding = PaddingValues(horizontal = 18.dp, vertical = 10.dp),
                verticalArrangement = Arrangement.spacedBy(9.dp),
            ) {
                items(history, key = { it.key }) { item ->
                    HistoryRow(item, base, state.settings.imageProxy) {
                        nav.navigate("detail/${Uri.encode(item.sourceId)}/${Uri.encode(item.vodId)}")
                    }
                }
            }
            else -> LazyVerticalGrid(
                columns = GridCells.Fixed(3),
                contentPadding = PaddingValues(horizontal = 18.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                items(favorites, key = { it.key }) { item ->
                    Box {
                        VodPoster(
                            vod = item.vod.copy(sourceId = item.sourceId, sourceName = item.sourceName),
                            baseUrl = base,
                            imageProxy = state.settings.imageProxy,
                            onClick = { nav.navigate("detail/${Uri.encode(item.sourceId)}/${Uri.encode(item.vod.vodId)}") },
                            width = 108,
                        )
                        Text(
                            "移除",
                            color = Color.White.copy(alpha = 0.75f),
                            fontSize = 8.sp,
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .padding(4.dp)
                                .clip(RoundedCornerShape(4.dp))
                                .background(Color.Black.copy(alpha = 0.6f))
                                .clickable {
                                    scope.launch {
                                        viewModel.repository.toggleFavorite(item.sourceId, item.sourceName, item.vod)
                                        favorites = favorites.filter { it.key != item.key }
                                    }
                                }
                                .padding(horizontal = 5.dp, vertical = 2.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun HistoryRow(item: HistoryItem, base: String?, proxy: Boolean, onClick: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(AuroraColors.Surface)
            .clickable { onClick() }
            .padding(9.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier
                .width(112.dp)
                .aspectRatio(16f / 9f)
                .clip(RoundedCornerShape(6.dp))
                .background(AuroraColors.SurfaceHigh),
        ) {
            AuroraImage(
                url = imageUrl(item.vodPic, base, proxy),
                contentDescription = item.vodName,
                modifier = Modifier.fillMaxSize(),
                fallbackText = item.vodName,
            )
            Box(
                Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .height(2.dp)
                    .background(Color.White.copy(alpha = 0.2f)),
            ) {
                val fraction = if (item.duration > 0) (item.position.toFloat() / item.duration).coerceIn(0f, 1f) else 0f
                Box(Modifier.fillMaxWidth(fraction).height(2.dp).background(AuroraColors.Gold))
            }
        }
        Spacer(Modifier.width(11.dp))
        Column(Modifier.weight(1f)) {
            Text(item.vodName, color = AuroraColors.Ink, fontSize = 12.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text("${item.episodeName} · ${item.sourceName}", color = AuroraColors.Muted, fontSize = 8.5.sp, maxLines = 1)
            Spacer(Modifier.height(5.dp))
            Text(
                "${formatDuration(item.position)} / ${formatDuration(item.duration)} · ${formatRelative(item.updatedAt)}",
                color = AuroraColors.Muted2,
                fontSize = 8.sp,
            )
        }
    }
}
