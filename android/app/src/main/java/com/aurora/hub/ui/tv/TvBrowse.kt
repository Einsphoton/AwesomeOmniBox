package com.aurora.hub.ui.tv

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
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
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.aurora.hub.AppViewModel
import com.aurora.hub.data.CategoryPayload
import com.aurora.hub.data.FilterDef
import com.aurora.hub.data.HomePayload
import com.aurora.hub.ui.common.AuroraImage
import com.aurora.hub.ui.common.imageUrl
import com.aurora.hub.ui.theme.AuroraColors

@Composable
fun TvBrowseScreen(viewModel: AppViewModel, nav: NavHostController) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val base = viewModel.repository.baseUrl
    val proxy = state.settings.imageProxy
    val sources = state.sources.filter { it.enabled }

    var sourceId by remember { mutableStateOf("") }
    var home by remember { mutableStateOf<HomePayload?>(null) }
    var categoryId by remember { mutableStateOf("") }
    var filterValues by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var payload by remember { mutableStateOf<CategoryPayload?>(null) }
    var page by remember { mutableStateOf(1) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var reload by remember { mutableStateOf(0) }

    LaunchedEffect(sources.map { it.id }) {
        if (sources.none { it.id == sourceId }) sourceId = sources.firstOrNull()?.id.orEmpty()
    }

    LaunchedEffect(sourceId, reload) {
        if (sourceId.isNullOrBlank()) return@LaunchedEffect
        home = null
        categoryId = ""
        filterValues = emptyMap()
        payload = null
        page = 1
        error = null
        loading = true
        viewModel.repository.home(sourceId)
            .onSuccess { result ->
                val data = result.sections.firstOrNull()?.data ?: HomePayload()
                home = data
                categoryId = (data.categories.firstOrNull { it.typeId == "all" }?.typeId
                    ?: data.categories.firstOrNull()?.typeId).orEmpty()
            }
            .onFailure { error = it.message }
        loading = false
    }

    LaunchedEffect(sourceId, categoryId, page, filterValues) {
        if (sourceId.isNullOrBlank() || categoryId.isNullOrBlank()) return@LaunchedEffect
        loading = true
        error = null
        viewModel.repository.category(sourceId, categoryId, page, filterValues)
            .onSuccess { payload = it }
            .onFailure { error = it.message; payload = null }
        loading = false
    }

    val activeSource = sources.firstOrNull { it.id == sourceId }
    val filterDefs: List<FilterDef> = home?.filters?.get(categoryId).orEmpty()
    val activeCategory = home?.categories?.firstOrNull { it.typeId == categoryId }
    val serverLabel = if (state.prefs.mode == com.aurora.hub.data.HubMode.LOCAL) "本机引擎" else state.prefs.serverUrl

    Column(Modifier.fillMaxSize().background(AuroraColors.Background).padding(horizontal = 46.dp, vertical = 24.dp)) {
        TvTopNav(
            current = "browse",
            serverLabel = serverLabel,
            online = state.ready,
            onNavigate = { route -> if (route != "browse") nav.navigate(route) },
        )
        Spacer(Modifier.height(14.dp))
        Row(verticalAlignment = Alignment.Bottom) {
            Column(Modifier.weight(1f)) {
                Text("浏览片源", color = AuroraColors.Ink, fontFamily = FontFamily.Serif, fontSize = 30.sp, fontWeight = FontWeight.SemiBold)
                Text(
                    activeSource?.let { "${it.name} · ${it.group}" } ?: "选择一个片源，再按分类和风格筛选",
                    color = AuroraColors.Muted2,
                    fontSize = 9.sp,
                    letterSpacing = 1.sp,
                )
            }
            Text(
                payload?.let { if (it.total > 0) "${it.total} 部" else "${it.list.size} 部" } ?: "",
                color = AuroraColors.Muted,
                fontSize = 10.sp,
            )
        }
        Spacer(Modifier.height(10.dp))

        if (sources.isEmpty()) {
            TvEmptyBrowse("还没有可用片源", "到设置里启用或添加 OmniBox 脚本。")
            return@Column
        }

        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(sources, key = { it.id }) { source ->
                TvBrowseChip(source.name.orEmpty(), source.id == sourceId) { sourceId = source.id.orEmpty() }
            }
        }
        Spacer(Modifier.height(10.dp))

        if ((home?.categories ?: emptyList()).isNotEmpty()) {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                items(home?.categories ?: emptyList(), key = { it.typeId }) { category ->
                    TvBrowseChip(category.typeName.orEmpty(), category.typeId == categoryId) {
                        categoryId = category.typeId.orEmpty()
                        filterValues = emptyMap()
                        page = 1
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
        }

        if (filterDefs.isNotEmpty()) {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                filterDefs.forEachIndexed { groupIndex, definition ->
                    if (groupIndex > 0) {
                        item(key = "gap-${definition.key}") { Spacer(Modifier.width(10.dp)) }
                    }
                    item(key = "label-${definition.key}") {
                        Text(definition.name.orEmpty(), color = AuroraColors.Muted2, fontSize = 8.sp, modifier = Modifier.padding(top = 7.dp))
                    }
                    item(key = "all-${definition.key}") {
                        TvBrowseChip("全部", filterValues[definition.key].isNullOrBlank()) {
                            filterValues = filterValues - definition.key
                            page = 1
                        }
                    }
                    items(
                        definition.value.orEmpty().filter { it.name != "全部" && it.value.isNotBlank() },
                        key = { "${definition.key}-${it.value}" },
                    ) { option ->
                        TvBrowseChip(option.name.orEmpty(), filterValues[definition.key] == option.value) {
                            filterValues = filterValues + (definition.key to option.value)
                            page = 1
                        }
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
        }

        BoxWithConstraints(Modifier.fillMaxWidth().weight(1f)) {
            val cardWidth = (((maxWidth - 48.dp) / 5).value.toInt()).coerceAtLeast(110)
            when {
                loading -> TvLoading("正在加载分类…")
                error != null -> TvEmptyBrowse("分类加载失败", error ?: "请稍后重试", onRetry = { reload += 1 })
                payload?.list.isNullOrEmpty() -> TvEmptyBrowse(
                    activeCategory?.let { "「${it.typeName.orEmpty()}」暂时没有内容" } ?: "这个片源没有返回分类",
                    "可以换一个片源或清空筛选条件。",
                )
                else -> {
                    val list = payload?.list.orEmpty()
                    LazyColumn(
                        contentPadding = PaddingValues(bottom = 8.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        items(list.chunked(5)) { row ->
                            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                row.forEach { vod ->
                                    TvBrowseCard(
                                        vod = vod,
                                        baseUrl = base,
                                        imageProxy = proxy,
                                        width = cardWidth,
                                        onClick = { openTvDetail(nav, vod.sourceId ?: sourceId, vod.vodId) },
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        if (payload != null && !payload!!.list.isNullOrEmpty()) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                TvBrowseChip("上一页", false) { if (page > 1) page -= 1 }
                Text(
                    "第 $page 页${payload?.pagecount?.takeIf { it > 0 }?.let { " / $it" } ?: ""}",
                    color = AuroraColors.Muted,
                    fontSize = 9.sp,
                    modifier = Modifier.weight(1f),
                )
                TvBrowseChip("下一页", false) {
                    if (payload?.pagecount == 0 || page < (payload?.pagecount ?: 0)) page += 1
                }
            }
        }
    }
}

@Composable
private fun TvBrowseCard(
    vod: com.aurora.hub.data.VodItem,
    baseUrl: String?,
    imageProxy: Boolean,
    width: Int,
    onClick: () -> Unit,
) {
    var focused by remember { mutableStateOf(false) }
    val scale by androidx.compose.animation.core.animateFloatAsState(
        if (focused) 1.05f else 1f,
        androidx.compose.animation.core.tween(150),
        label = "browseScale",
    )
    Column(
        Modifier
            .width(width.dp)
            .scale(scale)
            .onFocusChanged { focused = it.isFocused }
            .clickable { onClick() },
    ) {
        Box(
            Modifier
                .fillMaxWidth()
                .aspectRatio(16f / 9f)
                .clip(RoundedCornerShape(9.dp))
                .background(AuroraColors.SurfaceHigh)
                .border(2.dp, if (focused) AuroraColors.Gold else Color.Transparent, RoundedCornerShape(9.dp)),
        ) {
            AuroraImage(
                url = imageUrl(vod.vodPic, baseUrl, imageProxy),
                contentDescription = vod.vodName.orEmpty(),
                modifier = Modifier.fillMaxSize(),
                fallbackText = vod.vodName.orEmpty(),
            )
            Box(
                Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            0.45f to Color.Transparent,
                            1f to Color.Black.copy(alpha = 0.7f),
                        ),
                    ),
            )
            if (!vod.score.isNullOrBlank() && vod.score != "0.0") {
                Text(
                    "★ ${vod.score}",
                    color = AuroraColors.GoldLight,
                    fontSize = 8.sp,
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(6.dp)
                        .clip(RoundedCornerShape(4.dp))
                        .background(Color.Black.copy(alpha = 0.5f))
                        .padding(horizontal = 5.dp, vertical = 2.dp),
                )
            }
            vod.remarks?.takeIf { it.isNotBlank() }?.let {
                Text(
                    it,
                    color = Color.White.copy(alpha = 0.85f),
                    fontSize = 7.5.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.align(Alignment.BottomStart).padding(6.dp),
                )
            }
        }
        Spacer(Modifier.height(4.dp))
        Text(
            vod.vodName.orEmpty(),
            color = AuroraColors.Ink,
            fontSize = 10.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(
            listOfNotNull(vod.year, vod.typeName).joinToString(" · ").ifBlank { " " },
            color = AuroraColors.Muted2,
            fontSize = 8.sp,
            maxLines = 1,
        )
    }
}

@Composable
private fun TvBrowseChip(label: String, active: Boolean, onClick: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    Text(
        label,
        color = if (active) AuroraColors.GoldInk else if (focused) AuroraColors.Ink else AuroraColors.InkDim,
        fontSize = 9.5.sp,
        modifier = Modifier
            .clip(RoundedCornerShape(7.dp))
            .background(if (active) AuroraColors.Gold else if (focused) Color.White.copy(alpha = 0.12f) else Color.White.copy(alpha = 0.04f))
            .border(1.dp, if (focused) AuroraColors.Gold else if (active) AuroraColors.Gold else AuroraColors.Line, RoundedCornerShape(7.dp))
            .onFocusChanged { focused = it.isFocused }
            .clickable { onClick() }
            .padding(horizontal = 10.dp, vertical = 6.dp),
    )
}

@Composable
private fun TvEmptyBrowse(title: String, message: String, onRetry: (() -> Unit)? = null) {
    Column(
        Modifier.fillMaxSize().padding(40.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(title.orEmpty(), color = AuroraColors.Ink, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
        Spacer(Modifier.height(8.dp))
        Text(message.orEmpty(), color = AuroraColors.Muted2, fontSize = 10.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
        if (onRetry != null) {
            Spacer(Modifier.height(14.dp))
            TvActionButton("重试") { onRetry() }
        }
    }
}

private fun openTvDetail(nav: NavHostController, sourceId: String, vodId: String) {
    if (sourceId.isBlank() || vodId.isBlank()) return
    nav.navigate("detail/${android.net.Uri.encode(sourceId)}/${android.net.Uri.encode(vodId)}")
}
