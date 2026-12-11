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
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Refresh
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import com.aurora.hub.AppViewModel
import com.aurora.hub.data.CategoryPayload
import com.aurora.hub.data.FilterDef
import com.aurora.hub.data.HomePayload
import com.aurora.hub.data.VodItem
import com.aurora.hub.ui.common.EmptyPane
import com.aurora.hub.ui.common.ErrorPane
import com.aurora.hub.ui.common.LoadingPane
import com.aurora.hub.ui.common.VodPoster
import com.aurora.hub.ui.theme.AuroraColors

@Composable
fun PhoneBrowseScreen(viewModel: AppViewModel, nav: NavHostController) {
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
        if (sources.none { it.id == sourceId }) {
            sourceId = sources.firstOrNull()?.id.orEmpty()
        }
    }

    LaunchedEffect(sourceId, reload) {
        if (sourceId.isBlank()) return@LaunchedEffect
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
                categoryId = data.categories.firstOrNull { it.typeId == "all" }?.typeId
                    ?: data.categories.firstOrNull()?.typeId
                    ?: ""
            }
            .onFailure { error = it.message }
        loading = false
    }

    LaunchedEffect(sourceId, categoryId, page, filterValues) {
        if (sourceId.isBlank() || categoryId.isBlank()) return@LaunchedEffect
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
                    IconButton(onClick = { reload += 1 }) {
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
                        BrowseChip(source.name, source.id == sourceId) { sourceId = source.id }
                    }
                }
            }

            if (activeSource != null) {
                item {
                    Text(activeSource.name, color = AuroraColors.Ink, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(start = 18.dp, end = 18.dp, top = 18.dp))
                    Text(activeSource.description ?: "选择分类和筛选条件开始浏览。", color = AuroraColors.Muted2, fontSize = 9.5.sp, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(horizontal = 18.dp, vertical = 3.dp))
                }
            }

            if ((home?.categories ?: emptyList()).isNotEmpty()) {
                item {
                    LazyRow(
                        contentPadding = PaddingValues(horizontal = 18.dp, vertical = 10.dp),
                        horizontalArrangement = Arrangement.spacedBy(7.dp),
                    ) {
                        items(home?.categories ?: emptyList(), key = { it.typeId }) { category ->
                            BrowseChip(category.typeName, category.typeId == categoryId) {
                                categoryId = category.typeId
                                filterValues = emptyMap()
                                page = 1
                            }
                        }
                    }
                }
            }

            if (filterDefs.isNotEmpty()) {
                item {
                    Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp)) {
                        filterDefs.forEach { definition ->
                            Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text(definition.name, color = AuroraColors.Muted2, fontSize = 9.sp, modifier = Modifier.width(48.dp))
                                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    item {
                                        BrowseChip("全部", filterValues[definition.key].isNullOrBlank()) {
                                            filterValues = filterValues - definition.key
                                            page = 1
                                        }
                                    }
                                    items(definition.value.orEmpty().filter { it.name != "全部" && it.value.isNotBlank() }, key = { "${definition.key}-${it.value}" }) { option ->
                                        BrowseChip(option.name, filterValues[definition.key] == option.value) {
                                            filterValues = filterValues + (definition.key to option.value)
                                            page = 1
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            if (loading) {
                item { LoadingPane("正在加载分类…") }
            } else if (error != null) {
                item { ErrorPane(error ?: "加载失败") { reload += 1 } }
            } else if (payload == null || payload?.list.isNullOrEmpty()) {
                item {
                    Column(Modifier.fillMaxWidth().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(if (activeCategory != null) "「${activeCategory.typeName}」暂时没有内容" else "这个片源没有返回分类", color = AuroraColors.InkDim, fontSize = 13.sp)
                        Spacer(Modifier.height(6.dp))
                        Text("可以换一个片源或清空筛选条件。", color = AuroraColors.Muted2, fontSize = 9.5.sp)
                    }
                }
            } else {
                val list = payload?.list.orEmpty()
                items(list.chunked(3)) { row ->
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
                item {
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = 18.dp, vertical = 14.dp),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        BrowseChip("上一页", false) { if (page > 1) page -= 1 }
                        Text(
                            "第 $page 页${payload?.pagecount?.takeIf { it > 0 }?.let { " / $it" } ?: ""}",
                            color = AuroraColors.Muted,
                            fontSize = 9.5.sp,
                            modifier = Modifier.weight(1f),
                        )
                        BrowseChip("下一页", false) {
                            if (payload?.pagecount == 0 || page < (payload?.pagecount ?: 0)) page += 1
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
