package com.aurora.hub.ui.common

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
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
    var selectedId by rememberSaveable { mutableStateOf("") }
    var refreshCount by remember { mutableStateOf(0) }
    val requestedId = selectedId.takeIf { it in sourceIds }
    // Changes to the request discard the previous catalog and its category queries together.
    val requestSources = requestedId?.let { listOf(it) } ?: sourceIds
    val baseUrl = repository.baseUrl
    var catalog by remember(baseUrl, requestedId, requestSources, refreshCount) {
        mutableStateOf<BrowseCatalog?>(null)
    }
    LaunchedEffect(baseUrl, requestedId, requestSources, refreshCount) {
        catalog = when {
            requestSources.isEmpty() -> null
            requestSources.size == 1 -> repository.loadBrowseCatalog(requestSources.single(), refreshCount > 0)
            else -> repository.findBrowseCatalog(requestSources, refreshCount > 0)
        }
    }

    var query by remember(catalog) { mutableStateOf(catalog?.query ?: BrowseQuery()) }
    val activeCatalog = catalog
    val sourceId = activeCatalog?.sourceId ?: requestedId.orEmpty()
    var category by remember(activeCatalog, query) {
        mutableStateOf(activeCatalog?.category?.takeIf { query == activeCatalog.query })
    }
    LaunchedEffect(activeCatalog, query) {
        if (activeCatalog != null && query.categoryId.isNotEmpty() && category == null) {
            category = repository.category(sourceId, query.categoryId, query.page, query.filters)
        }
    }

    return BrowseState(
        sourceId = sourceId,
        home = activeCatalog?.home,
        categoryId = query.categoryId,
        filters = query.filters,
        page = query.page,
        payload = category?.getOrNull(),
        loading = activeCatalog == null || (query.categoryId.isNotEmpty() && category == null),
        error = activeCatalog?.error ?: category?.exceptionOrNull()?.message,
        selectSource = { selectedId = it },
        selectCategory = { if (query.categoryId != it) query = BrowseQuery(categoryId = it) },
        selectFilters = { query = query.copy(page = 1, filters = it) },
        selectPage = { query = query.copy(page = it) },
        refresh = { refreshCount += 1 },
    )
}

private suspend fun AuroraRepository.loadBrowseCatalog(sourceId: String, refresh: Boolean): BrowseCatalog {
    val section = home(sourceId, refresh).getOrElse {
        return BrowseCatalog(sourceId, error = it.message ?: "片源加载失败")
    }.sections.firstOrNull { it.source.id == sourceId }
        ?: return BrowseCatalog(sourceId, error = "服务没有返回该片源的数据")
    section.error?.takeIf { it.isNotBlank() }?.let { return BrowseCatalog(sourceId, error = it) }

    val home = section.data
    val defaultCategory = home.categories.firstOrNull { it.typeId == "all" } ?: home.categories.firstOrNull()
    if (defaultCategory == null) return BrowseCatalog(sourceId, home)

    val categoryId = defaultCategory.typeId
    val firstPage = category(sourceId, categoryId, 1)
    if (firstPage.getOrNull()?.list.isNullOrEmpty() && home.list.isNotEmpty()) {
        return BrowseCatalog(sourceId, home)
    }
    return BrowseCatalog(sourceId, home, BrowseQuery(categoryId), firstPage)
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
