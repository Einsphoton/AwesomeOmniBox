package com.aurora.hub.data

import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

interface HubApi {
    @GET("api/health")
    suspend fun health(): ApiEnvelope<HealthInfo>

    @GET("api/settings")
    suspend fun settings(): ApiEnvelope<PublicSettings>

    @PATCH("api/settings")
    suspend fun patchSettings(@Body body: Map<String, Any>): ApiEnvelope<PublicSettings>

    @GET("api/sources")
    suspend fun sources(): ApiEnvelope<List<SourceInfo>>

    @PATCH("api/sources/{id}")
    suspend fun patchSource(@Path("id") id: String, @Body body: Map<String, Any>): ApiEnvelope<SourceInfo>

    @DELETE("api/sources/{id}")
    suspend fun deleteSource(@Path("id") id: String): ApiEnvelope<Any>

    @POST("api/sources/{id}/probe")
    suspend fun probeSource(@Path("id") id: String): ApiEnvelope<ProbeResult>

    @POST("api/sources/{id}/refresh")
    suspend fun refreshSource(@Path("id") id: String): ApiEnvelope<SourceInfo>

    @POST("api/sources/reorder")
    suspend fun reorder(@Body body: Map<String, Any>): ApiEnvelope<List<SourceInfo>>

    @POST("api/sources/import")
    suspend fun importSources(@Body body: Map<String, Any>): ApiEnvelope<ImportResult>

    @POST("api/catalog/scan")
    suspend fun scanRepo(@Body body: Map<String, Any>): ApiEnvelope<CatalogResult>

    @GET("api/home")
    suspend fun home(
        @Query("source") source: String? = null,
        @Query("refresh") refresh: Int? = null,
        @Query("progressive") progressive: Int? = null,
    ): ApiEnvelope<AggregatedHome>

    @GET("api/category")
    suspend fun category(
        @Query("source") source: String,
        @Query("categoryId") categoryId: String,
        @Query("page") page: Int,
        @Query("filters") filters: String? = null,
    ): ApiEnvelope<CategoryPayload>

    @GET("api/detail")
    suspend fun detail(@Query("source") source: String, @Query("id") id: String): ApiEnvelope<DetailVod>

    @GET("api/rating")
    suspend fun rating(@Query("source") source: String, @Query("id") id: String): ApiEnvelope<RatingPayload>

    @GET("api/search")
    suspend fun search(@Query("q") keyword: String): ApiEnvelope<SearchAggregate>

    @POST("api/play")
    suspend fun play(@Body body: PlayRequest): ApiEnvelope<PlayResponse>

    @GET("api/history")
    suspend fun history(): ApiEnvelope<HistoryEnvelope>

    @POST("api/history")
    suspend fun saveHistory(@Body body: HistoryRequest): ApiEnvelope<HistoryItem>

    @DELETE("api/history")
    suspend fun clearHistory(): ApiEnvelope<Any>

    @GET("api/favorites")
    suspend fun favorites(): ApiEnvelope<FavoritesEnvelope>

    @POST("api/favorites")
    suspend fun toggleFavorite(@Body body: FavoriteRequest): ApiEnvelope<ToggleFavoriteResult>

    @GET("api/cast/targets?refresh=1")
    suspend fun castTargets(): ApiEnvelope<List<CastTarget>>

    @POST("api/cast/register")
    suspend fun registerCast(@Body body: CastRegisterBody): ApiEnvelope<CastTarget>

    @POST("api/cast/unregister")
    suspend fun unregisterCast(@Body body: Map<String, Any>): ApiEnvelope<Any>

    @POST("api/cast/send")
    suspend fun castSend(@Body body: CastSendBody): ApiEnvelope<CastSendResult>
}
