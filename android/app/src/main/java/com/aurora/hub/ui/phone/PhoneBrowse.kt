package com.aurora.hub.ui.phone

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.aurora.hub.AppViewModel
import com.aurora.hub.data.FilterDef
import com.aurora.hub.ui.common.EmptyPane
import com.aurora.hub.ui.common.ErrorPane
import com.aurora.hub.ui.common.LoadingPane
import com.aurora.hub.ui.common.VodPoster
import com.aurora.hub.ui.theme.AuroraColors
import com.aurora.hub.ui.common.FacetMenu
import com.aurora.hub.ui.common.rememberBrowseState

@Composable
fun PhoneBrowseScreen(viewModel: AppViewModel, nav: NavHostController) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    val base = viewModel.repository.baseUrl
    val proxy = state.settings.imageProxy
    val sources = state.sources.filter { it.enabled && !it.push }

    val browse = rememberBrowseState(viewModel.repository, sources.map { it.id })
    val sourceId = browse.sourceId
    val home = browse.home
    val categoryId = browse.categoryId
    val filterValues = browse.filters
    val page = browse.page
    val payload = browse.payload
    val loading = browse.loading
    val error = browse.error

    val activeSource = sources.firstOrNull { it.id == sourceId }
    val filterDefs: List<FilterDef> = home?.filters?.get(categoryId).orEmpty()
    val activeCategory = home?.categories?.firstOrNull { it.typeId == categoryId }

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val cardWidth = (((maxWidth - 36.dp - 20.dp) / 3).value.toInt()).coerceAtLeast(78)
        LazyColumn(
            modifier = Modifier.fillMaxSize().statusBarsPadding(),
            contentPadding = PaddingValues(bottom = 96.dp),
        ) {
            item {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text("浏览片源", color = AuroraColors.Ink, fontSize = 24.sp, fontFamily = androidx.compose.ui.text.font.FontFamily.Serif, fontWeight = FontWeight.SemiBold)
                        Text("片源 → 分类 → 风格", color = AuroraColors.Muted2, fontSize = 9.sp, letterSpacing = 1.sp)
                    }
                    IconButton(onClick = { browse.refresh() }) {
                        Icon(Icons.Rounded.Refresh, "刷新", tint = AuroraColors.Muted)
                    }
                }
            }

            if (sources.isEmpty()) {
                item { EmptyPane("还没有可用片源", "到设置里启用或添加 OmniBox 脚本。") }
                return@LazyColumn
            }

            item {
                Text("片源", color = AuroraColors.Muted, fontSize = 9.sp, letterSpacing = 2.sp, modifier = Modifier.padding(horizontal = 18.dp, vertical = 6.dp))
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 18.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    items(sources, key = { it.id }) { source ->
                        BrowseChip(source.name, source.id == sourceId) { browse.selectSource(source.id) }
                    }
                }
            }

            if (activeSource != null) {
                item {
                    Text(activeSource.name, color = AuroraColors.Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(start = 18.dp, end = 18.dp, top = 18.dp))
                    Text(activeSource.description ?: "选择分类和筛选条件开始浏览。", color = AuroraColors.Muted2, fontSize = 9.5.sp, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(horizontal = 18.dp, vertical = 3.dp))
                }
            }

            if (home != null && (home.categories.isNotEmpty() || home.list.isNotEmpty())) {
                item {
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 18.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.spacedBy(7.dp),
                    ) {
                        if (home.list.isNotEmpty()) {
                            item { BrowseChip("推荐", categoryId.isEmpty()) { browse.selectCategory("") } }
                        }
                        items(home.categories, key = { it.typeId }) { category ->
                            BrowseChip(category.typeName, category.typeId == categoryId) {
                                browse.selectCategory(category.typeId)
                            }
                        }
                    }
                }
            }

            if (filterDefs.isNotEmpty()) {
                item {
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 18.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        items(filterDefs, key = { it.key }) { definition ->
                            FacetMenu(definition.name, filterValues[definition.key].orEmpty(), definition.value.orEmpty()) { value ->
                                val filters = if (value.isEmpty()) filterValues - definition.key else filterValues + (definition.key to value)
                                browse.selectFilters(filters)
                            }
                        }
                    }
                }
            }
            if (filterValues["_year"] != null || filterValues["_area"] != null) {
                item { Text("此片源按当前页筛选年份或地区", color = AuroraColors.Muted, fontSize = 11.sp, modifier = Modifier.padding(horizontal = 18.dp, vertical = 6.dp)) }
            }

            if (loading) {
                item { LoadingPane("正在加载影片…") }
            } else if (error != null) {
                item { ErrorPane(error) { browse.refresh() } }
            } else if (browse.videos.isEmpty()) {
                item {
                    Column(Modifier.fillMaxWidth().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(if (activeCategory != null) "「${activeCategory.typeName}」暂时没有内容" else "这个片源暂时没有影片", color = AuroraColors.InkDim, fontSize = 13.sp)
                        Spacer(Modifier.height(6.dp))
                        Text("可以换一个片源或清空筛选条件。", color = AuroraColors.Muted2, fontSize = 9.5.sp)
                    }
                }
            } else {
                items(browse.videos.chunked(3)) { row ->
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        row.forEach { vod ->
                            VodPoster(
                                vod = vod,
                                baseUrl = base,
                                imageProxy = proxy,
                                width = cardWidth,
                                onClick = { openDetail(nav, vod.sourceId ?: sourceId, vod.vodId) },
                            )
                        }
                        repeat(3 - row.size) { Spacer(Modifier.width(cardWidth.dp)) }
                    }
                }
            }
            if (!loading && error == null && payload != null && (page > 1 || payload.pagecount > 1 || payload.list.isNotEmpty())) {
                item {
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 14.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        BrowseChip("上一页", false) { if (page > 1) browse.selectPage(page - 1) }
                        Text(
                            "第 $page 页${payload.pagecount.takeIf { it > 0 }?.let { " / $it" } ?: ""}",
                            color = AuroraColors.Muted,
                            fontSize = 9.5.sp,
                            modifier = Modifier.weight(1f),
                        )
                        BrowseChip("下一页", false) {
                            if (payload.pagecount == 0 || page < payload.pagecount) browse.selectPage(page + 1)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun BrowseChip(label: String, active: Boolean, onClick: () -> Unit) {
    Text(
        label,
        color = if (active) AuroraColors.GoldInk else AuroraColors.InkDim,
        fontSize = 10.sp,
        modifier = Modifier
            .clip(RoundedCornerShape(7.dp))
            .background(if (active) AuroraColors.Gold else Color.White.copy(alpha = 0.045f))
            .border(1.dp, if (active) AuroraColors.Gold else AuroraColors.Line, RoundedCornerShape(7.dp))
            .clickable { onClick() }
            .padding(horizontal = 11.dp, vertical = 7.dp),
    )
}

private fun openDetail(nav: NavHostController, sourceId: String, vodId: String) {
    if (sourceId.isBlank() || vodId.isBlank()) return
    nav.navigate("detail/${android.net.Uri.encode(sourceId)}/${android.net.Uri.encode(vodId)}")
}
