package com.aurora.hub.ui.tv

import android.net.Uri
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.aurora.hub.AppViewModel
import com.aurora.hub.ui.common.EmptyPane
import com.aurora.hub.ui.common.LoadingPane
import com.aurora.hub.ui.theme.AuroraColors
import com.aurora.hub.ui.common.SearchFacetMenus
import com.aurora.hub.ui.common.matchesSearchFacets
import kotlinx.coroutines.delay

private val tvHotSearches = listOf("沙丘", "繁花", "三体", "进击的巨人", "奥本海默", "庆余年", "鬼灭之刃")

@Composable
fun TvSearchScreen(viewModel: AppViewModel, nav: NavHostController) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val base = viewModel.repository.baseUrl
    val focus = remember { FocusRequester() }
    var query by rememberSaveable(base) { mutableStateOf("") }
    var result by remember(base) {
        mutableStateOf(viewModel.repository.cachedSearch(query.trim()))
    }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var activeSource by remember { mutableStateOf("all") }
    var genre by remember { mutableStateOf("") }
    var year by remember { mutableStateOf("") }
    var area by remember { mutableStateOf("") }
    fun selectSource(source: String) {
        activeSource = source
        genre = ""
        year = ""
        area = ""
    }

    LaunchedEffect(Unit) {
        delay(300)
        runCatching { focus.requestFocus() }
    }

    LaunchedEffect(base, query) {
        selectSource("all")
        error = null
        loading = false
        val keyword = query.trim()
        if (keyword.isBlank()) {
            result = null
            return@LaunchedEffect
        }
        val cached = viewModel.repository.cachedSearch(keyword)
        result = cached
        error = null
        loading = false
        if (cached != null) return@LaunchedEffect
        delay(420)
        loading = true
        viewModel.repository.search(keyword).onSuccess { result = it }.onFailure { error = it.message }
        loading = false
    }

    val groups = (result?.results ?: emptyList()).filter { it.list.isNotEmpty() }
    val selectedGroups = if (activeSource == "all") groups else groups.filter { it.sourceId == activeSource }
    val facetItems = selectedGroups.flatMap { it.list }
    val shown = selectedGroups.map { group ->
        group.copy(list = group.list.filter { it.matchesSearchFacets(genre, year, area) })
    }.filter { it.list.isNotEmpty() }

    Column(Modifier.fillMaxSize().background(AuroraColors.Background).padding(horizontal = 56.dp, vertical = 30.dp)) {
        TvTopNav(
            current = "search",
            serverLabel = if (state.prefs.mode == com.aurora.hub.data.HubMode.LOCAL) "本机引擎" else state.prefs.serverUrl,
            online = state.ready,
            onNavigate = nav::openTvTab,
        )
        Spacer(Modifier.height(22.dp))
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            modifier = Modifier.fillMaxWidth(0.68f).focusRequester(focus),
            placeholder = { Text("搜索电影、剧集、动漫…", color = AuroraColors.Muted2) },
            leadingIcon = { Icon(Icons.Rounded.Search, null, tint = AuroraColors.Muted) },
            singleLine = true,
            shape = RoundedCornerShape(10.dp),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        )
        Spacer(Modifier.height(12.dp))
        if (query.isBlank()) {
            Text("热门搜索", color = AuroraColors.Muted2, fontSize = 8.sp, letterSpacing = 2.sp)
            Spacer(Modifier.height(8.dp))
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(tvHotSearches) { keyword ->
                    Text(
                        keyword,
                        color = AuroraColors.InkDim,
                        fontSize = 11.sp,
                        modifier = Modifier
                            .background(Color.White.copy(alpha = 0.05f), RoundedCornerShape(20.dp))
                            .clickable { query = keyword }
                            .padding(horizontal = 14.dp, vertical = 8.dp),
                    )
                }
            }
            Spacer(Modifier.height(20.dp))
            Text("参与聚合搜索的片源：${state.sources.count { it.enabled && it.indexs }} 个", color = AuroraColors.Muted2, fontSize = 9.sp)
            return@Column
        }
        if (loading && result == null) {
            LoadingPane("并发搜索中…")
            return@Column
        }
        if (error != null) {
            EmptyPane("搜索失败", error.orEmpty())
            return@Column
        }
        if (result != null && groups.isEmpty()) {
            EmptyPane("没有找到相关结果", "换个关键词，或在设置里开启更多片源的聚合搜索。")
            return@Column
        }
        if (groups.isNotEmpty()) {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(bottom = 6.dp)) {
                item { SearchTab("全部", groups.sumOf { it.list.size }, activeSource == "all") { selectSource("all") } }
                items(groups, key = { it.sourceId }) { group ->
                    SearchTab(group.sourceName, group.list.size, activeSource == group.sourceId) { selectSource(group.sourceId) }
                }
            }
            SearchFacetMenus(facetItems, genre, year, area, { genre = it }, { year = it }, { area = it })
            if (shown.isEmpty()) EmptyPane("没有符合条件的影片", "可以清空筛选条件后再试。")
        }
        LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            items(shown, key = { it.sourceId }) { group ->
                Column {
                    Text(group.sourceName, color = AuroraColors.Ink, fontSize = 17.sp,
                        fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(vertical = 6.dp))
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        items(group.list, key = { "${it.sourceId}-${it.vodId}" }) { vod ->
                            TvPosterCard(
                                vod = vod,
                                baseUrl = base,
                                imageProxy = state.settings.imageProxy,
                                focused = false,
                                onClick = { nav.navigate("detail/${Uri.encode(vod.sourceId ?: group.sourceId)}/${Uri.encode(vod.vodId)}") },
                                onFocused = {},
                                cardWidth = 132,
                            )
                        }
                    }
                }
            }
        }
        if (loading) LoadingPane("正在加载更多结果…")
    }
}

@Composable
private fun SearchTab(label: String, count: Int, active: Boolean, onClick: () -> Unit) {
    var focused by remember { mutableStateOf(false) }
    Text(
        "$label $count",
        color = if (active || focused) AuroraColors.GoldInk else AuroraColors.InkDim,
        fontSize = 10.sp,
        modifier = Modifier
            .onFocusChanged { focused = it.hasFocus }
            .background(if (active || focused) AuroraColors.Gold else AuroraColors.SurfaceHigh, RoundedCornerShape(20.dp))
            .clickable { onClick() }
            .padding(horizontal = 12.dp, vertical = 6.dp),
    )
}
