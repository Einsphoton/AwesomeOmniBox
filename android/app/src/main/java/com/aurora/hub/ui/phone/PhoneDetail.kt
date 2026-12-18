package com.aurora.hub.ui.phone

import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ArrowBack
import androidx.compose.material.icons.rounded.Bookmark
import androidx.compose.material.icons.rounded.BookmarkBorder
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.aurora.hub.data.validRating
import com.aurora.hub.AppViewModel
import com.aurora.hub.data.DetailVod
import com.aurora.hub.data.FavoriteItem
import com.aurora.hub.data.HistoryItem
import com.aurora.hub.ui.common.AuroraImage
import com.aurora.hub.ui.common.EmptyPane
import com.aurora.hub.ui.common.ErrorPane
import com.aurora.hub.ui.common.LoadingPane
import com.aurora.hub.ui.common.formatDuration
import com.aurora.hub.ui.common.imageUrl
import com.aurora.hub.ui.theme.AuroraColors
import kotlinx.coroutines.launch

@Composable
@OptIn(ExperimentalLayoutApi::class)
fun PhoneDetailScreen(
    viewModel: AppViewModel,
    nav: NavHostController,
    sourceId: String,
    vodId: String,
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val base = viewModel.repository.baseUrl
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var detail by remember(base, sourceId, vodId) {
        mutableStateOf(viewModel.repository.cachedDetail(sourceId, vodId))
    }
    var history by remember { mutableStateOf<HistoryItem?>(null) }
    var favorite by remember { mutableStateOf(false) }
    var loading by remember(base, sourceId, vodId) { mutableStateOf(detail == null) }
    var error by remember { mutableStateOf<String?>(null) }
    var lineIndex by remember { mutableIntStateOf(0) }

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
    }

    BackHandler { nav.popBackStack() }

    when {
        loading -> LoadingPane("正在读取详情…", Modifier.fillMaxSize().background(AuroraColors.Background))
        error != null || detail == null -> ErrorPane(error ?: "详情为空") { nav.popBackStack() }
        else -> {
            val data = detail!!
            val line = data.playSources.getOrNull(lineIndex)
            val episodes = line?.episodes ?: emptyList()
            val resumeIndex = if (history?.sourceIndex == lineIndex) history?.episodeIndex ?: 0 else 0
            LazyColumn(
                Modifier.fillMaxSize().background(AuroraColors.Background),
                contentPadding = PaddingValues(bottom = 40.dp),
            ) {
                item {
                    Box(Modifier.fillMaxWidth().height(360.dp)) {
                        AuroraImage(
                            url = imageUrl(data.vodBackdrop ?: data.vodPic, base, state.settings.imageProxy),
                            contentDescription = data.vodName,
                            modifier = Modifier.fillMaxSize(),
                            fallbackText = data.vodName,
                        )
                        Box(
                            Modifier.fillMaxSize().background(
                                Brush.verticalGradient(
                                    0f to Color.Black.copy(alpha = 0.45f),
                                    0.42f to Color.Transparent,
                                    0.8f to AuroraColors.Background,
                                ),
                            ),
                        )
                        Row(
                            Modifier.statusBarsPadding().fillMaxWidth().padding(horizontal = 10.dp, vertical = 6.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            CircleIcon(Icons.Rounded.ArrowBack, "返回") { nav.popBackStack() }
                            Row {
                                CircleIcon(Icons.Rounded.Share, "分享") {
                                    val intent = Intent(Intent.ACTION_SEND).apply {
                                        type = "text/plain"
                                        putExtra(Intent.EXTRA_TEXT, "极光影视：${data.vodName}")
                                    }
                                    context.startActivity(Intent.createChooser(intent, "分享"))
                                }
                                Spacer(Modifier.width(4.dp))
                                CircleIcon(
                                    if (favorite) Icons.Rounded.Bookmark else Icons.Rounded.BookmarkBorder,
                                    "收藏",
                                ) {
                                    scope.launch {
                                        viewModel.repository.toggleFavorite(sourceId, data.sourceName ?: "", data.toVod())
                                            .onSuccess {
                                                favorite = it
                                                Toast.makeText(context, if (it) "已加入片单" else "已移除", Toast.LENGTH_SHORT).show()
                                            }
                                    }
                                }
                            }
                        }
                        Column(
                            Modifier.align(Alignment.BottomStart).padding(horizontal = 18.dp),
                        ) {
                            Text(
                                (data.sourceName ?: sourceId).uppercase(),
                                color = AuroraColors.GoldLight,
                                fontSize = 8.sp,
                                letterSpacing = 2.sp,
                            )
                            Text(
                                data.vodName,
                                color = AuroraColors.Ink,
                                fontSize = 32.sp,
                                fontFamily = FontFamily.Serif,
                                fontWeight = FontWeight.SemiBold,
                                lineHeight = 38.sp,
                            )
                        }
                    }
                }
                item {
                    Column(Modifier.padding(horizontal = 18.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            data.score.validRating()?.let {
                                Icon(Icons.Rounded.Star, null, tint = AuroraColors.GoldLight, modifier = Modifier.size(13.dp))
                                Text(if (data.doubanId != null) "豆瓣 $it" else it, color = AuroraColors.GoldLight, fontSize = 11.sp)
                            }
                            Text(
                                listOfNotNull(data.year, data.typeName, data.area).joinToString(" · "),
                                color = AuroraColors.InkDim,
                                fontSize = 9.5.sp,
                            )
                            data.remarks?.let {
                                Text(it, color = AuroraColors.Muted, fontSize = 8.5.sp)
                            }
                        }
                        if (!data.director.isNullOrBlank()) {
                            Spacer(Modifier.height(6.dp))
                            Text("导演 ${data.director}", color = AuroraColors.Muted, fontSize = 9.sp)
                        }
                        Spacer(Modifier.height(10.dp))
                        Text(
                            data.content?.takeIf { it.isNotBlank() } ?: "这个片源没有提供简介。",
                            color = AuroraColors.InkDim,
                            fontSize = 10.5.sp,
                            lineHeight = 18.sp,
                            maxLines = 5,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Spacer(Modifier.height(16.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = {
                                    if (episodes.isEmpty()) return@Button
                                    viewModel.openPlayer(
                                        detail = data,
                                        sourceId = sourceId,
                                        lineIndex = lineIndex,
                                        episodeIndex = resumeIndex,
                                        startPosition = history?.position ?: 0,
                                    )
                                    nav.navigate("player")
                                },
                                enabled = episodes.isNotEmpty(),
                                modifier = Modifier.weight(1f).height(46.dp),
                                shape = RoundedCornerShape(10.dp),
                                colors = ButtonDefaults.buttonColors(containerColor = AuroraColors.Gold, contentColor = AuroraColors.GoldInk),
                            ) {
                                Icon(Icons.Rounded.PlayArrow, null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(4.dp))
                                Text(if (history != null) "继续观看" else "立即播放")
                            }
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        viewModel.repository.toggleFavorite(sourceId, data.sourceName ?: "", data.toVod())
                                            .onSuccess { favorite = it }
                                    }
                                },
                                modifier = Modifier.height(46.dp),
                                shape = RoundedCornerShape(10.dp),
                                border = androidx.compose.foundation.BorderStroke(1.dp, AuroraColors.LineStrong),
                            ) {
                                Icon(
                                    if (favorite) Icons.Rounded.Bookmark else Icons.Rounded.BookmarkBorder,
                                    null,
                                    tint = if (favorite) AuroraColors.Gold else AuroraColors.InkDim,
                                    modifier = Modifier.size(17.dp),
                                )
                            }
                        }
                        if (history != null) {
                            Spacer(Modifier.height(8.dp))
                            Text(
                                "上次看到 ${history!!.episodeName} · ${formatDuration(history!!.position)}",
                                color = AuroraColors.Muted,
                                fontSize = 8.5.sp,
                            )
                        }
                    }
                }
                item {
                    Spacer(Modifier.height(22.dp))
                    Column(Modifier.padding(horizontal = 18.dp)) {
                        Text("播放线路", color = AuroraColors.Ink, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
                        Text("共 ${data.playSources.size} 条线路 · ${episodes.size} 集", color = AuroraColors.Muted2, fontSize = 8.5.sp)
                    }
                }
                item {
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 18.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.spacedBy(7.dp),
                    ) {
                        itemsIndexed(data.playSources) { index, source ->
                            Text(
                                "${source.name} ${source.episodes.size}",
                                color = if (index == lineIndex) AuroraColors.GoldInk else AuroraColors.Muted,
                                fontSize = 10.sp,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(7.dp))
                                    .background(if (index == lineIndex) AuroraColors.Gold else Color.White.copy(alpha = 0.05f))
                                    .clickable { lineIndex = index }
                                    .padding(horizontal = 12.dp, vertical = 7.dp),
                            )
                        }
                    }
                }
                if (episodes.isEmpty()) {
                    item { EmptyPane("这条线路没有剧集", "换一条线路，或到设置里测试该片源。") }
                } else {
                    item {
                        FlowRow(
                            modifier = Modifier.padding(horizontal = 18.dp),
                            horizontalArrangement = Arrangement.spacedBy(7.dp),
                            verticalArrangement = Arrangement.spacedBy(7.dp),
                            maxItemsInEachRow = 3,
                        ) {
                            episodes.forEachIndexed { index, episode ->
                                val active = history?.sourceIndex == lineIndex && history?.episodeIndex == index
                                Column(
                                    Modifier
                                        .weight(1f)
                                        .clip(RoundedCornerShape(7.dp))
                                        .background(if (active) AuroraColors.Gold.copy(alpha = 0.1f) else Color.White.copy(alpha = 0.035f))
                                        .clickable {
                                            viewModel.openPlayer(
                                                detail = data,
                                                sourceId = sourceId,
                                                lineIndex = lineIndex,
                                                episodeIndex = index,
                                                startPosition = if (active) history?.position ?: 0 else 0,
                                            )
                                            nav.navigate("player")
                                        }
                                        .padding(horizontal = 10.dp, vertical = 9.dp),
                                ) {
                                    Text(
                                        String.format("%02d", index + 1),
                                        color = AuroraColors.Muted2,
                                        fontSize = 7.5.sp,
                                    )
                                    Text(
                                        episode.name,
                                        color = if (active) AuroraColors.GoldLight else AuroraColors.InkDim,
                                        fontSize = 9.5.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }
                            }
                        }
                    }
                }
                item {
                    Spacer(Modifier.height(26.dp))
                    Text(
                        "Aurora 不存储任何视频文件，仅聚合片源返回的公开链接。",
                        color = AuroraColors.Muted2,
                        fontSize = 8.5.sp,
                        modifier = Modifier.padding(horizontal = 18.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun CircleIcon(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    onClick: () -> Unit,
) {
    Box(
        Modifier
            .size(34.dp)
            .clip(CircleShape)
            .background(Color.Black.copy(alpha = 0.42f))
            .clickable { onClick() },
        contentAlignment = Alignment.Center,
    ) {
        Icon(icon, label, tint = Color.White.copy(alpha = 0.9f), modifier = Modifier.size(18.dp))
    }
}
