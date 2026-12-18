package com.aurora.hub.ui.phone

import android.content.Context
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.aurora.hub.AppViewModel
import com.aurora.hub.data.VodItem
import com.aurora.hub.ui.common.EmptyPane
import com.aurora.hub.ui.common.ErrorPane
import com.aurora.hub.ui.common.LoadingPane
import com.aurora.hub.ui.common.VodPoster
import com.aurora.hub.ui.theme.AuroraColors
import com.aurora.hub.ui.common.SearchFacetMenus
import com.aurora.hub.ui.common.matchesSearchFacets
import kotlinx.coroutines.delay

private val hotSearches = listOf("沙丘", "繁花", "三体", "进击的巨人", "奥本海默", "庆余年")

@Composable
fun PhoneSearchScreen(viewModel: AppViewModel, nav: NavHostController) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val base = viewModel.repository.baseUrl
    val context = LocalContext.current
    val recentStore = remember { context.getSharedPreferences("aurora_searches", Context.MODE_PRIVATE) }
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
    var recent by remember { mutableStateOf(recentStore.getString("list", "")?.split("|")?.filter { it.isNotBlank() } ?: emptyList()) }

    fun saveRecent(value: String) {
        val next = (listOf(value) + recent.filter { it != value }).take(8)
        recent = next
        recentStore.edit().putString("list", next.joinToString("|")).apply()
    }

    LaunchedEffect(base, query) {
        selectSource("all")
        val keyword = query.trim()
        if (keyword.isBlank()) {
            result = null
            error = null
            loading = false
            return@LaunchedEffect
        }
        val cached = viewModel.repository.cachedSearch(keyword)
        result = cached
        error = null
        loading = false
        if (cached != null) return@LaunchedEffect
        delay(380)
        loading = true
        viewModel.repository.search(keyword)
            .onSuccess {
                result = it
                error = null
                saveRecent(keyword)
            }
            .onFailure { error = it.message }
        loading = false
    }

    val groups = (result?.results ?: emptyList()).filter { it.list.isNotEmpty() }
    val selectedGroups = if (activeSource == "all") groups else groups.filter { it.sourceId == activeSource }
    val facetItems = selectedGroups.flatMap { it.list }
    val shown = selectedGroups.map { group ->
        group.copy(list = group.list.filter { it.matchesSearchFacets(genre, year, area) })
    }.filter { it.list.isNotEmpty() }

    LazyColumn(
        Modifier.fillMaxSize().background(AuroraColors.Background).statusBarsPadding(),
        contentPadding = PaddingValues(bottom = 26.dp),
    ) {
        item {
            Column(Modifier.padding(horizontal = 18.dp, vertical = 14.dp)) {
                Text("搜索", color = AuroraColors.Ink, fontSize = 28.sp, fontFamily = FontFamily.Serif)
                Spacer(Modifier.height(14.dp))
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it },
                    modifier = Modifier.fillMaxWidth(),
                    placeholder = { Text("电影、剧集、动漫…", color = AuroraColors.Muted2, fontSize = 13.sp) },
                    leadingIcon = { Icon(Icons.Rounded.Search, null, tint = AuroraColors.Muted) },
                    trailingIcon = {
                        if (query.isNotBlank()) {
                            IconButton(onClick = { query = "" }) {
                                Icon(Icons.Rounded.Close, "清空", tint = AuroraColors.Muted)
                            }
                        }
                    },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    keyboardActions = KeyboardActions(onSearch = { saveRecent(query.trim()) }),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = AuroraColors.Gold.copy(alpha = 0.5f),
                        unfocusedBorderColor = AuroraColors.Line,
                        focusedContainerColor = AuroraColors.Surface,
                        unfocusedContainerColor = AuroraColors.Surface,
                    ),
                )
            }
        }

        if (query.isBlank()) {
            item {
                Column(Modifier.padding(horizontal = 18.dp)) {
                    Text("热门搜索", color = AuroraColors.Muted2, fontSize = 8.sp, letterSpacing = 2.sp)
                    Spacer(Modifier.height(10.dp))
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                        items(hotSearches) { keyword ->
                            Text(
                                keyword,
                                color = AuroraColors.InkDim,
                                fontSize = 11.sp,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(20.dp))
                                    .background(Color.White.copy(alpha = 0.05f))
                                    .clickable { query = keyword }
                                    .padding(horizontal = 13.dp, vertical = 7.dp),
                            )
                        }
                    }
                    if (recent.isNotEmpty()) {
                        Spacer(Modifier.height(24.dp))
                        Text("最近搜索", color = AuroraColors.Muted2, fontSize = 8.sp, letterSpacing = 2.sp)
                        Spacer(Modifier.height(10.dp))
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                            items(recent) { keyword ->
                                Text(
                                    keyword,
                                    color = AuroraColors.Muted,
                                    fontSize = 11.sp,
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(20.dp))
                                        .background(Color.White.copy(alpha = 0.03f))
                                        .clickable { query = keyword }
                                        .padding(horizontal = 13.dp, vertical = 7.dp),
                                )
                            }
                        }
                    }
                    Spacer(Modifier.height(28.dp))
                    Text(
                        "参与聚合搜索的片源：${state.sources.count { it.enabled && it.indexs }} 个",
                        color = AuroraColors.Muted2,
                        fontSize = 9.sp,
                    )
                }
            }
            return@LazyColumn
        }

        when {
            loading && result == null -> item { LoadingPane("正在搜索片源…") }
            error != null -> item { ErrorPane(error ?: "搜索失败") }
            result != null && groups.isEmpty() -> item {
                EmptyPane("没有找到相关影片")
            }
            else -> {
                item {
                    Column(Modifier.padding(horizontal = 18.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (groups.isNotEmpty()) {
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                                item { SearchChip("全部", groups.sumOf { it.list.size }, activeSource == "all") { selectSource("all") } }
                                items(groups, key = { it.sourceId }) { group ->
                                    SearchChip(group.sourceName, group.list.size, activeSource == group.sourceId) {
                                        selectSource(group.sourceId)
                                    }
                                }
                            }
                            SearchFacetMenus(facetItems, genre, year, area, { genre = it }, { year = it }, { area = it })
                        }
                    }
                }
                if (groups.isNotEmpty() && shown.isEmpty()) {
                    item { EmptyPane("没有符合条件的影片", "可以清空筛选条件后再试。") }
                }
                items(shown, key = { it.sourceId }) { group ->
                    Column(Modifier.padding(top = 8.dp)) {
                        Row(
                            Modifier.fillMaxWidth().padding(horizontal = 18.dp),
                            verticalAlignment = Alignment.Bottom,
                        ) {
                            Column(Modifier.weight(1f)) {
                                Text(group.sourceName, color = AuroraColors.Ink, fontSize = 15.sp)
                                Text("${group.total} 条 · ${group.elapsedMs}ms", color = AuroraColors.Muted2, fontSize = 8.sp)
                            }
                            if (loading) CircularProgressIndicator(
                                color = AuroraColors.Gold,
                                strokeWidth = 1.5.dp,
                                modifier = Modifier.size(14.dp),
                            )
                        }
                        Spacer(Modifier.height(8.dp))
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = 18.dp),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            items(group.list, key = { "${it.sourceId}-${it.vodId}" }) { vod ->
                                VodPoster(
                                    vod = vod,
                                    baseUrl = base,
                                    imageProxy = state.settings.imageProxy,
                                    onClick = { nav.navigate("detail/${Uri.encode(vod.sourceId ?: group.sourceId)}/${Uri.encode(vod.vodId)}") },
                                    showSource = false,
                                )
                            }
                        }
                    }
                }
                val failures = result?.results?.filter { it.error != null } ?: emptyList()
                if (failures.isNotEmpty()) {
                    item {
                        Column(Modifier.padding(18.dp)) {
                            Text("${failures.size} 个片源没有返回结果", color = AuroraColors.Muted2, fontSize = 9.sp)
                            failures.take(4).forEach { failure ->
                                Text(
                                    "${failure.sourceName}：${failure.error}",
                                    color = AuroraColors.Muted2,
                                    fontSize = 8.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.padding(top = 3.dp),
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
private fun SearchChip(label: String, count: Int, active: Boolean, onClick: () -> Unit) {
    Text(
        "$label $count",
        color = if (active) AuroraColors.GoldInk else AuroraColors.Muted,
        fontSize = 10.sp,
        modifier = Modifier
            .clip(RoundedCornerShape(20.dp))
            .background(if (active) AuroraColors.Gold else Color.White.copy(alpha = 0.05f))
            .clickable { onClick() }
            .padding(horizontal = 11.dp, vertical = 6.dp),
    )
}
