package com.aurora.hub.ui.common

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import com.aurora.hub.data.AggregatedHome
import com.aurora.hub.data.AuroraRepository
import com.aurora.hub.data.CategoryPayload
import com.aurora.hub.data.HomePayload
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

internal class BrowseState(
    val sourceId: String,
    val home: HomePayload?,
    val categoryId: String,
    val filters: Map<String, String>,
    val page: Int,
    val payload: CategoryPayload?,
    val loading: Boolean,
    val error: String?,
    val selectSource: (String) -> Unit,
    val selectCategory: (String) -> Unit,
    val selectFilters: (Map<String, String>) -> Unit,
    val selectPage: (Int) -> Unit,
    val refresh: () -> Unit,
) {
    val videos get() = if (categoryId.isEmpty()) home?.list.orEmpty() else payload?.list.orEmpty()
}

private data class BrowseQuery(
    val categoryId: String = "",
    val page: Int = 1,
    val filters: Map<String, String> = emptyMap(),
)

private class BrowseCatalog(
    val sourceId: String,
    val home: HomePayload? = null,
    val query: BrowseQuery = BrowseQuery(),
    val category: Result<CategoryPayload>? = null,
    val error: String? = null,
) {
    val hasVideos get() = if (query.categoryId.isEmpty()) {
        !home?.list.isNullOrEmpty()
    } else {
        !category?.getOrNull()?.list.isNullOrEmpty()
    }
}

@Composable
internal fun rememberBrowseState(repository: AuroraRepository, sourceIds: List<String>): BrowseState {
    val baseUrl = repository.baseUrl
    var selectedId by rememberSaveable(baseUrl) { mutableStateOf("") }
    var selectedCategory by rememberSaveable(baseUrl, selectedId) { mutableStateOf<String?>(null) }
    var page by rememberSaveable(baseUrl, selectedId) { mutableStateOf(1) }
    var filters by rememberSaveable(baseUrl, selectedId) { mutableStateOf(hashMapOf<String, String>()) }
    var refreshCount by remember { mutableStateOf(0) }
    var appliedRefresh by remember { mutableStateOf(0) }
    var appliedCategoryRefresh by remember { mutableStateOf(0) }
    val requestedId = selectedId.takeIf { it in sourceIds }
    val requestSources = requestedId?.let { listOf(it) } ?: sourceIds
    var catalog by remember(baseUrl, requestedId, requestSources) {
        mutableStateOf(requestSources.firstNotNullOfOrNull { sourceId ->
            repository.cachedSourceHome(sourceId)?.catalogFor(sourceId)
                ?.takeIf { requestedId != null || it.hasVideos }
        })
    }

    LaunchedEffect(baseUrl, requestedId, requestSources, refreshCount) {
        val refresh = refreshCount != appliedRefresh
        appliedRefresh = refreshCount
        val next = when {
            requestSources.isEmpty() -> null
            requestSources.size == 1 -> repository.loadBrowseCatalog(requestSources.single(), refresh)
            else -> catalog?.takeIf { !refresh && it.hasVideos }
                ?: repository.findBrowseCatalog(requestSources, refresh)
        }
        catalog = next
        if (selectedId != next?.sourceId && !next?.sourceId.isNullOrEmpty() && next?.hasVideos == true) {
            selectedId = next.sourceId
        }
    }

    val sourceId = catalog?.sourceId ?: requestedId.orEmpty()
    val categoryId = selectedCategory ?: catalog?.query?.categoryId.orEmpty()
    var category by remember(baseUrl, sourceId, categoryId, page, filters) {
        mutableStateOf(
            repository.cachedCategory(sourceId, categoryId, page, filters)?.let { Result.success(it) }
                ?: catalog?.category?.takeIf { catalog?.query == BrowseQuery(categoryId, page, filters) },
        )
    }
    LaunchedEffect(baseUrl, sourceId, categoryId, page, filters, refreshCount) {
        val refresh = refreshCount != appliedCategoryRefresh
        appliedCategoryRefresh = refreshCount
        if (sourceId.isNotEmpty() && categoryId.isNotEmpty() && (refresh || category == null)) {
            val result = repository.category(sourceId, categoryId, page, filters, refresh)
            if (result.isSuccess || category == null) category = result
        }
    }

    return BrowseState(
        sourceId = sourceId,
        home = catalog?.home,
        categoryId = categoryId,
        filters = filters,
        page = page,
        payload = category?.getOrNull(),
        loading = catalog == null || (categoryId.isNotEmpty() && category == null),
        error = catalog?.error ?: category?.exceptionOrNull()?.message,
        selectSource = { selectedId = it },
        selectCategory = {
            if (categoryId != it) {
                selectedCategory = it
                page = 1
                filters = hashMapOf()
            }
        },
        selectFilters = {
            page = 1
            filters = HashMap(it)
        },
        selectPage = { page = it },
        refresh = { refreshCount += 1 },
    )
}

private fun AggregatedHome.catalogFor(sourceId: String): BrowseCatalog {
    val section = sections.firstOrNull { it.source.id == sourceId }
        ?: return BrowseCatalog(sourceId, error = "服务没有返回该片源的数据")
    section.error?.takeIf { it.isNotBlank() }?.let { return BrowseCatalog(sourceId, error = it) }
    val home = section.data
    if (home.list.isNotEmpty()) return BrowseCatalog(sourceId, home)
    val category = home.categories.firstOrNull { it.typeId == "all" } ?: home.categories.firstOrNull()
    return BrowseCatalog(sourceId, home, BrowseQuery(categoryId = category?.typeId.orEmpty()))
}

private suspend fun AuroraRepository.loadBrowseCatalog(sourceId: String, refresh: Boolean): BrowseCatalog {
    val response = sourceHome(sourceId, refresh).getOrElse {
        return cachedSourceHome(sourceId)?.catalogFor(sourceId)
            ?: BrowseCatalog(sourceId, error = it.message ?: "片源加载失败")
    }
    val catalog = response.catalogFor(sourceId)
    val categoryId = catalog.query.categoryId
    if (categoryId.isEmpty()) return catalog
    return BrowseCatalog(sourceId, catalog.home, catalog.query, category(sourceId, categoryId, 1))
}

private suspend fun AuroraRepository.findBrowseCatalog(sourceIds: List<String>, refresh: Boolean): BrowseCatalog {
    for (group in sourceIds.chunked(4)) {
        val available = coroutineScope {
            val results = Channel<BrowseCatalog>(group.size)
            val requests = group.map { sourceId ->
                launch { results.send(loadBrowseCatalog(sourceId, refresh)) }
            }
            try {
                repeat(group.size) {
                    val catalog = results.receive()
                    if (catalog.hasVideos) return@coroutineScope catalog
                }
                null
            } finally {
                requests.forEach { it.cancel() }
                results.cancel()
            }
        }
        if (available != null) return available
    }
    return BrowseCatalog("", error = "暂时没有可浏览的影片。可以选择片源查看详情，或稍后重试。")
}
