package com.aurora.hub.ui.tv

import androidx.activity.compose.BackHandler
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Bookmark
import androidx.compose.material.icons.rounded.BookmarkBorder
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.aurora.hub.AppViewModel
import com.aurora.hub.data.DetailVod
import com.aurora.hub.data.Episode
import com.aurora.hub.data.HistoryItem
import com.aurora.hub.ui.common.AuroraImage
import com.aurora.hub.ui.common.ErrorPane
import com.aurora.hub.ui.common.formatDuration
import com.aurora.hub.ui.common.imageUrl
import com.aurora.hub.ui.theme.AuroraColors
import kotlinx.coroutines.launch

@Composable
fun TvDetailScreen(
    viewModel: AppViewModel,
    nav: NavHostController,
    sourceId: String,
    vodId: String,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val base = viewModel.repository.baseUrl
    val scope = rememberCoroutineScope()
    var detail by remember(base, sourceId, vodId) {
        mutableStateOf(viewModel.repository.cachedDetail(sourceId, vodId))
    }
    var history by remember { mutableStateOf<HistoryItem?>(null) }
    var favorite by remember { mutableStateOf(false) }
    var loading by remember(base, sourceId, vodId) { mutableStateOf(detail == null) }
    var error by remember { mutableStateOf<String?>(null) }
    var lineIndex by remember { mutableIntStateOf(0) }
    val playFocus = remember { FocusRequester() }

    LaunchedEffect(base, sourceId, vodId) {
        launch {
            viewModel.repository.history().onSuccess { list ->
                history = list.firstOrNull { it.key == "$sourceId:$vodId" }
            }
        }
        launch {
            viewModel.repository.favorites().onSuccess { list ->
                favorite = list.any { it.key == "$sourceId:$vodId" }
            }
        }
        viewModel.repository.detail(sourceId, vodId)
            .onSuccess { data ->
                detail = data
                launch { detail = viewModel.repository.ratedDetail(sourceId, data) }
            }
            .onFailure { error = it.message }
        loading = false
        kotlinx.coroutines.delay(350)
        runCatching { playFocus.requestFocus() }
    }

    BackHandler { nav.popBackStack() }

    val data = detail
    Box(Modifier.fillMaxSize().background(AuroraColors.Background)) {
        if (data != null) {
            AuroraImage(
                url = imageUrl(data.vodBackdrop ?: data.vodPic, base, state.settings.imageProxy),
                contentDescription = data.vodName,
                modifier = Modifier.fillMaxSize(),
                fallbackText = data.vodName,
            )
            Box(
                Modifier.fillMaxSize().background(
                    Brush.horizontalGradient(0f to Color(0xF207080B), 0.55f to Color(0xD807080B), 1f to Color(0x9907080B)),
                ),
            )
            Box(
                Modifier.fillMaxSize().background(
                    Brush.verticalGradient(0f to Color(0x9907080B), 0.45f to Color(0x3307080B), 1f to AuroraColors.Background),
                ),
            )
        }

        Column(Modifier.fillMaxSize().padding(horizontal = 56.dp, vertical = 28.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                TvBackButton { nav.popBackStack() }
                Spacer(Modifier.width(18.dp))
                Text(
                    data?.sourceName ?: sourceId,
                    color = AuroraColors.GoldLight,
                    fontSize = 9.sp,
                    letterSpacing = 2.sp,
                )
                Spacer(Modifier.weight(1f))
                if (data != null) {
                    Text(
                        if (favorite) "已收藏" else "收藏",
                        color = if (favorite) AuroraColors.GoldLight else AuroraColors.Muted,
                        fontSize = 10.sp,
                        modifier = Modifier
                            .clip(RoundedCornerShape(7.dp))
                            .background(Color.White.copy(alpha = 0.06f))
                            .clickable {
                                scope.launch {
                                    viewModel.repository.toggleFavorite(sourceId, data.sourceName ?: "", data.toVod())
                                        .onSuccess { favorite = it }
                                }
                            }
                            .padding(horizontal = 13.dp, vertical = 8.dp),
                    )
                }
            }

            Spacer(Modifier.weight(1f))
            when {
                loading -> TvLoading("正在读取详情…")
                error != null || data == null -> ErrorPane(error ?: "详情为空") { nav.popBackStack() }
                else -> {
                    val line = data.playSources.getOrNull(lineIndex)
                    val episodes: List<Episode> = line?.episodes ?: emptyList()
                    val resumeIndex = if (history?.sourceIndex == lineIndex) history?.episodeIndex ?: 0 else 0
                    Row(verticalAlignment = Alignment.Bottom) {
                        Box(
                            Modifier.width(205.dp).aspectRatio(2f / 3f).clip(RoundedCornerShape(12.dp)).background(AuroraColors.SurfaceHigh)
                                .border(1.dp, Color.White.copy(alpha = 0.12f), RoundedCornerShape(12.dp)),
                        ) {
                            AuroraImage(
                                url = imageUrl(data.vodPic, base, state.settings.imageProxy),
                                contentDescription = data.vodName,
                                modifier = Modifier.fillMaxSize(),
                                fallbackText = data.vodName,
                            )
                        }
                        Spacer(Modifier.width(30.dp))
                        Column(Modifier.fillMaxWidth(0.6f)) {
                            Text(
                                data.vodName,
                                color = AuroraColors.Ink,
                                fontFamily = FontFamily.Serif,
                                fontSize = 42.sp,
                                lineHeight = 48.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Spacer(Modifier.height(8.dp))
                            TvMetaRow(data.year, data.typeName, data.score, data.remarks, data.doubanId != null)
                            Spacer(Modifier.height(8.dp))
                            Text(
                                listOfNotNull(data.director?.takeIf { it.isNotBlank() }?.let { "导演 $it" }, data.area).joinToString(" · "),
                                color = AuroraColors.Muted,
                                fontSize = 9.sp,
                            )
                            Spacer(Modifier.height(8.dp))
                            Text(
                                data.content?.takeIf { it.isNotBlank() } ?: "这个片源没有提供简介。",
                                color = AuroraColors.InkDim,
                                fontSize = 10.5.sp,
                                lineHeight = 18.sp,
                                maxLines = 3,
                                overflow = TextOverflow.Ellipsis,
                            )
                            if (history != null) {
                                Spacer(Modifier.height(6.dp))
                                Text(
                                    "上次看到 ${history!!.episodeName} · ${formatDuration(history!!.position)}",
                                    color = AuroraColors.Muted,
                                    fontSize = 8.5.sp,
                                )
                            }
                            Spacer(Modifier.height(16.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                TvActionButton(
                                    text = if (history != null) "继续观看" else "立即播放",
                                    icon = Icons.Rounded.PlayArrow,
                                    modifier = Modifier.focusRequester(playFocus),
                                ) {
                                    if (episodes.isNotEmpty()) {
                                        viewModel.openPlayer(data, sourceId, lineIndex, resumeIndex, history?.position ?: 0)
                                        nav.navigate("player")
                                    }
                                }
                                TvActionButton(
                                    text = "加入片单",
                                    icon = if (favorite) Icons.Rounded.Bookmark else Icons.Rounded.BookmarkBorder,
                                    primary = false,
                                ) {
                                    scope.launch {
                                        viewModel.repository.toggleFavorite(sourceId, data.sourceName ?: "", data.toVod())
                                            .onSuccess { favorite = it }
                                    }
                                }
                            }
                        }
                    }
                    Spacer(Modifier.height(22.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text("播放线路", color = AuroraColors.Ink, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                        Spacer(Modifier.width(14.dp))
                        data.playSources.forEachIndexed { index, source ->
                            Text(
                                "${source.name} ${source.episodes.size}",
                                color = if (index == lineIndex) AuroraColors.GoldInk else AuroraColors.Muted,
                                fontSize = 9.sp,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(if (index == lineIndex) AuroraColors.Gold else Color.White.copy(alpha = 0.05f))
                                    .clickable { lineIndex = index }
                                    .padding(horizontal = 10.dp, vertical = 6.dp),
                            )
                            Spacer(Modifier.width(6.dp))
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                    LazyRow(
                        contentPadding = PaddingValues(vertical = 6.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        itemsIndexed(episodes) { index, episode ->
                            val active = history?.sourceIndex == lineIndex && history?.episodeIndex == index
                            TvEpisodeCard(
                                index = index,
                                name = episode.name,
                                active = active,
                                onClick = {
                                    viewModel.openPlayer(data, sourceId, lineIndex, index, if (active) history?.position ?: 0 else 0)
                                    nav.navigate("player")
                                },
                            )
                        }
                        if (episodes.isEmpty()) {
                            item { Text("这条线路没有剧集", color = AuroraColors.Muted, fontSize = 10.sp) }
                        }
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
        }
    }
}

@Composable
private fun TvBackButton(onClick: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    Row(
        Modifier
            .onFocusChanged { focused = it.isFocused }
            .clip(RoundedCornerShape(7.dp))
            .background(if (focused) Color.White.copy(alpha = 0.12f) else Color.Transparent)
            .border(1.dp, if (focused) AuroraColors.Gold else Color.Transparent, RoundedCornerShape(7.dp))
            .clickable { onClick() }
            .padding(horizontal = 10.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Rounded.ArrowBack, "返回", tint = if (focused) AuroraColors.Gold else AuroraColors.InkDim, modifier = Modifier.size(16.dp))
        Spacer(Modifier.width(5.dp))
        Text("返回", color = if (focused) AuroraColors.Gold else AuroraColors.InkDim, fontSize = 10.sp)
    }
}

@Composable
private fun TvEpisodeCard(index: Int, name: String, active: Boolean, onClick: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    val scale by animateFloatAsState(if (focused) 1.08f else 1f, label = "episodeScale")
    Column(
        Modifier
            .width(116.dp)
            .scale(scale)
            .onFocusChanged { focused = it.isFocused }
            .clip(RoundedCornerShape(7.dp))
            .background(if (active) AuroraColors.Gold.copy(alpha = 0.12f) else if (focused) Color.White.copy(alpha = 0.1f) else Color.White.copy(alpha = 0.04f))
            .border(2.dp, if (focused) AuroraColors.Gold else Color.Transparent, RoundedCornerShape(7.dp))
            .clickable { onClick() }
            .padding(horizontal = 10.dp, vertical = 9.dp),
    ) {
        Text(String.format("%02d", index + 1), color = AuroraColors.Muted2, fontSize = 7.5.sp)
        Text(name, color = if (active) AuroraColors.GoldLight else AuroraColors.InkDim, fontSize = 9.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}
