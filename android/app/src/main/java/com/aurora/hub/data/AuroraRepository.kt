package com.aurora.hub.data

import android.content.Context
import com.aurora.hub.engine.LocalEngine
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class AuroraRepository(
    private val context: Context,
    private val settingsStore: SettingsStore,
    private val localEngine: LocalEngine,
) {
    @Volatile
    var baseUrl: String? = null
        private set

    private fun api(): HubApi = HubClient.api(baseUrl ?: throw HubException("尚未连接 Hub"))

    suspend fun connect(prefs: AppPrefs): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            if (prefs.mode == HubMode.LOCAL) {
                localEngine.ensureStarted()
                if (!localEngine.awaitReady()) {
                    val detail = (localEngine.state.value as? com.aurora.hub.engine.EngineState.Failed)?.message
                    return@withContext Result.failure(HubException(detail ?: "本地引擎启动失败"))
                }
                baseUrl = LocalEngine.BASE_URL
            } else {
                baseUrl = HubClient.normalize(prefs.serverUrl)
            }
            val health = api().health()
            if (!health.ok) {
                return@withContext Result.failure(HubException(health.error?.message ?: "Hub 健康检查失败"))
            }
            Result.success(Unit)
        } catch (throwable: Throwable) {
            baseUrl = null
            Result.failure(HubException(HubClient.parseError(throwable), cause = throwable))
        }
    }

    suspend fun health(): Result<HealthInfo> = api().safe { health() }
    suspend fun settings(): Result<PublicSettings> = api().safe { settings() }

    suspend fun patchSettings(body: Map<String, Any>): Result<PublicSettings> = api().safe { patchSettings(body) }

    suspend fun sources(): Result<List<SourceInfo>> = api().safe { sources() }

    suspend fun home(source: String? = null, refresh: Boolean = false): Result<AggregatedHome> =
        api().safe { home(source, if (refresh) 1 else null) }

    suspend fun detail(source: String, id: String): Result<DetailVod> = api().safe { detail(source, id) }

    suspend fun category(
        source: String,
        categoryId: String,
        page: Int,
        filters: Map<String, String> = emptyMap(),
    ): Result<CategoryPayload> = api().safe {
        category(source, categoryId, page, if (filters.isEmpty()) null else HubClient.gson.toJson(filters))
    }

    suspend fun search(keyword: String): Result<SearchAggregate> = api().safe { search(keyword) }

    suspend fun play(source: String, playId: String, flag: String? = null): Result<PlayResponse> =
        api().safe { play(PlayRequest(source, playId, flag)) }

    suspend fun history(): Result<List<HistoryItem>> =
        api().safe { history() }.map { it.items }

    suspend fun saveHistory(request: HistoryRequest): Result<HistoryItem> = api().safe { saveHistory(request) }

    suspend fun clearHistory(): Result<Unit> = api().safe { clearHistory() }.map { }

    suspend fun favorites(): Result<List<FavoriteItem>> =
        api().safe { favorites() }.map { it.items }

    suspend fun toggleFavorite(sourceId: String, sourceName: String, vod: VodItem): Result<Boolean> =
        api().safe { toggleFavorite(FavoriteRequest(sourceId, sourceName, vod)) }.map { it.favorited }

    suspend fun probe(sourceId: String): Result<ProbeResult> = api().safe { probeSource(sourceId) }

    suspend fun updateSource(id: String, patch: Map<String, Any>): Result<SourceInfo> =
        api().safe { patchSource(id, patch) }

    suspend fun refreshSource(id: String): Result<SourceInfo> = api().safe { refreshSource(id) }

    suspend fun deleteSource(id: String): Result<Unit> = api().safe { deleteSource(id) }.map { }

    suspend fun reorder(ids: List<String>): Result<List<SourceInfo>> =
        api().safe { reorder(mapOf("ids" to ids)) }

    suspend fun importUrl(url: String, name: String? = null, group: String? = null): Result<ImportResult> =
        api().safe {
            importSources(
                mapOf(
                    "url" to url,
                    "name" to (name ?: ""),
                    "group" to (group ?: "自定义"),
                ),
            )
        }

    suspend fun scanRepo(repo: String): Result<CatalogResult> =
        api().safe { scanRepo(mapOf("repo" to repo)) }

    suspend fun importRepo(repo: String, paths: List<String>): Result<ImportResult> =
        api().safe { importSources(mapOf("repo" to repo, "paths" to paths)) }

    suspend fun castTargets(): Result<List<CastTarget>> {
        val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? android.net.wifi.WifiManager
        val lock = runCatching { wifi?.createMulticastLock("aurora-dlna")?.apply { acquire() } }.getOrNull()
        return try {
            api().safe { castTargets() }
        } finally {
            if (lock?.isHeld == true) lock.release()
        }
    }

    suspend fun registerCast(deviceId: String, name: String, ip: String, port: Int): Result<CastTarget> =
        api().safe {
            registerCast(CastRegisterBody(deviceId = deviceId, name = name, ip = ip, port = port))
        }

    suspend fun unregisterCast(deviceId: String): Result<Unit> =
        api().safe { unregisterCast(mapOf("deviceId" to deviceId)) }.map { }

    suspend fun castSend(
        targetId: String,
        url: String,
        headers: Map<String, String>,
        title: String,
        episode: String,
        poster: String?,
        position: Long,
        hls: Boolean,
    ): Result<CastSendResult> =
        api().safe {
            castSend(
                CastSendBody(
                    targetId = targetId,
                    url = url,
                    headers = headers,
                    title = title,
                    episode = episode,
                    poster = poster ?: "",
                    position = position,
                    hls = hls,
                ),
            )
        }

    fun imageUrl(path: String?, proxy: Boolean): String? {
        if (path.isNullOrBlank()) return null
        if (path.startsWith("data:")) return path
        val base = baseUrl ?: return path
        if (path.startsWith("/")) return base.removeSuffix("/") + path
        if (!path.startsWith("http")) return path
        if (!proxy) return path
        return base.removeSuffix("/") + "/api/image?url=" + java.net.URLEncoder.encode(path, "UTF-8")
    }
}
