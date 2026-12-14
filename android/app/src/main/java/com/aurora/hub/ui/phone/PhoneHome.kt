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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.PlayArrow
import androidx.compose.material.icons.rounded.GridView
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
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
import com.aurora.hub.data.HomeSection
import com.aurora.hub.data.VodItem
import com.aurora.hub.ui.common.AuroraImage
import com.aurora.hub.ui.common.EmptyPane
import com.aurora.hub.ui.common.ErrorPane
import com.aurora.hub.ui.common.LoadingPane
import com.aurora.hub.ui.common.VodPoster
import com.aurora.hub.ui.common.formatRelative
import com.aurora.hub.ui.common.imageUrl
import com.aurora.hub.ui.theme.AuroraColors
import kotlin.math.roundToInt

@Composable
fun PhoneHomeScreen(viewModel: AppViewModel, nav: NavHostController) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val base = viewModel.repository.baseUrl
    val proxy = state.settings.imageProxy
    var home by remember { mutableStateOf<AggregatedHome?>(null) }
    var history by remember { mutableStateOf<List<HistoryItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableStateOf(0) }

    LaunchedEffect(reload) {
        loading = true
        val homeResult = viewModel.repository.home()
        homeResult.onSuccess { home = it }.onFailure { error = it.message }
        viewModel.repository.history().onSuccess { history = it.take(10) }
        loading = false
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(AuroraColors.Background)
            .statusBarsPadding(),
        contentPadding = PaddingValues(bottom = 26.dp),
    ) {
        item {
            HomeHeader(
                engine = state.health?.engine,
                server = if (state.prefs.mode == com.aurora.hub.data.HubMode.LOCAL) "127.0.0.1:8899" else state.prefs.serverUrl,
                onSearch = { nav.navigate("search") },
                onSettings = { nav.navigate("settings") },
            )
        }

        when {
            loading -> item { LoadingPane("正在聚合片源…") }
            error != null -> item { ErrorPane(error ?: "加载失败") { reload += 1 } }
            home != null -> {
                val featured = home!!.featured.filter { !it.vodName.isBlank() }
                if (featured.isNotEmpty()) {
                    item { HeroPager(featured, base, proxy) { vod -> openDetail(nav, vod) } }
                }
                item {
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 12.dp)
                            .clip(RoundedCornerShape(14.dp)).background(AuroraColors.Surface)
                            .clickable { nav.navigate("browse") }.padding(horizontal = 18.dp, vertical = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(Icons.Rounded.GridView, null, tint = AuroraColors.Gold)
                        Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                            Text("浏览影片", color = AuroraColors.Ink, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                            Text("按分类、年份和地区找片", color = AuroraColors.Muted, fontSize = 12.sp)
                        }
                        Text("›", color = AuroraColors.Gold, fontSize = 24.sp)
                    }
                }
                if (history.isNotEmpty()) {
                    item {
                        SectionHeader("继续观看", "", null)
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = 18.dp),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            items(history, key = { it.key }) { item ->
                                HistoryCard(item, base, proxy) { openDetail(nav, item.sourceId, item.vodId) }
                            }
                        }
                    }
                }
                val sections = home!!.sections.filter { it.error == null && it.data.list.isNotEmpty() }
                itemsIndexed(sections, key = { _, item -> item.source.id }) { index, section ->
                    PhoneSourceRail(section, index, base, proxy) { vod -> openDetail(nav, vod) }
                }
                if (sections.isEmpty()) {
                    item {
                        EmptyPane(
                            title = "片源还没有返回内容",
                            description = "可以到设置里测试片源，或者导入更多 OmniBox 脚本。",
                        )
                    }
                }

            }
        }
    }
}

private fun openDetail(nav: NavHostController, vod: VodItem) {
    openDetail(nav, vod.sourceId.orEmpty(), vod.vodId)
}

private fun openDetail(nav: NavHostController, sourceId: String, vodId: String) {
    if (sourceId.isBlank() || vodId.isBlank()) return
    nav.navigate("detail/${Uri.encode(sourceId)}/${Uri.encode(vodId)}")
}

@Composable
private fun HomeHeader(
    engine: String?,
    server: String,
    onSearch: () -> Unit,
    onSettings: () -> Unit,
) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 18.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            Modifier
                .size(34.dp)
                .clip(RoundedCornerShape(10.dp))
                .background(Color(0xFF14181F)),
            contentAlignment = Alignment.Center,
        ) {
            Text("✦", color = AuroraColors.Gold, fontSize = 18.sp)
        }
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text("极光影视", color = AuroraColors.Ink, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 1.sp)
            Text(
                if (engine == "inline") "本机引擎 · $server" else server,
                color = AuroraColors.Muted,
                fontSize = 8.5.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        IconButton(onClick = onSearch) { Icon(Icons.Rounded.Search, "搜索", tint = AuroraColors.InkDim) }
        IconButton(onClick = onSettings) { Icon(Icons.Rounded.Settings, "设置", tint = AuroraColors.InkDim) }
    }
}

@Composable
@OptIn(ExperimentalFoundationApi::class)
private fun HeroPager(items: List<VodItem>, base: String?, proxy: Boolean, onClick: (VodItem) -> Unit) {
    val pager = rememberPagerState(pageCount = { items.size })
    Box(Modifier.fillMaxWidth().padding(horizontal = 14.dp).height(365.dp).clip(RoundedCornerShape(24.dp))) {
        HorizontalPager(state = pager, modifier = Modifier.fillMaxSize()) { page ->
            val vod = items[page]
            Box(Modifier.fillMaxSize().clickable { onClick(vod) }) {
                AuroraImage(
                    url = imageUrl(vod.vodBackdrop ?: vod.vodPic, base, proxy),
                    contentDescription = vod.vodName,
                    modifier = Modifier.fillMaxSize(),
                    fallbackText = vod.vodName,
                )
                Box(
                    Modifier
                        .fillMaxSize()
                        .background(
                            Brush.verticalGradient(
                                0f to Color.Transparent,
                                0.40f to AuroraColors.Background.copy(alpha = 0.16f),
                                0.78f to AuroraColors.Background.copy(alpha = 0.92f),
                                1f to AuroraColors.Background,
                            ),
                        ),
                )
                Column(
                    Modifier
                        .align(Alignment.BottomStart)
                        .padding(horizontal = 20.dp, vertical = 26.dp),
                ) {
                    Text(
                        vod.sourceName.orEmpty(),
                        color = AuroraColors.GoldLight,
                        fontSize = 12.sp,
                    )
                    Spacer(Modifier.height(8.dp))
                    Text(
                        vod.vodName,
                        color = AuroraColors.Ink,
                        fontFamily = FontFamily.SansSerif,
                        fontSize = 34.sp,
                        fontWeight = FontWeight.SemiBold,
                        lineHeight = 44.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Spacer(Modifier.height(8.dp))
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        vod.score?.takeIf { it.isNotBlank() && it != "—" }?.let {
                            Icon(Icons.Rounded.Star, null, tint = AuroraColors.GoldLight, modifier = Modifier.size(12.dp))
                            Text(it, color = AuroraColors.GoldLight, fontSize = 11.sp)
                        }
                        Text(
                            listOfNotNull(vod.year, vod.typeName).joinToString(" · "),
                            color = AuroraColors.InkDim,
                            fontSize = 10.sp,
                        )
                        vod.remarks?.let { Text(it, color = AuroraColors.Muted, fontSize = 9.sp) }
                    }
                    Spacer(Modifier.height(16.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(9.dp)) {
                        Row(
                            Modifier
                                .clip(RoundedCornerShape(9.dp))
                                .background(AuroraColors.Gold)
                                .clickable { onClick(vod) }
                                .padding(horizontal = 18.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Icon(Icons.Rounded.PlayArrow, null, tint = AuroraColors.GoldInk, modifier = Modifier.size(17.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("查看详情", color = AuroraColors.GoldInk, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        }
        Row(
            Modifier
                .align(Alignment.BottomEnd)
                .padding(end = 18.dp, bottom = 18.dp),
            horizontalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            items.forEachIndexed { index, _ ->
                Box(
                    Modifier
                        .height(2.dp)
                        .width(if (index == pager.currentPage) 18.dp else 7.dp)
                        .clip(RoundedCornerShape(2.dp))
                        .background(if (index == pager.currentPage) AuroraColors.Gold else Color.White.copy(alpha = 0.25f)),
                )
            }
        }
    }
}

@Composable
private fun SectionHeader(title: String, eyebrow: String, onMore: (() -> Unit)?) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(start = 18.dp, end = 12.dp, top = 24.dp, bottom = 10.dp),
        verticalAlignment = Alignment.Bottom,
    ) {
        Column(Modifier.weight(1f)) {
            if (eyebrow.isNotBlank()) Text(eyebrow, color = AuroraColors.Muted2, fontSize = 8.sp, letterSpacing = 2.sp)
            Spacer(Modifier.height(4.dp))
            Text(title, color = AuroraColors.Ink, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
        }
        if (onMore != null) {
            Text(
                "全部 →",
                color = AuroraColors.Muted,
                fontSize = 10.sp,
                modifier = Modifier.clickable { onMore() },
            )
        }
    }
}

@Composable
private fun PhoneSourceRail(
    section: HomeSection,
    index: Int,
    base: String?,
    proxy: Boolean,
    onClick: (VodItem) -> Unit,
) {
    SectionHeader(section.source.name, "%02d / %s".format(index + 1, section.source.group), null)
    LazyRow(
        contentPadding = PaddingValues(horizontal = 18.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        items(section.data.list.take(18), key = { "${it.sourceId}-${it.vodId}" }) { vod ->
            VodPoster(vod = vod, baseUrl = base, imageProxy = proxy, onClick = { onClick(vod) })
        }
    }
}

@Composable
private fun HistoryCard(item: HistoryItem, base: String?, proxy: Boolean, onClick: () -> Unit) {
    Column(Modifier.width(212.dp).clickable { onClick() }) {
        Box(
            Modifier
                .fillMaxWidth()
                .aspectRatio(16f / 9f)
                .clip(RoundedCornerShape(9.dp))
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
                    .height(3.dp)
                    .background(Color.White.copy(alpha = 0.18f)),
            ) {
                val fraction = if (item.duration > 0) (item.position.toFloat() / item.duration).coerceIn(0f, 1f) else 0f
                Box(
                    Modifier
                        .fillMaxWidth(fraction)
                        .height(3.dp)
                        .background(AuroraColors.Gold),
                )
            }
        }
        Spacer(Modifier.height(6.dp))
        Text(item.vodName, color = AuroraColors.Ink, fontSize = 11.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(
            "${item.episodeName} · ${formatRelative(item.updatedAt)}",
            color = AuroraColors.Muted,
            fontSize = 8.5.sp,
            maxLines = 1,
        )
    }
}
