package com.aurora.hub.data

import com.google.gson.annotations.SerializedName

data class ApiEnvelope<T>(
    val ok: Boolean = false,
    val data: T? = null,
    val error: ApiError? = null,
)

data class ApiError(val code: String? = null, val message: String? = null)

data class Category(
    @SerializedName("type_id") val typeId: String = "",
    @SerializedName("type_name") val typeName: String = "",
)

data class FilterOption(val name: String, val value: String)

data class FilterDef(
    val key: String,
    val name: String,
    val init: String? = null,
    val value: List<FilterOption> = emptyList(),
)

data class VodItem(
    @SerializedName("vod_id") val vodId: String = "",
    @SerializedName("vod_name") val vodName: String = "",
    @SerializedName("vod_pic") val vodPic: String? = null,
    @SerializedName("vod_backdrop") val vodBackdrop: String? = null,
    @SerializedName("type_id") val typeId: String? = null,
    @SerializedName("type_name") val typeName: String? = null,
    @SerializedName("vod_remarks") val remarks: String? = null,
    @SerializedName("vod_year") val year: String? = null,
    @SerializedName("vod_area") val area: String? = null,
    @SerializedName("vod_douban_score") val score: String? = null,
    @SerializedName("vod_douban_id") val doubanId: String? = null,
    @SerializedName("vod_subtitle") val subtitle: String? = null,
    @SerializedName("source_id") val sourceId: String? = null,
    @SerializedName("source_name") val sourceName: String? = null,
)

data class Episode(
    val name: String = "",
    @SerializedName("playId") val playId: String = "",
    val size: Long? = null,
)

data class PlaySource(val name: String = "", val episodes: List<Episode> = emptyList())

data class DetailVod(
    @SerializedName("vod_id") val vodId: String = "",
    @SerializedName("vod_name") val vodName: String = "",
    @SerializedName("vod_pic") val vodPic: String? = null,
    @SerializedName("vod_backdrop") val vodBackdrop: String? = null,
    @SerializedName("type_name") val typeName: String? = null,
    @SerializedName("vod_remarks") val remarks: String? = null,
    @SerializedName("vod_year") val year: String? = null,
    @SerializedName("vod_douban_score") val score: String? = null,
    @SerializedName("vod_douban_id") val doubanId: String? = null,
    @SerializedName("vod_subtitle") val subtitle: String? = null,
    @SerializedName("vod_content") val content: String? = null,
    @SerializedName("vod_director") val director: String? = null,
    @SerializedName("vod_actor") val actors: String? = null,
    @SerializedName("vod_area") val area: String? = null,
    @SerializedName("vod_play_sources") val playSources: List<PlaySource> = emptyList(),
    @SerializedName("source_id") val sourceId: String? = null,
    @SerializedName("source_name") val sourceName: String? = null,
) {
    fun toVod(): VodItem = VodItem(
        vodId = vodId,
        vodName = vodName,
        vodPic = vodPic,
        vodBackdrop = vodBackdrop,
        typeName = typeName,
        remarks = remarks,
        year = year,
        area = area,
        score = score,
        doubanId = doubanId,
        subtitle = subtitle,
        sourceId = sourceId,
        sourceName = sourceName,
    )
}

data class BannerItem(
    val title: String = "",
    val subtitle: String? = null,
    val backgroundImage: String = "",
    val genre: String? = null,
    val description: String? = null,
)

data class HomePayload(
    @SerializedName("class") val categories: List<Category> = emptyList(),
    val list: List<VodItem> = emptyList(),
    val filters: Map<String, List<FilterDef>>? = null,
    val banner: List<BannerItem>? = null,
)

data class HomeSection(
    val source: SourceRef = SourceRef(),
    val data: HomePayload = HomePayload(),
    val elapsedMs: Long = 0,
    val error: String? = null,
)

data class SourceRef(val id: String = "", val name: String = "", val group: String = "")

data class AggregatedHome(
    val sections: List<HomeSection> = emptyList(),
    val featured: List<VodItem> = emptyList(),
    val generatedAt: String? = null,
    val pending: Boolean = false,
)

data class SourceStatus(
    val ok: Boolean = false,
    val message: String = "",
    val checkedAt: String? = null,
    val latencyMs: Long? = null,
    val items: Int? = null,
)

data class SourceInfo(
    val id: String = "",
    val name: String = "",
    val group: String = "未分组",
    val language: String = "js",
    val version: String = "0.0.0",
    val description: String? = null,
    val author: String? = null,
    val repo: String? = null,
    val repoPath: String? = null,
    val scriptUrl: String? = null,
    val indexs: Boolean = false,
    val push: Boolean = false,
    val enabled: Boolean = true,
    val order: Int = 0,
    val env: Map<String, String> = emptyMap(),
    val dependencies: List<String> = emptyList(),
    val builtin: Boolean = false,
    val status: SourceStatus? = null,
    val lastCheckedAt: String? = null,
    val updatedAt: String? = null,
)

data class SearchSourceResult(
    val sourceId: String = "",
    val sourceName: String = "",
    val list: List<VodItem> = emptyList(),
    val total: Int = 0,
    val elapsedMs: Long = 0,
    val error: String? = null,
)

data class SearchAggregate(
    val query: String = "",
    val results: List<SearchSourceResult> = emptyList(),
    val total: Int = 0,
    val elapsedMs: Long = 0,
)

data class CategoryPayload(
    val page: Int = 1,
    val pagecount: Int = 0,
    val total: Int = 0,
    val list: List<VodItem> = emptyList(),
)

data class PlayUrl(val name: String = "", val url: String = "")

data class PlayPayload(
    val urls: List<PlayUrl> = emptyList(),
    val url: String? = null,
    val flag: String? = null,
    val header: Map<String, String>? = null,
    val headers: Map<String, String>? = null,
    val parse: Int = 0,
)

data class PlayResponse(val sourceId: String = "", val play: PlayPayload = PlayPayload(), val elapsedMs: Long = 0)

data class HistoryItem(
    val key: String = "",
    val sourceId: String = "",
    val sourceName: String = "",
    val vodId: String = "",
    val vodName: String = "",
    val vodPic: String? = null,
    val episodeName: String = "",
    val playId: String = "",
    val sourceIndex: Int = 0,
    val episodeIndex: Int = 0,
    val position: Long = 0,
    val duration: Long = 0,
    val updatedAt: String = "",
)

data class FavoriteItem(
    val key: String = "",
    val sourceId: String = "",
    val sourceName: String = "",
    val vod: VodItem = VodItem(),
    val createdAt: String = "",
)

data class PlaybackPrefs(
    val preferProxy: Boolean = true,
    val autoPlayNext: Boolean = true,
    val rememberProgress: Boolean = true,
    val seekStep: Int = 10,
)

data class PublicSettings(
    val siteName: String = "极光影视",
    val tagline: String = "把散落的片源，收进一束光。",
    val playback: PlaybackPrefs = PlaybackPrefs(),
    val imageProxy: Boolean = true,
    val ambientLight: Boolean = true,
    val autoUpdateSources: Boolean = true,
)

data class HealthInfo(
    val name: String = "Aurora",
    val version: String = "1.0.0",
    val engine: String = "inline",
    val local: Boolean = true,
    val sources: Int = 0,
    val enabledSources: Int = 0,
    val uptimeSec: Long = 0,
    val platform: String = "",
)

data class ProbeResult(
    val ok: Boolean = false,
    val message: String = "",
    val elapsedMs: Long = 0,
    val categories: Int = 0,
    val items: Int = 0,
    val logs: List<String> = emptyList(),
)

data class CatalogScript(
    val path: String = "",
    val name: String = "",
    val group: String = "",
    val version: String = "",
    val description: String? = null,
    val indexs: Boolean = false,
    val dependencies: List<String> = emptyList(),
)

data class CatalogResult(
    val repo: String = "",
    val branch: String = "",
    val scripts: List<CatalogScript> = emptyList(),
    val warning: String? = null,
)

data class ImportedSource(val id: String = "", val name: String = "")
data class ImportResult(
    val added: Int = 0,
    val updated: Int = 0,
    val skipped: Int = 0,
    val sources: List<ImportedSource> = emptyList(),
    val errors: List<String> = emptyList(),
)

data class HistoryEnvelope(val items: List<HistoryItem> = emptyList())
data class FavoritesEnvelope(val items: List<FavoriteItem> = emptyList())
data class ToggleFavoriteResult(val favorited: Boolean = false)

data class PlayRequest(val source: String, val playId: String, val flag: String? = null)
data class HistoryRequest(
    val sourceId: String,
    val sourceName: String,
    val vod: VodItem,
    val episodeName: String,
    val playId: String,
    val sourceIndex: Int,
    val episodeIndex: Int,
    val position: Long,
    val duration: Long,
)
data class FavoriteRequest(val sourceId: String, val sourceName: String, val vod: VodItem)

internal fun <T> ApiEnvelope<T>.requireData(): T =
    data ?: throw IllegalStateException(error?.message ?: "服务没有返回数据")

data class CastTarget(
    val id: String = "",
    val name: String = "",
    val ip: String = "",
    val port: Int = 8898,
    val platform: String = "android-tv",
    val protocol: String? = null,
    val lastSeen: String = "",
    val online: Boolean = true,
)

data class CastSendResult(
    val target: String = "",
    val delivered: Boolean = false,
)

data class CastRegisterBody(
    val deviceId: String,
    val name: String,
    val ip: String,
    val port: Int,
    val platform: String = "android-tv",
)

data class CastSendBody(
    val targetId: String,
    val url: String,
    val headers: Map<String, String> = emptyMap(),
    val title: String = "",
    val episode: String = "",
    val poster: String = "",
    val position: Long = 0,
    val hls: Boolean = false,
)

data class DoubanRating(val score: String, val doubanId: String)

data class RatingPayload(val rating: DoubanRating? = null)

fun String?.validRating(): String? = this?.trim()?.takeIf {
    val score = it.toDoubleOrNull()
    score != null && score > 0 && score <= 10
}
