package com.aurora.hub.data

import com.google.gson.Gson
import com.google.gson.JsonParser
import kotlinx.coroutines.CancellationException
import okhttp3.OkHttpClient
import retrofit2.HttpException
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

class HubException(message: String, val code: String? = null, cause: Throwable? = null) : Exception(message, cause)

object HubClient {
    val gson: Gson = Gson()

    val okHttp: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .followRedirects(true)
        .addInterceptor { chain ->
            val request = chain.request().newBuilder()
                .header("User-Agent", "Aurora-Android/1.0")
                .build()
            chain.proceed(request)
        }
        .build()

    private val cache = ConcurrentHashMap<String, HubApi>()

    fun api(baseUrl: String): HubApi {
        val normalized = normalize(baseUrl)
        return cache.getOrPut(normalized) {
            Retrofit.Builder()
                .baseUrl(normalized)
                .client(okHttp)
                .addConverterFactory(GsonConverterFactory.create(gson))
                .build()
                .create(HubApi::class.java)
        }
    }

    fun normalize(url: String): String {
        var value = url.trim()
        if (value.isEmpty()) throw IllegalArgumentException("服务器地址不能为空")
        if (!value.startsWith("http://") && !value.startsWith("https://")) value = "http://$value"
        if (!value.endsWith("/")) value += "/"
        return value
    }

    fun parseError(throwable: Throwable): String {
        return when (throwable) {
            is HubException -> throwable.message ?: "请求失败"
            is HttpException -> {
                val body = throwable.response()?.errorBody()?.string()
                val parsed = runCatching {
                    val root = JsonParser.parseString(body ?: "").asJsonObject
                    root.getAsJsonObject("error")?.get("message")?.asString
                }.getOrNull()
                parsed ?: "服务返回 HTTP ${throwable.code()}"
            }
            is IOException -> "网络不可用：${throwable.message ?: "连接失败"}"
            else -> throwable.message ?: "请求失败"
        }
    }
}

suspend fun <T> HubApi.safe(block: suspend HubApi.() -> ApiEnvelope<T>): Result<T> {
    return try {
        val envelope = block()
        if (envelope.ok && envelope.data != null) {
            Result.success(envelope.data)
        } else {
            Result.failure(HubException(envelope.error?.message ?: "服务没有返回数据", envelope.error?.code))
        }
    } catch (cancelled: CancellationException) {
        throw cancelled
    } catch (throwable: Throwable) {
        Result.failure(HubException(HubClient.parseError(throwable), cause = throwable))
    }
}
