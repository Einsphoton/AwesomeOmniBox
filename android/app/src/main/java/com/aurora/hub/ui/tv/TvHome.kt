package com.aurora.hub.ui.tv

import android.net.Uri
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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.withFrameNanos
import androidx.compose.runtime.setValue
import android.util.Log
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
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
import com.aurora.hub.data.AggregatedHome
import com.aurora.hub.data.HistoryItem
import com.aurora.hub.data.VodItem
import com.aurora.hub.ui.common.AuroraImage
import com.aurora.hub.ui.common.EmptyPane
import com.aurora.hub.ui.common.ErrorPane
import com.aurora.hub.ui.common.formatRelative
import com.aurora.hub.ui.common.imageUrl
import com.aurora.hub.ui.theme.AuroraColors
import kotlinx.coroutines.delay

@Composable
fun TvHomeScreen(viewModel: AppViewModel, nav: NavHostController) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val base = viewModel.repository.baseUrl
    val proxy = state.settings.imageProxy
    var home by remember { mutableStateOf<AggregatedHome?>(null) }
    var history by remember { mutableStateOf<List<HistoryItem>>(emptyList()) }
    var hero by remember { mutableStateOf<VodItem?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableStateOf(0) }
    val playFocus = remember { FocusRequester() }
    val navFocus = remember { FocusRequester() }
    val firstCardFocus = remember { FocusRequester() }
    var stage by remember { mutableStateOf(0) }
    var firstRailFocused by remember { mutableStateOf(false) }

    LaunchedEffect(reload) {
        loading = true
        error = null
        viewModel.repository.home()
            .onSuccess { data ->
                home = data
                hero = data.featured.firstOrNull() ?: data.sections.firstOrNull()?.data?.list?.firstOrNull()
            }
            .onFailure { error = it.message }
        viewModel.repository.history().onSuccess { history = it.take(12) }
        loading = false
    }

    LaunchedEffect(hero) {
        if (hero != null) {
            withFrameNanos { }
            withFrameNanos { }
            kotlinx.coroutines.delay(150)
            val result = runCatching { playFocus.requestFocus() }
            if (result.isSuccess) {
                stage = 1
                Log.d("AuroraFocus", "hero play button focused")
            } else {
                Log.w("AuroraFocus", "hero focus failed: ${result.exceptionOrNull()?.message}")
            }
        }
    }

    val sections = home?.sections?.filter { it.error == null && it.data.list.isNotEmpty() } ?: emptyList()

    Box(
        Modifier
            .fillMaxSize()
            .background(AuroraColors.Background)
            .onPreviewKeyEvent { event ->
                if (event.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                when (event.key) {
                    Key.DirectionDown -> when (stage) {
                        0 -> false
                        1 -> { runCatching { firstCardFocus.requestFocus() }; stage = 2; true }
                        else -> false
                    }
                    Key.DirectionUp -> if (stage == 2 && firstRailFocused) {
                        runCatching { playFocus.requestFocus() }; stage = 1; true
                    } else if (stage == 1) {
                        runCatching { navFocus.requestFocus() }; stage = 0; true
                    } else false
                    else -> false
                }
            },
    ) {
        hero?.let { vod ->
            AuroraImage(
                url = imageUrl(vod.vodBackdrop ?: vod.vodPic, base, proxy),
                contentDescription = vod.vodName,
                modifier = Modifier.fillMaxSize(),
                fallbackText = vod.vodName,
            )
            Box(
                Modifier.fillMaxSize().background(
                    Brush.horizontalGradient(
                        0f to Color(0xFA07080B),
                        0.42f to Color(0xC807080B),
                        0.72f to Color(0x6607080B),
                        1f to Color(0xA007080B),
                    ),
                ),
            )
            Box(
                Modifier.fillMaxSize().background(
                    Brush.verticalGradient(
                        0f to Color(0xAA07080B),
                        0.28f to Color.Transparent,
                        0.62f to Color(0x6607080B),
                        1f to AuroraColors.Background,
                    ),
                ),
            )
        }

        Column(Modifier.fillMaxSize().padding(start = 56.dp, end = 56.dp, top = 30.dp, bottom = 18.dp)) {
            TvTopNav(
                current = "home",
                serverLabel = if (state.prefs.mode == com.aurora.hub.data.HubMode.LOCAL) "本机引擎" else state.prefs.serverUrl,
                online = state.ready,
                firstFocus = navFocus,
                onNavigate = { route -> if (route != "home") nav.navigate(route) },
            )

            Spacer(Modifier.height(24.dp))
            when {
                loading -> TvLoading("正在聚合片源…")
                error != null -> ErrorPane(error ?: "加载失败") { reload += 1 }
                hero == null -> EmptyPane("还没有片源", "到设置里导入 OmniBox 脚本。")
                else -> {
                    val vod = hero!!
                    Column(Modifier.fillMaxWidth(0.58f)) {
                        TvSourceBadge(vod.sourceName ?: "AURORA SELECTION")
                        Spacer(Modifier.height(8.dp))
                        Text(
                            vod.vodName,
                            color = AuroraColors.Ink,
                            fontFamily = FontFamily.Serif,
                            fontSize = 44.sp,
                            lineHeight = 50.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Spacer(Modifier.height(10.dp))
                        TvMetaRow(vod.year, vod.typeName, vod.score, vod.remarks)
                        Spacer(Modifier.height(10.dp))
                        Text(
                            vod.subtitle?.takeIf { it.isNotBlank() }?.let { "$it。来自「${vod.sourceName ?: "片源"}」的精选推荐。" }
                                ?: "来自「${vod.sourceName ?: "片源"}」的精选推荐。用遥控器左右浏览，按确认进入详情。",
                            color = AuroraColors.InkDim,
                            fontSize = 11.5.sp,
                            lineHeight = 20.sp,
                            maxLines = 2,
                        )
                        Spacer(Modifier.height(18.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            TvActionButton(
                                text = "查看并播放",
                                icon = Icons.Rounded.PlayArrow,
                                modifier = Modifier.focusRequester(playFocus),
                                onFocused = { focused -> if (focused) { stage = 1; Log.d("AuroraFocus", "hero button focused") } },
                            ) {
                                nav.navigate("detail/${Uri.encode(vod.sourceId.orEmpty())}/${Uri.encode(vod.vodId)}")
                            }
                            // Focus is requested on the play button via a wrapper below.
                        }
                    }
                }
            }
            Spacer(Modifier.height(18.dp))

            LazyColumn(
                Modifier.fillMaxWidth().weight(1f),
                contentPadding = PaddingValues(bottom = 10.dp),
            ) {
                if (history.isNotEmpty()) {
                    item {
                        TvHistoryRail(history, base, proxy, onOpen = { nav.navigate("detail/${Uri.encode(it.sourceId)}/${Uri.encode(it.vodId)}") })
                    }
                }
                items(sections, key = { it.source.id }) { section ->
                    Column(Modifier.padding(top = 10.dp)) {
                        Row(Modifier.padding(horizontal = 56.dp), verticalAlignment = Alignment.Bottom) {
                            Column {
                                Text("%02d / %s".format(sections.indexOf(section) + 1, section.source.group), color = AuroraColors.Muted2, fontSize = 7.5.sp, letterSpacing = 2.sp)
                                Spacer(Modifier.height(3.dp))
                                Text(section.source.name, color = AuroraColors.Ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                            }
                        }
                        Spacer(Modifier.height(6.dp))
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = 50.dp, vertical = 6.dp),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            itemsIndexed(section.data.list.take(20), key = { _, vod -> "${vod.sourceId}-${vod.vodId}" }) { index, vod ->
                                TvPosterCard(
                                    vod = vod,
                                    baseUrl = base,
                                    imageProxy = proxy,
                                    focused = false,
                                    modifier = if (index == 0 && section == sections.firstOrNull()) Modifier.focusRequester(firstCardFocus) else Modifier,
                                    onClick = {
                                        nav.navigate("detail/${Uri.encode(vod.sourceId ?: section.source.id)}/${Uri.encode(vod.vodId)}")
                                    },
                                    onFocused = { focusedVod ->
                                        hero = focusedVod
                                        stage = 2
                                        firstRailFocused = section == sections.firstOrNull()
                                    },
                                    cardWidth = 136,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TvHistoryRail(
    history: List<HistoryItem>,
    base: String?,
    proxy: Boolean,
    onOpen: (HistoryItem) -> Unit,
) {
    Column(Modifier.padding(top = 6.dp)) {
        Row(Modifier.padding(horizontal = 56.dp), verticalAlignment = Alignment.Bottom) {
            Column {
                Text("CONTINUE WATCHING", color = AuroraColors.Muted2, fontSize = 7.5.sp, letterSpacing = 2.sp)
                Spacer(Modifier.height(3.dp))
                Text("继续观看", color = AuroraColors.Ink, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
            }
        }
        Spacer(Modifier.height(6.dp))
        LazyRow(
            contentPadding = PaddingValues(horizontal = 50.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            items(history, key = { it.key }) { item ->
                TvHistoryCard(item, base, proxy) { onOpen(item) }
            }
        }
    }
}

@Composable
private fun TvHistoryCard(item: HistoryItem, base: String?, proxy: Boolean, onClick: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    val scale = androidx.compose.animation.core.animateFloatAsState(if (focused) 1.06f else 1f, label = "historyScale")
    Column(
        Modifier
            .width(220.dp)
            .scale(scale.value)
            .onFocusChanged { focused = it.isFocused }
            .clip(RoundedCornerShape(9.dp))
            .background(if (focused) AuroraColors.Gold.copy(alpha = 0.12f) else Color.Transparent)
            .border(
                2.dp,
                if (focused) AuroraColors.Gold else Color.Transparent,
                RoundedCornerShape(9.dp),
            )
            .clickable { onClick() }
            .padding(5.dp),
    ) {
        Box(Modifier.fillMaxWidth().aspectRatio(16f / 9f).clip(RoundedCornerShape(6.dp)).background(AuroraColors.SurfaceHigh)) {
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
        Spacer(Modifier.height(5.dp))
        Text(item.vodName, color = AuroraColors.Ink, fontSize = 10.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text("${item.episodeName} · ${formatRelative(item.updatedAt)}", color = AuroraColors.Muted2, fontSize = 8.sp, maxLines = 1)
    }
}
