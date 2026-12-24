package com.aurora.hub

import android.app.Application
import android.util.Log
import android.os.SystemClock
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.aurora.hub.data.AggregatedHome
import com.aurora.hub.data.AppUpdate
import com.aurora.hub.data.AppUpdateClient
import com.aurora.hub.data.AppPrefs
import com.aurora.hub.data.AuroraRepository
import com.aurora.hub.data.HealthInfo
import com.aurora.hub.data.HubMode
import com.aurora.hub.data.ImportResult
import com.aurora.hub.data.PlayerSession
import com.aurora.hub.data.PublicSettings
import com.aurora.hub.data.DetailVod
import com.aurora.hub.data.SettingsStore
import com.aurora.hub.data.SourceInfo
import com.aurora.hub.data.CastTarget
import com.aurora.hub.data.CastSendResult
import com.aurora.hub.cast.CastNetwork
import com.aurora.hub.engine.EngineState
import com.aurora.hub.engine.LocalEngine
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class AppUiState(
    val prefs: AppPrefs = AppPrefs(),
    val onboarding: Boolean = true,
    val connecting: Boolean = false,
    val ready: Boolean = false,
    val health: HealthInfo? = null,
    val settings: PublicSettings = PublicSettings(),
    val sources: List<SourceInfo> = emptyList(),
    val error: String? = null,
    val engineState: EngineState = EngineState.Idle,
)

data class HomeUiState(
    val data: AggregatedHome? = null,
    val loading: Boolean = true,
    val error: String? = null,
)

sealed class AppUpdateState(val message: String? = null) {
    data object Idle : AppUpdateState()
    data object Checking : AppUpdateState("正在检查更新…")
    data object Current : AppUpdateState("已是最新版本")
    data object Failed : AppUpdateState("暂时无法检查更新，请稍后重试")
    data class Available(val update: AppUpdate, val showPrompt: Boolean = true) :
        AppUpdateState("发现新版本 v${update.version}")
}

class AppViewModel(application: Application) : AndroidViewModel(application) {
    private val playerSessionState = androidx.compose.runtime.mutableStateOf<PlayerSession?>(null)
    var playerSession: PlayerSession?
        get() = playerSessionState.value
        private set(value) { playerSessionState.value = value }

    private val settingsStore = SettingsStore(application)
    private val localEngine = LocalEngine(application)
    val repository = AuroraRepository(application, settingsStore, localEngine)

    private var castJob: Job? = null
    private var castDeviceId: String? = null

    private val _state = MutableStateFlow(AppUiState())
    val state: StateFlow<AppUiState> = _state.asStateFlow()

    private val _home = MutableStateFlow(HomeUiState())
    val home: StateFlow<HomeUiState> = _home.asStateFlow()
    private val _appUpdate = MutableStateFlow<AppUpdateState>(AppUpdateState.Idle)
    val appUpdate: StateFlow<AppUpdateState> = _appUpdate.asStateFlow()
    private var homeJob: Job? = null
    private var homeLoadedAt: Long? = null

    fun loadHome(refresh: Boolean = false) {
        if (!_state.value.ready) return
        if (!refresh && (homeJob?.isActive == true ||
                homeLoadedAt?.let { SystemClock.elapsedRealtime() - it < 5 * 60_000 } == true)) return
        homeJob?.cancel()
        homeJob = viewModelScope.launch {
            _home.update { it.copy(loading = true, error = null) }
            var force = refresh
            while (isActive) {
                val data = repository.home(force).getOrElse { error ->
                    _home.update { it.copy(loading = false, error = error.message ?: "加载片源失败") }
                    return@launch
                }
                val hasContent = data.sections.any { it.data.list.isNotEmpty() }
                if (!data.pending || hasContent) {
                    _home.value = HomeUiState(data = data, loading = data.pending)
                }
                if (!data.pending) {
                    homeLoadedAt = SystemClock.elapsedRealtime()
                    return@launch
                }
                force = false
                delay(if (hasContent) 1200 else 500)
            }
        }
    }

    init {
        checkAppUpdate()
        viewModelScope.launch {
            val prefs = settingsStore.prefs.first()
            _state.update { it.copy(prefs = prefs, onboarding = !prefs.onboarded) }
            if (prefs.onboarded) connect(prefs)
        }
        viewModelScope.launch {
            localEngine.state.collect { engine ->
                _state.update { it.copy(engineState = engine) }
            }
        }
    }

    fun onAppUpdateClick() {
        val update = _appUpdate.value
        if (update is AppUpdateState.Available) {
            _appUpdate.value = update.copy(showPrompt = true)
        } else {
            checkAppUpdate(manual = true)
        }
    }

    fun dismissAppUpdate() {
        val update = _appUpdate.value as? AppUpdateState.Available ?: return
        _appUpdate.value = update.copy(showPrompt = false)
    }

    private fun checkAppUpdate(manual: Boolean = false) {
        if (_appUpdate.value == AppUpdateState.Checking) return
        _appUpdate.value = AppUpdateState.Checking
        viewModelScope.launch {
            _appUpdate.value = try {
                val update = AppUpdateClient.check(BuildConfig.VERSION_NAME)
                if (update == null) AppUpdateState.Current else AppUpdateState.Available(update)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                Log.w("AuroraUpdate", "GitHub release check failed", error)
                if (manual) AppUpdateState.Failed else AppUpdateState.Idle
            }
        }
    }

    fun completeOnboarding(mode: HubMode, serverUrl: String) {
        viewModelScope.launch {
            settingsStore.save(mode, serverUrl, onboarded = true)
            val prefs = AppPrefs(mode = mode, serverUrl = serverUrl, onboarded = true)
            _state.update { it.copy(prefs = prefs, onboarding = false) }
            connect(prefs)
        }
    }

    fun reopenOnboarding() {
        viewModelScope.launch {
            settingsStore.saveOnboarded(false)
            _state.update { it.copy(onboarding = true, connecting = false, ready = false, error = null) }
        }
    }

    fun switchServer(mode: HubMode, serverUrl: String) {
        viewModelScope.launch {
            settingsStore.save(mode, serverUrl, onboarded = true)
            val prefs = AppPrefs(mode = mode, serverUrl = serverUrl, onboarded = true)
            _state.update { it.copy(prefs = prefs, onboarding = false) }
            connect(prefs)
        }
    }

    fun retry() {
        viewModelScope.launch { connect(_state.value.prefs) }
    }

    private suspend fun connect(prefs: AppPrefs) {
        homeJob?.cancel()
        homeLoadedAt = null
        _home.value = HomeUiState()
        _state.update { it.copy(connecting = true, error = null, ready = false) }
        val result = repository.connect(prefs)
        if (result.isFailure) {
            _state.update {
                it.copy(
                    connecting = false,
                    ready = false,
                    error = result.exceptionOrNull()?.message ?: "连接失败",
                )
            }
            return
        }
        val health = result.getOrThrow()
        val (settings, sources) = coroutineScope {
            val settingsRequest = async { repository.settings().getOrNull() }
            val sourcesRequest = async { repository.sources().getOrNull() }
            settingsRequest.await() to sourcesRequest.await()
        }
        _state.update {
            it.copy(
                connecting = false,
                ready = true,
                health = health,
                settings = settings ?: it.settings,
                sources = sources ?: it.sources,
                error = null,
            )
        }
        loadHome()
    }

    fun openPlayer(detail: DetailVod, sourceId: String, lineIndex: Int, episodeIndex: Int, startPosition: Long = 0) {
        val episode = detail.playSources.getOrNull(lineIndex)?.episodes?.getOrNull(episodeIndex) ?: return
        playerSession = PlayerSession(
            detail = detail,
            sourceId = sourceId,
            lineIndex = lineIndex,
            episodeIndex = episodeIndex,
            playId = episode.playId,
            episodeName = episode.name,
            startPosition = startPosition,
        )
    }

    fun switchPlayerEpisode(session: PlayerSession, lineIndex: Int, episodeIndex: Int) {
        val episode = session.detail.playSources.getOrNull(lineIndex)?.episodes?.getOrNull(episodeIndex) ?: return
        playerSession = session.copy(
            lineIndex = lineIndex,
            episodeIndex = episodeIndex,
            playId = episode.playId,
            episodeName = episode.name,
            startPosition = 0,
            token = session.token + 1,
        )
    }

    fun advancePlayer(session: PlayerSession) {
        playerSession = session.next()
    }

    fun clearPlayer() {
        playerSession = null
    }

    fun startCastRegistration(isTv: Boolean) {
        if (!isTv || castJob != null) return
        castJob = viewModelScope.launch {
            _state
                .map { state -> state.ready to state.prefs.mode }
                .distinctUntilChanged()
                .collectLatest { (ready, mode) ->
                    if (!ready || mode != HubMode.REMOTE) return@collectLatest
                    val ip = CastNetwork.localIpv4() ?: return@collectLatest
                    val context = getApplication<Application>()
                    val deviceId = CastNetwork.deviceId(context)
                    castDeviceId = deviceId
                    val name = CastNetwork.deviceName()
                    Log.i("AuroraCast", "registering $ip:${com.aurora.hub.cast.CastReceiver.PORT}")
                    while (isActive) {
                        repository.registerCast(deviceId, name, ip, com.aurora.hub.cast.CastReceiver.PORT)
                            .onFailure { Log.w("AuroraCast", "register failed: ${it.message}") }
                        delay(15_000)
                    }
                }
        }
    }

    fun stopCastRegistration() {
        castJob?.cancel()
        castJob = null
        val id = castDeviceId ?: return
        viewModelScope.launch { repository.unregisterCast(id) }
    }

    fun castTargets(onDone: (Result<List<CastTarget>>) -> Unit) {
        viewModelScope.launch { onDone(repository.castTargets()) }
    }

    fun castSend(
        targetId: String,
        url: String,
        headers: Map<String, String>,
        title: String,
        episode: String,
        poster: String?,
        position: Long,
        hls: Boolean,
        onDone: (Result<CastSendResult>) -> Unit,
    ) {
        viewModelScope.launch {
            onDone(repository.castSend(targetId, url, headers, title, episode, poster, position, hls))
        }
    }

    fun refreshSources() {
        viewModelScope.launch {
            val sources = repository.sources().getOrNull() ?: return@launch
            val oldCatalog = _state.value.sources.map { Triple(it.id, it.enabled, it.updatedAt) }
            _state.update { it.copy(sources = sources) }
            if (oldCatalog != sources.map { Triple(it.id, it.enabled, it.updatedAt) }) {
                repository.clearCatalogCache()
                homeJob?.cancel()
                homeLoadedAt = null
                _home.value = HomeUiState()
                loadHome()
            }
        }
    }

    fun refreshHealth() {
        viewModelScope.launch {
            val health = repository.health().getOrNull() ?: return@launch
            _state.update { it.copy(health = health) }
        }
    }

    fun updateSource(id: String, patch: Map<String, Any>) {
        viewModelScope.launch {
            repository.updateSource(id, patch)
            refreshSources()
        }
    }

    fun probeSource(id: String, onResult: (String, Boolean) -> Unit) {
        viewModelScope.launch {
            val result = repository.probe(id)
            result.onSuccess { onResult(it.message, it.ok) }
                .onFailure { onResult(it.message ?: "测试失败", false) }
            refreshSources()
        }
    }

    fun importScript(url: String, name: String?, onDone: (Result<ImportResult>) -> Unit) {
        viewModelScope.launch {
            val result = repository.importUrl(url, name)
            result.onSuccess { refreshSources() }
            onDone(result)
        }
    }

    fun search(keyword: String, onDone: (Result<AggregatedHome>) -> Unit) {
        viewModelScope.launch {
            val result = repository.search(keyword)
            @Suppress("UNCHECKED_CAST")
            onDone(
                result.map { aggregate ->
                    AggregatedHome(
                        sections = aggregate.results.map { item ->
                            com.aurora.hub.data.HomeSection(
                                source = com.aurora.hub.data.SourceRef(item.sourceId, item.sourceName, ""),
                                data = com.aurora.hub.data.HomePayload(list = item.list),
                                elapsedMs = item.elapsedMs,
                                error = item.error,
                            )
                        },
                        featured = aggregate.results.flatMap { it.list }.take(6),
                    )
                },
            )
        }
    }

    fun updateSettings(patch: Map<String, Any>, onDone: (Result<PublicSettings>) -> Unit = {}) {
        viewModelScope.launch {
            val result = repository.patchSettings(patch)
            result.onSuccess { settings -> _state.update { it.copy(settings = settings) } }
            onDone(result)
        }
    }

    fun saveHistory(request: com.aurora.hub.data.HistoryRequest) {
        viewModelScope.launch { repository.saveHistory(request) }
    }

    fun clearHistory(onDone: () -> Unit) {
        viewModelScope.launch {
            repository.clearHistory()
            onDone()
        }
    }

    override fun onCleared() {
        super.onCleared()
    }
}
